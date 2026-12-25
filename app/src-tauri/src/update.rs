//! Keeps DeviceTally up to date and open at login, from Rust, so no web view has to stay alive for
//! it (it used to run in the always-loaded popover page). Checks 20 s after start, then every 5
//! minutes follows the check-in: GitHub at most every 3 hours, or at once when the admin asked for
//! "Update now". Automatic (the default): waits until DeviceTally isn't in use, installs and
//! restarts. Asking first: a card with Update now / Later (Later skips that version). Who decides
//! is in `installs_itself`. After a restart: "DeviceTally updated to X".

use crate::{now_ms, show_card, show_card_as, AppState};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Memory {
    pub auto: bool,         // "Update automatically" turned on here (counts where the admin chose "ask")
    pub ask: bool,          // ... turned off here (counts on a computer without a server)
    mode: String,           // who decides, as the server last said (see `policy`)
    checked: i64,           // last GitHub check, ms
    now_done: i64,          // the admin's last "Update now" already handled
    later: String,          // the version "Later" was chosen for
    updated_to: String,     // set just before installing, to say "updated" once after the restart
    pub available: String,  // the newest version found and not installed yet ("" = up to date)
    looked_for: String,     // a newer version seen on another of the admin's computers, already looked for
}

fn path(app: &AppHandle) -> std::path::PathBuf {
    app.path().app_config_dir().unwrap_or_default().join("updates.json")
}

