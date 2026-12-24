//! What DeviceTally uses on this computer that macOS guards, for the first-run step and
//! Settings → Permissions: the folders your projects are in (macOS asks per folder: Desktop,
//! Documents, Downloads) and following an app to its full-screen Space (a Mission Control
//! setting). Nothing here makes macOS ask without a click on "Allow": a folder is only looked at
//! once it was asked for from the screen.
//!
//! macOS has no way to read the answer without asking, so the answer is found by looking into the
//! folder on a thread of its own: it is listed (allowed), refused (not allowed), or the thread
//! waits because macOS is showing its question (asking).
//!
//! Release builds from 2.5 are signed with DeviceTally's own certificate, so macOS knows the app
//! by it and keeps its answers across updates: what was asked is kept across builds too. An
//! ad-hoc build (a local one, and every release before 2.5) is a new app to macOS each time and
//! the answer is forgotten: there, what was asked is kept per build.

use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

/// The folders macOS guards with a question of their own.
const GUARDED: [&str; 3] = ["Desktop", "Documents", "Downloads"];

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Folder {
    pub name: &'static str,
    /// allowed | denied | asking (macOS is showing its question) | unknown (not asked yet)
    pub state: String,
}

#[derive(Serialize)]
pub struct Status {
    pub mac: bool,
    /// Only the guarded folders that hold a project an agent ran in.
    pub folders: Vec<Folder>,
    /// Mission Control: "When switching to an application, switch to a Space with open windows…".
    pub follows_spaces: bool,
}

/// The guarded folders that hold a project: from the folders sessions ran in, and from the names
/// of Claude Code's own project folders (the path with every "/" as "-").
pub fn needed(home: &str, cwds: &[String], claude_projects: &[String]) -> Vec<&'static str> {
    let home = home.trim_end_matches('/');
    GUARDED
        .into_iter()
        .filter(|g| {
            let dir = format!("{home}/{g}");
            let name = dir.replace('/', "-");
            cwds.iter().any(|c| c == &dir || c.starts_with(&format!("{dir}/"))) || claude_projects.iter().any(|p| p == &name || p.starts_with(&format!("{name}-")))
        })
        .collect()
}

/// Mission Control's switch: with it off, macOS makes an app active without showing the Space
/// its window is on, so Go can't bring a full-screen editor to you. On unless set to off.
pub fn follows_spaces() -> bool {
    if !cfg!(target_os = "macos") {
        return true;
    }
    std::process::Command::new("defaults").args(["read", "com.apple.dock", "workspaces-auto-swoosh"]).output().map_or(true, |o| String::from_utf8_lossy(&o.stdout).trim() != "0")
}

/// The answer per folder, as far as it is known ("asking" while its thread waits).
static PROBES: Mutex<Option<HashMap<&'static str, &'static str>>> = Mutex::new(None);

fn probe(name: &'static str, dir: PathBuf) {
    {
        let mut p = PROBES.lock().unwrap();
        let p = p.get_or_insert_with(HashMap::new);
        if p.get(name) == Some(&"asking") {
            return; // macOS is still waiting for the answer
        }
        p.insert(name, "asking");
    }
    std::thread::spawn(move || {
        let state = match std::fs::read_dir(&dir) {
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => "denied",
            _ => "allowed", // listed, or not there at all: nothing to ask for
        };
        if let Some(p) = PROBES.lock().unwrap().as_mut() {
            p.insert(name, state);
        }
    });
}

/// The folders asked for, with the build they were asked in and whether that build was signed.
fn asked_file() -> PathBuf {
    crate::agent_dir().join("app-access.json")
}

/// Whether this app is signed with a certificate (not ad-hoc): asked once per run.
fn signed() -> bool {
    static SIGNED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *SIGNED.get_or_init(|| {
        let Ok(exe) = std::env::current_exe() else { return false };
        std::process::Command::new("codesign").arg("-dv").arg(exe).output().is_ok_and(|o| {
            let said = String::from_utf8_lossy(&o.stderr);
            said.contains("Identifier=") && !said.contains("Signature=adhoc")
        })
    })
}

/// Whether what was asked in an earlier build still holds: in the same build always; in another
/// one only from a signed build to a signed build (macOS kept the answers then).
fn still_holds(same_build: bool, signed_now: bool, signed_then: bool) -> bool {
    same_build || (signed_now && signed_then)
}

fn build_id() -> String {
    let at = std::env::current_exe().and_then(std::fs::metadata).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
    format!("{} {at}", env!("CARGO_PKG_VERSION"))
}

