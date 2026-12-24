//! Keeps DeviceTally up to date and open at login, from Rust, so no web view has to stay alive for
//! it (it used to run in the always-loaded popover page). Checks 20 s after start, then every 5
//! minutes follows the check-in: GitHub at most every 3 hours, or at once when the admin asked for
//! "Update now". "Ask" (the default on a personal computer): a card with Update now / Later (Later
//! skips that version). Automatic (this computer's choice, or the admin's): waits until DeviceTally
//! isn't in use, installs and restarts. After a restart: "DeviceTally updated to X".

use crate::{now_ms, show_card, show_card_as, AppState};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Memory {
    pub auto: bool,         // "Update automatically" on this computer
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
    let mut m = load(&app);
    if m.updated_to == version {
        m.updated_to.clear();
        save(&app, &m);
        show_card(&app, &format!("DeviceTally updated to {version}"), "You are on the new version.");
    }
    open_at_login(&app);
    // A local build stays what was built: a release must not replace it while it is being tried.
    if !crate::local_build_line(&app).is_empty() {
        return;
    }
    tokio::time::sleep(Duration::from_secs(20)).await;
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
    let (mode, now) = crate::update_policy_of(&st).await.unwrap_or(("auto".into(), 0)); // server unreachable: the default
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
        if chosen || forced || mode == "auto" || m.auto {
            install(app, u, !(chosen || forced)).await;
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

async fn install(app: &AppHandle, u: tauri_plugin_updater::Update, wait_quiet: bool) {
    while wait_quiet && in_use(app) {
        tokio::time::sleep(Duration::from_secs(30)).await;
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
        Ok(()) => app.restart(),
        Err(e) => {
            let mut m = load(app);
            m.updated_to.clear();
            save(app, &m);
            let msg = e.to_string();
            *app.state::<AppState>().update_error.lock().unwrap() = Some(msg.clone());
            crate::show_card_as(app, "DeviceTally couldn't update", &format!("{} Details: Settings → App.", plain(&msg)), "open:settings", 10);
        }
    }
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
    fn plain_reasons() {
        assert!(super::plain("Permission denied (os error 13)").contains("admin"));
        assert!(super::plain("error sending request for url").contains("internet"));
        assert_eq!(super::plain("odd"), "odd");
    }
}