pub fn load(app: &AppHandle) -> Memory {
    std::fs::read(path(app)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save(app: &AppHandle, m: &Memory) {
    let p = path(app);
    let _ = std::fs::create_dir_all(p.parent().unwrap_or(&p));
    let _ = std::fs::write(p, serde_json::to_vec(m).unwrap_or_default());
}

/// Whether a found update installs by itself on this computer. `mode` says who decides: "ask" where
/// the admin leaves it to each computer (its switch is off until somebody turns it on), "own" on a
/// computer without a server (its switch is on until somebody turns it off); otherwise the admin
/// keeps the computer up to date and the switch has no say.
pub fn installs_itself(mode: &str, m: &Memory) -> bool {
    match mode {
        "ask" => m.auto,
        "own" => !m.ask,
        _ => true,
    }
}

/// Who decides about updates on this computer (see `installs_itself`), and the time of the admin's
/// last "Update now". While the server can't be reached: what it said last, so that a computer the
/// admin set to "ask" isn't updated behind its user's back during an outage.
pub async fn policy(app: &AppHandle) -> (String, i64) {
    let answer = crate::update_policy_of(&app.state::<AppState>()).await;
    let mut m = load(app); // after the wait: a choice made meanwhile isn't overwritten
    match answer {
        Ok((mode, now)) => {
            if m.mode != mode {
                m.mode = mode.clone();
                save(app, &m);
            }
            (mode, now)
        }
        Err(_) => (last_known(&m), 0),
    }
}

/// Automatic if the server never said.
fn last_known(m: &Memory) -> String {
    if m.mode.is_empty() { "auto".into() } else { m.mode.clone() }
}

/// Look for a new release at the next round instead of waiting out the 3 hours: another of the
/// admin's computers is already on `version`, newer than this one. Once per such version (a
/// computer running a build that was never released must not make this one look every round).
pub fn look_soon(app: &AppHandle, version: &str) {
    let mut m = load(app);
    if m.looked_for != version {
        m.looked_for = version.to_string();
        m.checked = 0;
        save(app, &m);
    }
}

/// Whether someone is using DeviceTally right now (its window or panel is open): updates wait.
pub fn in_use(app: &AppHandle) -> bool {
    ["main", "popover"].iter().any(|l| app.get_webview_window(l).is_some_and(|w| w.is_visible().unwrap_or(false)))
}

/// Runs for the life of the app.
pub async fn keep_up_to_date(app: AppHandle) {
    let version = app.package_info().version.to_string();
    let m = load(&app);
    let updated = m.updated_to == version;
    // Every start leaves this file: the tracker opens the app again when an update closed it, and
    // tells that by `updated_to`, or by there being no file (an app that never ran).
    save(&app, &m);
    if updated {
        show_card(&app, &format!("DeviceTally updated to {version}"), "You are on the new version.");
    }
    open_at_login(&app);
    // A local build stays what was built: a release must not replace it while it is being tried.
    let local = !crate::local_build_line(&app).is_empty();
    if !local {
        tokio::time::sleep(Duration::from_secs(20)).await;
    }
    // Only now is the update over. A version that an older one started is ended by macOS while it
    // starts (see `restart`): it must not have taken the word away that the tracker goes by.
    if updated {
        let mut m = load(&app);
        if m.updated_to == version {
            m.updated_to.clear();
            save(&app, &m);
        }
    }
    if local {
        return;
    }
    loop {
        check(&app, false).await;
        tokio::time::sleep(Duration::from_secs(300)).await;
    }
}

/// Open at login is required on a joined computer (not the admin's): switched back on at every
/// start. Elsewhere set-up turns it on once, and turning it off in Settings sticks.
fn open_at_login(app: &AppHandle) {
    use tauri_plugin_autostart::ManagerExt;
    let st = app.state::<AppState>();
    let required = st.agent.lock().unwrap().is_some() && st.token("").is_none();
    if required && !app.autolaunch().is_enabled().unwrap_or(true) {
        let _ = app.autolaunch().enable();
    }
}

/// One round. `chosen`: the card's "Update now" (installs now, without waiting).
pub async fn check(app: &AppHandle, chosen: bool) {
    let st = app.state::<AppState>();
    // "Update now" waits for a check that's running (up to a minute) instead of being dropped.
    let mut waited = 0;
    while st.updating.swap(true, std::sync::atomic::Ordering::SeqCst) {
        if !chosen || waited >= 60 {
            return;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
        waited += 1;
    }
    let (mode, now) = policy(app).await;
    let m = load(app);
    let forced = now > m.now_done;
    let due = chosen || forced || now_ms() - m.checked > 3 * 3600_000;
    let result = if due { find(app).await } else { Ok(None) };
    // Only a check that got an answer counts (offline: try again in 5 minutes). Re-read, so a
    // choice made meanwhile (Later, Update automatically) isn't overwritten.
    let mut m = load(app);
    if due {
        if let Ok(f) = &result {
            m.checked = now_ms();
            m.available = f.as_ref().map(|u| u.version.clone()).unwrap_or_default();
        }
        if forced {
            m.now_done = now;
        }
        save(app, &m);
    }
    let found = result.ok().flatten();
    if let Some(u) = found {
        if chosen || forced || installs_itself(&mode, &m) {
            if install(app, u, !(chosen || forced)).await {
                return; // on its way out: `updating` stays, so that nothing installs into the restart
            }
        } else if m.later != u.version && !crate::quiet_now(app) {
            show_card_as(app, &format!("DeviceTally {} is available", u.version), "Update now takes a few seconds.", "update", 60);
        }
    }
    st.updating.store(false, std::sync::atomic::Ordering::SeqCst);
}

async fn find(app: &AppHandle) -> Result<Option<tauri_plugin_updater::Update>, String> {
    app.updater_builder().timeout(Duration::from_secs(30)).build().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())
}

/// "Later" on the card: that version isn't offered again.
pub fn later(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Ok(Some(u)) = find(&app).await {
            let mut m = load(&app);
            m.later = u.version;
            save(&app, &m);
        }
    });
}

/// Whether it is installed (the app then restarts).
async fn install(app: &AppHandle, u: tauri_plugin_updater::Update, wait_quiet: bool) -> bool {
    let mut waited = false;
    while wait_quiet && in_use(app) {
        waited = true;
        tokio::time::sleep(Duration::from_secs(30)).await;
    }
    // The wait can be hours: "Update automatically" may have been turned off meanwhile.
    if waited && !installs_itself(&policy(app).await.0, &load(app)) {
        return false;
    }
    *app.state::<AppState>().update_error.lock().unwrap() = None;
    if !wait_quiet {
        show_card(app, &format!("Updating DeviceTally to {}", u.version), "Downloading… it restarts by itself in a moment.");
    }
    // Saved first: on Windows the installer ends this process itself.
    let mut m = load(app);
    m.updated_to = u.version.clone();
    save(app, &m);
    match u.download_and_install(|_, _| {}, || {}).await {
        Ok(()) => {
            restart(app);
            true
        }
        Err(e) => {
            let mut m = load(app);
            m.updated_to.clear();
            save(app, &m);
            let msg = e.to_string();
            *app.state::<AppState>().update_error.lock().unwrap() = Some(msg.clone());
            crate::show_card_as(app, "DeviceTally couldn't update", &format!("{} Details: Settings → App.", plain(&msg)), "open:settings", 10);
            false
        }
    }
}