fn asked() -> Vec<String> {
    let v: serde_json::Value = std::fs::read(asked_file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    if !still_holds(v["build"].as_str() == Some(&build_id()), signed(), v["signed"].as_bool() == Some(true)) {
        return vec![];
    }
    v["asked"].as_array().into_iter().flatten().filter_map(|s| s.as_str().map(String::from)).collect()
}

/// What DeviceTally may use, and what is still open. `ask`: the folders the person pressed
/// "Allow" for just now (macOS then shows its question).
#[tauri::command]
pub async fn access_status(ask: Vec<String>) -> Status {
    if !cfg!(target_os = "macos") {
        return Status { mac: false, folders: vec![], follows_spaces: true };
    }
    let home = std::env::var("HOME").unwrap_or_default();
    let cwds: Vec<String> = crate::activity::read(&crate::agent_dir().join("activity")).into_iter().map(|s| s.cwd).collect();
    let projects: Vec<String> = std::fs::read_dir(PathBuf::from(&home).join(".claude/projects")).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    let need = needed(&home, &cwds, &projects);
    let mut before = asked();
    let fresh: Vec<&&str> = need.iter().filter(|n| ask.iter().any(|a| a == **n) && !before.iter().any(|b| b == **n)).collect();
    if !fresh.is_empty() {
        before.extend(fresh.iter().map(|n| n.to_string()));
        let _ = std::fs::write(asked_file(), serde_json::json!({ "build": build_id(), "signed": signed(), "asked": before }).to_string());
    }
    for n in &need {
        if before.iter().any(|b| b == n) {
            probe(n, PathBuf::from(&home).join(n));
        }
    }
    // An answer already given comes back at once; a question on the screen keeps its thread waiting.
    tokio::time::sleep(std::time::Duration::from_millis(350)).await;
    let known = PROBES.lock().unwrap().clone().unwrap_or_default();
    let folders = need.iter().map(|n| Folder { name: n, state: if before.iter().any(|b| b == n) { known.get(n).copied().unwrap_or("asking") } else { "unknown" }.to_string() }).collect();
    Status { mac: true, folders, follows_spaces: follows_spaces() }
}

/// Turns Mission Control's switch on. The Dock reads it at its start, so it is restarted (about a
/// second; windows and Spaces stay as they are).
#[tauri::command]
pub async fn access_follow_spaces() -> Result<(), String> {
    let run = |cmd: &str, args: &[&str]| std::process::Command::new(cmd).args(args).status().map_err(|e| e.to_string()).and_then(|s| if s.success() { Ok(()) } else { Err(format!("{cmd} failed")) });
    run("defaults", &["write", "com.apple.dock", "workspaces-auto-swoosh", "-bool", "YES"])?;
    run("killall", &["Dock"])
}

/// Opens the place in System Settings where one of these is changed by hand.
#[tauri::command]
pub fn access_open(pane: String) {
    let url = match pane.as_str() {
        "files" => "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders",
        "dock" => "x-apple.systempreferences:com.apple.Desktop-Settings.extension",
        _ => return,
    };
    if cfg!(target_os = "macos") {
        let _ = std::process::Command::new("open").arg(url).spawn();
    }
}

#[cfg(test)]
mod tests {
    use super::needed;

    #[test]
    fn answers_carry_over_only_between_signed_builds() {
        use super::still_holds;
        assert!(still_holds(true, false, false), "the same build");
        assert!(still_holds(false, true, true), "an update of a signed app");
        assert!(!still_holds(false, true, false), "2.4.1 (ad-hoc) to 2.5 (signed): macOS forgot");
        assert!(!still_holds(false, false, true), "a local build after a release");
        assert!(!still_holds(false, false, false));
    }

    #[test]
    fn only_the_guarded_folders_that_hold_a_project() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        // From where sessions ran.
        assert_eq!(needed("/Users/me", &s(&["/Users/me/Desktop/projects/api", "/Users/me/code/web"]), &[]), vec!["Desktop"]);
        // From Claude Code's project folders: the path with "-" for "/".
        assert_eq!(needed("/Users/me/", &[], &s(&["-Users-me-Documents-work-app", "-Users-me-code-web"])), vec!["Documents"]);
        // A folder that only starts the same is not the guarded one.
        assert_eq!(needed("/Users/me", &s(&["/Users/me/Desktop-old/x", "/Users/me/Downloadsx"]), &s(&["-Users-me-Desktopx-y"])), Vec::<&str>::new());
        // Nothing guarded: nothing to ask for.
        assert_eq!(needed("/Users/me", &s(&["/Users/me/code/web", ""]), &[]), Vec::<&str>::new());
        assert_eq!(needed("/Users/me", &s(&["/Users/me/Downloads", "/Users/me/Desktop/a", "/Users/me/Documents/b"]), &[]), vec!["Desktop", "Documents", "Downloads"]);
    }
}