/// The window's own update (Settings → App) is in place: the same restart, and "updated to" after
/// it. (Not on Windows, where the installer ends the app before the window gets to call this.)
#[tauri::command]
pub fn restart_updated(app: AppHandle, version: String) {
    let mut m = load(&app);
    m.updated_to = version;
    save(&app, &m);
    restart(&app);
}

/// Ends this version and starts the one just installed.
///
/// Not Tauri's own restart on a Mac: that starts the new version in this one's process group and
/// exits. Opened at login, this app is launchd's job, and when a job exits launchd ends what is
/// left in its group. DeviceTally was gone after such an update until the next login (up to 2.6).
fn restart(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        UPDATED.store(true, std::sync::atomic::Ordering::SeqCst);
        app.exit(0);
    }
    // Asked for, not done here: called from the window (the main thread) Tauri's `restart` would
    // start the new version before the plugins heard of the exit, and on Linux the new one could
    // still find the old one's single-instance name taken and leave.
    #[cfg(not(target_os = "macos"))]
    app.request_restart();
}

#[cfg(target_os = "macos")]
static UPDATED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The app's last act. After an update: start the new version. Not earlier: only now is the word
/// out that no DeviceTally runs, and a second one would leave again.
#[cfg(target_os = "macos")]
pub fn on_exit() {
    if UPDATED.load(std::sync::atomic::Ordering::SeqCst) {
        if let Ok(exe) = std::env::current_exe() {
            let _ = start_apart(&mut std::process::Command::new(exe));
        }
    }
}

/// Starts a program in a process group of its own, so that it outlives the job this app may be.
#[cfg(target_os = "macos")]
fn start_apart(cmd: &mut std::process::Command) -> std::io::Result<std::process::Child> {
    use std::os::unix::process::CommandExt;
    cmd.process_group(0).spawn()
}

/// A plain reason for an update error.
fn plain(msg: &str) -> String {
    let l = msg.to_lowercase();
    if ["permission", "denied", "not permitted", "read-only", "authoriz"].iter().any(|w| l.contains(w)) {
        "This account can't install apps here. Ask an admin of this computer.".into()
    } else if ["network", "timed out", "timeout", "connect", "dns", "offline", "sending request"].iter().any(|w| l.contains(w)) {
        "The download didn't get through. Check the internet connection and try again.".into()
    } else if l.contains("signature") {
        "The download didn't pass its signature check, so it wasn't installed.".into()
    } else {
        msg.chars().take(160).collect()
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn who_decides_whether_an_update_installs_itself() {
        use super::{installs_itself, Memory};
        let (untouched, on, off) = (Memory::default(), Memory { auto: true, ..Default::default() }, Memory { ask: true, ..Default::default() });
        // The admin keeps the computer up to date, whatever its switch says.
        assert!(installs_itself("auto", &untouched) && installs_itself("auto", &on) && installs_itself("auto", &off));
        // The admin chose "ask the user": only a switch somebody turned on.
        assert!(!installs_itself("ask", &untouched) && installs_itself("ask", &on) && !installs_itself("ask", &off));
        // No server: the computer's own switch, on until somebody turns it off.
        assert!(installs_itself("own", &untouched) && installs_itself("own", &on) && !installs_itself("own", &off));
        // A server that can't be reached: what it said last, automatic if it never said.
        assert_eq!(super::last_known(&untouched), "auto");
        assert_eq!(super::last_known(&Memory { mode: "ask".into(), ..Default::default() }), "ask");
    }

    #[test]
    fn plain_reasons() {
        assert!(super::plain("Permission denied (os error 13)").contains("admin"));
        assert!(super::plain("error sending request for url").contains("internet"));
        assert_eq!(super::plain("odd"), "odd");
    }

    /// The new version must not be in this app's process group: launchd ends that group with the app.
    #[cfg(target_os = "macos")]
    #[test]
    fn the_new_version_starts_in_a_group_of_its_own() {
        let mut child = super::start_apart(std::process::Command::new("/bin/sleep").arg("20")).unwrap();
        let pid = child.id().to_string();
        let ps = std::process::Command::new("/bin/ps").args(["-o", "pgid=", "-p", &pid]).output().unwrap();
        let _ = child.kill();
        let _ = child.wait();
        assert_eq!(String::from_utf8_lossy(&ps.stdout).trim(), pid);
    }
}
