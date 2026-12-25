//! DeviceTally menu-bar / tray app (Milestone 12, docs/dev/PLAN-desktop.md).
//! Shows token counts from your own DeviceTally server; never prompts. The owner session token is kept in
//! a file only the user can read (see session_path), and "Add this device" runs the bundled Go agent.

mod access;
mod activity;
mod approve;
mod alerting;
mod lock;
mod menubar;
mod net;
mod netx;
#[cfg(target_os = "macos")]
mod notify;
mod storage;
mod update;
#[cfg(target_os = "macos")]
mod symbols;
mod stats;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_positioner::{Position, WindowExt};

const TRAY_ID: &str = "main";

#[derive(Default, Serialize, Deserialize, Clone)]
struct Config {
    server: String,
    #[serde(default)]
    menubar: menubar::MenuBar,
    /// A Dock icon too (macOS); off by default: opened from the menu bar.
    #[serde(default)]
    show_in_dock: bool,
    /// The version that last reset the menu bar to a readable look (see MenuBar::make_visible).
    #[serde(default)]
    menubar_reset: String,
    #[serde(default)]
    modules: Modules,
    /// Where DeviceTally's own notifications show: "" a glass capsule at the top centre (under the
    /// notch on a Mac that has one), "side" the card at the top right.
    #[serde(default)]
    notice_place: String,
    /// The list of agents when the pointer rests on the notch: on unless turned off here.
    #[serde(default)]
    notch_hover_off: bool,
    /// How long the pointer rests on the notch before the list opens, in ms (0: the usual 300).
    #[serde(default)]
    notch_hover_ms: u32,
    /// Windows and Linux: the main window was last maximized; None: never opened, so yes.
    #[serde(default)]
    window_full: Option<bool>,
    /// Alerts per project and event, quiet hours, repeats (docs/dev/DESIGN.md, 2.0 → Alerts).
    #[serde(default)]
    alerts: alerting::Studio,
}

/// What DeviceTally does on this computer (docs/dev/DESIGN.md, 2.0: "only what you turned on").
/// Agent alerts are always on; a module that's off runs no timer and reads nothing.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(default)]
struct Modules {
    usage: bool,   // today's tokens and cost, read every 5 minutes
    system: bool,  // network, CPU, memory, battery… in the menu bar and panels
    storage: bool, // free space once a day, disk alerts
    devices: bool, // other computers' health (admin)
}

impl Default for Modules {
    fn default() -> Self {
        Modules { usage: true, system: true, storage: true, devices: true }
    }
}

impl Modules {
    /// Whether a menu-bar item belongs to a module that's on.
    fn shows(&self, item: &str) -> bool {
        match item {
            "tokens" => self.usage,
            "net" | "cpu" | "temp" | "mem" | "disk" | "battery" | "clock" => self.system,
            _ => true,
        }
    }
}

/// Bumped when the menu bar should be reset to a readable look once, at the first start of a version.
const MENUBAR_RESET: &str = "1.6.1";

struct AppState {
    config: Mutex<Config>,
    http: reqwest::Client,
    // The session token, loaded from session.json at startup and kept in memory.
    token: Mutex<Option<Option<String>>>,
    // This machine's agent (server + device key), if it is connected. Without an admin login the app
    // shows only this device, using the device key, so one machine never sees another's usage.
    agent: Mutex<Option<(String, String)>>,
    // Menu bar: system counters, today's tokens (refreshed every 5 min) and the last drawn image.
    sampler: Mutex<stats::Sampler>,
    // Latest reading, reused by the Settings preview so it never takes its own samples.
    last_stats: Mutex<stats::Stats>,
    tokens_today: Mutex<Option<String>>,
    // Claude Code status dot: when the popover was last opened (clears "done"), and the last dot
    // (a change to done or waiting can play a sound).
    activity_seen: Mutex<i64>,
    // Each session's last state, to alert once per change (None until the first look).
    seen_sessions: Mutex<Option<activity::Seen>>,
    // Disk alert level already announced (0, 80 or 90), so each is announced once.
    disk_alerted: Mutex<u8>,
    /// Admin: device problems already notified (None until the first check, which only notes them).
    device_alerted: Mutex<Option<std::collections::HashSet<String>>>,
    // Agent status from the last full redraw: the ring's frames in between reuse it.
    agent_now: Mutex<(menubar::Agent, u8)>,
    // CPU temperature and when it was read: reading every sensor costs, and it changes slowly.
    temp: Mutex<Option<(std::time::Instant, Option<f32>)>>,
    card_id: std::sync::atomic::AtomicI64,
    last_sample: Mutex<Option<std::time::Instant>>,
    // Separate menu-bar items (one per module, macOS): which exist, in order, and their last images.
    tray_items: Mutex<Vec<String>>,
    // Finished agent tasks, newest first (last 100), kept in ~/.devicetally.
    agent_log: Mutex<Vec<activity::Finished>>,
    update_error: Mutex<Option<String>>,
    /// An update check or install is running (one at a time).
    updating: std::sync::atomic::AtomicBool,
    // Battery: charging at the last redraw, and when it last changed (for the charger animation).
    battery_change: Mutex<(Option<bool>, Option<std::time::Instant>)>,
    battery_moving: std::sync::atomic::AtomicBool,
    // The look of the working animation now shown (its frames are sent only when this changes).
    ring_key: Mutex<Option<(String, (f32, f32), (u32, u32))>>,
    // Network panel: connectivity checks, apps using the network, totals reset point, public address.
    connectivity: Mutex<net::Connectivity>,
    net_apps: Mutex<net::Apps>,
    net_base: Mutex<(u64, u64)>,
    public_ip: Mutex<Option<(std::time::Instant, Value)>>,
    net_wanted: Mutex<Option<std::time::Instant>>,
    item_icons: Mutex<std::collections::HashMap<String, (Vec<u8>, bool)>>, // image, template
    // Agents' changes of state over the last 8 days (Agents timeline, "Your week").
    timeline: Mutex<Vec<activity::Change>>,
    // Repeats, long tasks and limits already alerted.
    said: Mutex<alerting::Said>,
    // Away from the computer (no input for 5 min), checked every 10 s; the latest plan limits.
    away: std::sync::atomic::AtomicBool,
    idle_known: std::sync::atomic::AtomicBool,
    // When you went away (no input), and what agents did by the time you came back.
    // Counts the 10-second alert ticks; a finished task wants its receipt read.
    watch_tick: std::sync::atomic::AtomicU32,
    receipt_due: std::sync::atomic::AtomicBool,
    away_since: Mutex<Option<i64>>,
    phone_held: Mutex<Vec<(i64, alerting::Event)>>, // came while you seemed to be at the computer: when, what
    listener: Mutex<Option<std::process::Child>>,   // `devicetally listen` (replies from Telegram)
    recap: Mutex<Option<alerting::Recap>>,
    limits: Mutex<Option<alerting::Limits>>,
    // When the popover was last hidden (0 = shown): it is closed 2 minutes later.
    popover_hidden: Mutex<i64>,
    /// Claude Code permission prompts waiting on the card (approve here).
    asks: Mutex<Vec<approve::Ask>>,
    // Which panel the popover shows ("all" for the combined item).
    panel: Mutex<String>,
    // Recent readings for the panels' graphs (about 3 minutes).
    history: Mutex<std::collections::VecDeque<stats::Point>>,
}

impl AppState {
    fn token(&self, _server: &str) -> Option<String> {
        self.token.lock().unwrap().clone().flatten()
    }
    fn set_token(&self, v: Option<String>) {
        *self.token.lock().unwrap() = Some(v);
    }
}

fn config_path(app: &AppHandle) -> PathBuf {
    app.path().app_config_dir().unwrap_or_default().join("config.json")
}

fn load_config(app: &AppHandle) -> Config {
    let mut cfg: Config = std::fs::read(config_path(app)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    // Once per MENUBAR_RESET: items left in a fixed colour (e.g. by the removed themes) could vanish
    // against the menu bar; start from a look that's always readable.
    if cfg.menubar_reset != MENUBAR_RESET {
        cfg.menubar.make_visible();
        cfg.menubar_reset = MENUBAR_RESET.into();
        let _ = save_config(app, &cfg);
    }
    cfg
}

fn save_config(app: &AppHandle, c: &Config) -> Result<(), String> {
    let p = config_path(app);
    std::fs::create_dir_all(p.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(p, serde_json::to_vec_pretty(c).unwrap()).map_err(|e| e.to_string())
}

// Why not the OS keychain: without a paid Apple Developer ID the app is ad-hoc signed, so macOS
// can't remember "Always Allow" and asks for the login password again and again (seen 2026-10-03).
// The token lives in the app's config folder with owner-only permissions (0600) instead.
fn session_path(app: &AppHandle) -> PathBuf {
    app.path().app_config_dir().unwrap_or_default().join("session.json")
}

/// All saved admin logins: server -> session token. Reads the older single-login format too.
fn read_sessions(app: &AppHandle) -> serde_json::Map<String, Value> {
    let Some(v) = std::fs::read(session_path(app)).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { return Default::default() };
    if let Some(m) = v["sessions"].as_object() {
        return m.clone();
    }
    match (v["server"].as_str(), v["token"].as_str()) {
        (Some(s), Some(t)) => [(s.to_string(), Value::String(t.to_string()))].into_iter().collect(),
        _ => Default::default(),
    }
}

fn read_session(app: &AppHandle, server: &str) -> Option<String> {
    read_sessions(app).get(server)?.as_str().map(String::from)
}

fn write_session(app: &AppHandle, server: &str, token: Option<&str>) -> Result<(), String> {
    let mut all = read_sessions(app);
    match token {
        Some(t) => all.insert(server.to_string(), Value::String(t.to_string())),
        None => all.remove(server),
    };
    let p = session_path(app);
    std::fs::create_dir_all(p.parent().unwrap()).map_err(|e| e.to_string())?;
    let body = serde_json::to_vec(&serde_json::json!({ "sessions": all })).unwrap();
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    use std::io::Write;
    opts.open(&p).and_then(|mut f| f.write_all(&body)).map_err(|e| e.to_string())
}

/// Saved admin servers and the current one (Settings → Servers).
#[tauri::command]
fn servers(app: AppHandle, state: State<'_, AppState>) -> Value {
    serde_json::json!({ "current": state.config.lock().unwrap().server, "saved": read_sessions(&app).keys().collect::<Vec<_>>() })
}

#[tauri::command]
async fn switch_server(app: AppHandle, state: State<'_, AppState>, server: String) -> Result<(), String> {
    let token = read_session(&app, &server).ok_or("Not signed in to that server.")?;
    let cfg = Config { server, ..state.config.lock().unwrap().clone() };
    save_config(&app, &cfg)?;
    *state.config.lock().unwrap() = cfg;
    state.set_token(Some(token));
    refresh_tray(&app).await;
    Ok(())
}

/// Menu-bar form: at most 3 significant characters, rounded (owner: "a lump sum, very small space").
/// 150_660_000 -> "151M", 1_726_320 -> "1.7M", 12_400 -> "12K", 950 -> "950".
fn fmt_short(n: f64) -> String {
    let (v, unit) = if n >= 1e9 { (n / 1e9, "B") } else if n >= 1e6 { (n / 1e6, "M") } else if n >= 1e3 { (n / 1e3, "K") } else { (n, "") };
    if unit.is_empty() || v >= 10.0 || (v * 10.0).round() / 10.0 == v.round() {
        format!("{}{unit}", v.round() as u64)
    } else {
        format!("{:.1}{unit}", v)
    }
}


/// Admin signed in: every device. Otherwise this machine's own usage via its device key.
async fn get_summary(state: &AppState, range: &str) -> Result<Value, String> {
    let server = state.config.lock().unwrap().server.clone();
    let admin = (!server.is_empty()).then(|| state.token(&server)).flatten();
    let agent = state.agent.lock().unwrap().clone();
    let req = match (admin, agent) {
        (Some(token), _) => state.http.get(format!("{server}/api/summary?range={range}")).header("cookie", format!("dt_session={token}")),
        (None, Some((agent_server, key))) => state.http.get(format!("{agent_server}/api/v1/summary?range={range}")).bearer_auth(key),
        (None, None) if local_mode(state) => {
            let days = match range { "30d" => "30", "7d" => "7", _ => "1" };
            return run_tracker(vec!["usage".into(), "summary".into(), days.into()]).await;
        }
        (None, None) => return Err("not_set_up".into()),
    };
    let admin_mode = state.token(&server).is_some();
    let res = req.send().await.map_err(|_| "offline".to_string())?;
    if res.status() == 401 {
        if admin_mode {
            state.set_token(None);
            return Err("signed_out".into());
        }
        return Err("device_revoked".into());
    }
    if !res.status().is_success() {
        let code = res.status().as_u16();
        let v: Value = res.json().await.unwrap_or(Value::Null);
        return Err(v["error"].as_str().map(String::from).unwrap_or(format!("server_{code}")));
    }
    res.json().await.map_err(|e| e.to_string())
}

/// Menu-bar text (macOS) and tooltip (all platforms): today's tokens.
/// Refreshes today's tokens (every 5 minutes and after sign-in/connect), then redraws the menu bar.
async fn refresh_tray(app: &AppHandle) {
    let state = app.state::<AppState>();
    // As in the panel: this computer's own count when the server can't answer.
    let today = match get_summary(&state, "today").await {
        Err(e) if server_down(&e) && state.agent.lock().unwrap().is_some() => run_tracker(vec!["usage".into(), "summary".into(), "1".into()]).await.ok(),
        r => r.ok(),
    };
    let tokens = today.map(|s| fmt_short(s["tokens"].as_f64().unwrap_or(0.0)));
    *state.tokens_today.lock().unwrap() = tokens;
    draw_menubar(app);
}

/// Gives an alert where its project's rule sends it: banner, sound, phone. With a banner the sound
/// plays as part of it, so macOS Focus / Do Not Disturb silences both. Quiet hours silence all.
fn deliver(app: &AppHandle, e: &alerting::Event) {
    let state = app.state::<AppState>();
    let (legacy, studio) = {
        let c = state.config.lock().unwrap();
        (c.menubar.alerts.clone(), c.alerts.clone())
    };
    use chrono::Timelike;
    let t = chrono::Local::now();
    // The day's summary comes at the time you set for it, quiet hours or not.
    if e.kind != "digest" && studio.quiet(t.hour() * 60 + t.minute()) {
        return;
    }
    let r = studio.route(e, &legacy);
    let name = if e.kind == "done" { &legacy.done_sound } else { &legacy.wait_sound };
    let sound = (r.sound && !name.is_empty()).then_some(name.as_str());
    if r.banner {
        notify_user(app, &e.title, &e.body, sound, &e.session, e.kind);
    } else if let Some(s) = sound {
        play_sound(s);
    }
    let away = state.away.load(std::sync::atomic::Ordering::Relaxed) || !state.idle_known.load(std::sync::atomic::Ordering::Relaxed);
    if r.phone && (away || !studio.phone_when_away || e.kind == "digest") {
        to_phone(e);
    } else if r.phone {
        // At the computer, as far as is known: you count as away after five minutes. If you turn
        // out to have left already when it came, it goes to the phone then (`alert_tick`).
        let mut held = state.phone_held.lock().unwrap();
        held.push((now_ms(), e.clone()));
        let over = held.len().saturating_sub(20);
        held.drain(..over);
    }
}

/// Sends an alert to the phone channels (the tracker does the sending).
fn to_phone(e: &alerting::Event) {
    let list = phone_channels();
    if list.is_empty() {
        return;
    }
    let computer = hostname();
    // The tracker knows done, needs_you, long and limit; the others go out with their own text.
    let event = match e.kind { "stuck" | "conflict" => "needs_you", "digest" => "done", k => k };
    let mut args: Vec<String> = ["alert", "send", "--event", event, "--channels", &list.join(","), "--computer", &computer, "--text", &format!("{} · {}", e.title, e.body)].iter().map(|s| s.to_string()).collect();
    // The agent it is about, so that a reply to it finds its way ("open:…" is a screen, not one).
    let session = if e.session.contains(':') { String::new() } else { e.session.clone() };
    for (flag, v) in [("--project", &e.project), ("--tool", &e.tool), ("--prompt", &e.prompt), ("--session", &session)] {
        if !v.is_empty() {
            args.extend([flag.to_string(), v.clone()]);
        }
    }
    if e.secs > 0 {
        args.extend([if e.kind == "needs_you" { "--waiting-s" } else { "--took-s" }.to_string(), e.secs.to_string()]);
    }
    tauri::async_runtime::spawn(async move {
        if let Err(err) = run_tracker(args).await {
            eprintln!("phone alert: {err}");
        }
    });
}

/// Whether the app a session runs in (macOS bundle identifier) is given the session's folder when
/// it is brought forward: an editor then shows the window that has that folder. Every app but the
/// known terminals and chat apps, which would open a new window for it. (A list of editors missed
/// each new one: Antigravity, Kiro, Trae… then only the app came forward, with whichever window
/// it had in front.)
#[cfg(any(target_os = "macos", test))]
fn opens_folder(app: &str) -> bool {
    const PLAIN: [&str; 12] = ["com.apple.Terminal", "com.googlecode.iterm2", "com.mitchellh.ghostty", "dev.warp.", "net.kovidgoyal.kitty", "org.alacritty", "io.alacritty", "com.github.wez.wezterm", "co.zeit.hyper", "org.tabby", "com.raphaelamorim.rio", "com.anthropic."];
    !PLAIN.iter().any(|p| app.starts_with(p))
}

/// The folders the editors' windows have open, as Claude Code's editor extension notes them (one
/// small file per window in ~/.claude/ide, while that window lives). Only the folders are read.
#[cfg(target_os = "macos")]
fn ide_folders() -> Vec<String> {
    let dir = PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".claude/ide");
    let mut out = vec![];
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten().filter(|e| e.path().extension().is_some_and(|x| x == "lock")) {
        let Some(v) = std::fs::read(e.path()).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { continue };
        // Left behind by a window that is gone: not a window to go to.
        let alive = v["pid"].as_i64().is_none_or(|pid| std::process::Command::new("kill").args(["-0", &pid.to_string()]).status().is_ok_and(|s| s.success()));
        if alive {
            out.extend(v["workspaceFolders"].as_array().into_iter().flatten().filter_map(|f| f.as_str().map(String::from)));
        }
    }
    out
}

/// The folder to ask the editor for, so the window that has the session comes forward (asking
/// for a folder no window has open makes the editor open a new window for it):
/// 1. the folder a window has open that the session's start folder lies in, the deepest when
///    several fit (`open`: what Claude Code's editor extension notes per window);
/// 2. no window known for it: the project's folder (`root`, the repository), which is what an
///    editor window nearly always has open, also when the session was started in a subfolder;
/// 3. the start folder itself when nothing else is known.
#[cfg(any(target_os = "macos", test))]
fn window_folder(cwd: &str, root: &str, open: &[String]) -> String {
    let within = |f: &str| cwd == f || cwd.starts_with(&format!("{f}/"));
    if let Some(f) = open.iter().map(|f| f.trim_end_matches('/')).filter(|f| !f.is_empty() && within(f)).max_by_key(|f| f.len()) {
        return f.to_string();
    }
    let root = root.trim_end_matches('/');
    if !root.is_empty() && within(root) { root } else { cwd }.to_string()
}

/// Whether the main display is asleep (off, lid closed): nothing drawn then is seen.
fn display_asleep() -> bool {
    #[cfg(target_os = "macos")]
    {
        #[link(name = "CoreGraphics", kind = "framework")]
        extern "C" {
            fn CGMainDisplayID() -> u32;
            fn CGDisplayIsAsleep(display: u32) -> u32;
        }
        // SAFETY: two plain CoreGraphics queries with no arguments to get wrong.
        unsafe { CGDisplayIsAsleep(CGMainDisplayID()) != 0 }
    }
    #[cfg(not(target_os = "macos"))]
    false
}

/// Whether an app (by bundle identifier) has a window on the screen that is showing now. None: it
/// isn't running. (Needs no permission: only who owns each window is read, not its title.)
#[cfg(target_os = "macos")]
fn app_on_screen(bundle: &str) -> Option<bool> {
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2_foundation::NSString;
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> *mut AnyObject;
    }
    // SAFETY: plain Foundation collections read through their own accessors; the window list is
    // a new array this takes ownership of (Copy rule).
    unsafe {
        let apps: Retained<AnyObject> = msg_send![objc2::class!(NSRunningApplication), runningApplicationsWithBundleIdentifier: &*NSString::from_str(bundle)];
        let n: usize = msg_send![&*apps, count];
        let pids: Vec<i64> = (0..n)
            .map(|i| {
                let a: Retained<AnyObject> = msg_send![&*apps, objectAtIndex: i];
                let pid: i32 = msg_send![&*a, processIdentifier];
                i64::from(pid)
            })
            .collect();
        if pids.is_empty() {
            return None;
        }
        // On screen only (1), without the desktop's own elements (16).
        let list = Retained::from_raw(CGWindowListCopyWindowInfo(1 | 16, 0))?;
        let n: usize = msg_send![&*list, count];
        for i in 0..n {
            let w: Retained<AnyObject> = msg_send![&*list, objectAtIndex: i];
            let num = |k: &str| -> i64 {
                let v: Option<Retained<AnyObject>> = msg_send![&*w, objectForKey: &*NSString::from_str(k)];
                v.map_or(-1, |v| msg_send![&*v, longLongValue])
            };
            if num("kCGWindowLayer") == 0 && pids.contains(&num("kCGWindowOwnerPID")) {
                return Some(true);
            }
        }
        Some(false)
    }
}

/// After a jump: a moment later, is the app's window really showing? With Mission Control's
/// "When switching to an application, switch to a Space with open windows for the application"
/// turned off, macOS makes the app the active one and stays on the screen (Space) you were on,
/// whoever asks; a full-screen editor then never appears. Nothing can switch Spaces for macOS
/// without that setting, so a card says which one to turn on (its click opens the settings).
#[cfg(target_os = "macos")]
fn check_followed(app: &AppHandle, bundle: &str) {
    let (app, bundle) = (app.clone(), bundle.to_string());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        let shown = app_on_screen(&bundle);
        let follows = access::follows_spaces();
        if std::env::var("DEVICETALLY_NOTCH_DEBUG").is_ok() {
            eprintln!("jump debug: {bundle} has a window on this screen: {shown:?}; macOS follows apps to their Space: {follows}");
        }
        if shown == Some(false) && !follows {
            show_card_as(&app, "Go couldn't change screens", "Click, then turn on “…switch to a Space with open windows”", "spaces", 20);
        }
    });
}

/// Brings the app a session runs in to the front: an editor reopens the window that has the
/// session's folder; a terminal just comes forward.
#[tauri::command]
async fn focus_agent(app: AppHandle, id: String) -> Result<bool, String> {
    let went = focus_session(app, id.clone()).await;
    // Gone to a finished one: seen, so it leaves the notch's list (until it does something new).
    if matches!(went, Ok(true)) {
        if let Some(s) = activity::read(&agent_dir().join("activity")).into_iter().find(|s| s.id == id && s.state == "done") {
            GLANCE_HIDDEN.lock().unwrap().insert(s.id, s.since);
        }
    }
    went
}

async fn focus_session(app: AppHandle, id: String) -> Result<bool, String> {
    let s = activity::read(&agent_dir().join("activity")).into_iter().find(|s| s.id == id).ok_or("That session is gone.")?;
    #[cfg(target_os = "macos")]
    {
        if s.app.is_empty() {
            return Err("DeviceTally learns where a session runs at its next prompt.".into());
        }
        let open = |args: Vec<String>| tokio::task::spawn_blocking(move || std::process::Command::new("open").args(args).output());
        let debug = |what: &str, out: &std::process::Output| {
            if std::env::var("DEVICETALLY_NOTCH_DEBUG").is_ok() {
                eprintln!("jump debug: {what}: {} {}", out.status, String::from_utf8_lossy(&out.stderr).trim());
            }
        };
        // With the folder first (the folder is never looked at from here: `open` does that). The
        // first time after an install or an update, macOS may ask whether DeviceTally may use
        // the folder (Desktop, Documents, Downloads…) and `open` waits for the answer, with the
        // question possibly behind a full-screen app. Not waited for: the app comes forward at
        // once, the right window follows when the question is answered, and a card says so.
        let mut waiting = None;
        if opens_folder(&s.app) && !s.cwd.is_empty() {
            let folder = window_folder(&s.cwd, &s.root, &ide_folders());
            let mut with = open(vec!["-b".into(), s.app.clone(), folder]);
            match tokio::time::timeout(Duration::from_millis(900), &mut with).await {
                Ok(Ok(Ok(out))) => {
                    debug("with the folder", &out);
                    if out.status.success() {
                        check_followed(&app, &s.app);
                        return Ok(true);
                    }
                }
                Ok(_) => {}
                Err(_) => waiting = Some(with),
            }
        }
        let out = open(vec!["-b".into(), s.app.clone()]).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
        debug(if waiting.is_some() { "the app only (the folder is taking its time)" } else { "the app only" }, &out);
        if !out.status.success() {
            return Err("That app couldn't be opened.".into());
        }
        match waiting {
            // Slow is not yet a question from macOS (an editor starting cold takes a moment too):
            // the card comes only when the folder is still waiting three seconds on.
            Some(with) => {
                let (app, bundle) = (app.clone(), s.app.clone());
                tauri::async_runtime::spawn(async move {
                    match tokio::time::timeout(Duration::from_secs(3), with).await {
                        Ok(_) => check_followed(&app, &bundle),
                        Err(_) => show_card_as(&app, "macOS is asking for permission", "Allow DeviceTally to use the folder this project is in, so Go can show its window.", "", 12),
                    }
                });
            }
            None => check_followed(&app, &s.app),
        }
        return Ok(true);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (s, app);
        Err("Jumping to a session's window works on macOS for now.".into())
    }
}

/// Signals of how the models have been doing in your own sessions (errors, reads per edit,
/// interrupts…), day by day, with the days the Claude Code version changed.
#[tauri::command]
async fn quality_drift(days: u32) -> Result<Value, String> {
    run_tracker(vec!["drift".into(), "--days".into(), days.clamp(7, 90).to_string(), "--json".into()]).await
}

/// Which permission prompts keep coming (by rule), from the tracker's local log.
#[tauri::command]
async fn permission_stats(days: u32) -> Result<Value, String> {
    run_tracker(vec!["permissions".into(), "--days".into(), days.clamp(1, 90).to_string(), "--json".into()]).await
}

/// Always allow a rule (in the user's Claude Code settings, or one project's), or take it back.
#[tauri::command]
async fn permission_rule(rule: String, project: Option<String>, allow: bool) -> Result<(), String> {
    let mut args = vec!["permissions".to_string(), if allow { "allow" } else { "remove" }.into(), rule];
    if let Some(p) = project.filter(|p| !p.is_empty()) {
        args.extend(["--project".into(), p]);
    }
    run_tracker(args).await.map(|_| ())
}

/// What agents did while you were away, until dismissed or two hours old.
#[tauri::command]
fn away_recap(state: State<'_, AppState>) -> Option<alerting::Recap> {
    state.recap.lock().unwrap().clone().filter(|r| now_ms() - r.to < 2 * 3_600_000)
}

#[tauri::command]
fn dismiss_recap(state: State<'_, AppState>) {
    *state.recap.lock().unwrap() = None;
}

/// What each agent on this computer is doing (tools, files, skills, context), by session id: read
/// from its transcript by the tracker, shown here only.
#[tauri::command]
async fn agent_detail() -> Result<Value, String> {
    let v = run_tracker(vec!["agents".into(), "--detail".into(), "--json".into()]).await?;
    let list = v.as_array().cloned().or_else(|| v["sessions"].as_array().cloned()).unwrap_or_default();
    Ok(Value::Object(list.into_iter().filter_map(|s| Some((s["id"].as_str()?.to_string(), s.get("detail")?.clone()))).filter(|(_, d)| d.is_object()).collect()))
}

/// What agents load before you type: memory files, skills, subagents, MCP servers, hooks.
#[tauri::command]
async fn agent_context() -> Result<Value, String> {
    run_tracker(vec!["context".into(), "--json".into()]).await
}

/// The tracker's own status: mode, last sync, and the Claude account with whether it's approved.
#[tauri::command]
async fn tracking_status() -> Result<Value, String> {
    run_tracker(vec!["status".into(), "--json".into()]).await
}

/// DeviceTally's own memory (bytes) and CPU (%), for Settings.
#[tauri::command]
async fn self_usage() -> Result<(u64, f32), String> {
    #[cfg(unix)]
    {
        let out = std::process::Command::new("ps").args(["-o", "rss=", "-o", "%cpu=", "-p", &std::process::id().to_string()]).output().map_err(|e| e.to_string())?;
        let t = String::from_utf8_lossy(&out.stdout);
        let mut f = t.split_whitespace();
        let rss: u64 = f.next().and_then(|x| x.parse().ok()).ok_or("no reading")?;
        return Ok((rss * 1024, f.next().and_then(|x| x.parse().ok()).unwrap_or(0.0)));
    }
    #[cfg(not(unix))]
    Err("not available".into())
}

/// This computer's own signed audit log, with the chain check (About me).
#[tauri::command]
async fn my_audit() -> Result<Value, String> {
    run_tracker(vec!["audit".into(), "--json".into()]).await
}

/// Asks the admin to approve pausing or removing tracking; the tracker waits for the answer (up to
/// 10 minutes) and acts. The answer comes as a card.
#[tauri::command]
fn request_action(app: AppHandle, action: String, minutes: u32, reason: String) -> Result<(), String> {
    if !["pause", "uninstall"].contains(&action.as_str()) {
        return Err("bad_action".into());
    }
    tauri::async_runtime::spawn(async move {
        let mut args = vec!["request".to_string(), action.clone(), "--reason".into(), reason];
        if minutes > 0 {
            args.extend(["--minutes".into(), minutes.to_string()]);
        }
        match run_tracker(args).await {
            Ok(_) => show_card(&app, "Approved", &format!("Your admin approved: {action}.")),
            Err(e) => show_card(&app, "Not approved", &e),
        }
    });
    Ok(())
}

/// Agents' changes of state since `since` (ms), oldest first.
#[tauri::command]
fn agent_timeline(state: State<'_, AppState>, since: i64) -> Vec<activity::Change> {
    let mut v: Vec<_> = state.timeline.lock().unwrap().iter().filter(|c| c.at >= since).cloned().collect();
    v.sort_by_key(|c| c.at);
    v
}

#[tauri::command]
fn get_alerts(state: State<'_, AppState>) -> alerting::Studio {
    state.config.lock().unwrap().alerts.clone()
}

#[tauri::command]
async fn set_alerts(app: AppHandle, state: State<'_, AppState>, alerts: alerting::Studio) -> Result<(), String> {
    let mut c = state.config.lock().unwrap().clone();
    c.alerts = alerts;
    save_config(&app, &c)?;
    *state.config.lock().unwrap() = c;
    audit(&["alerts"]);
    Ok(())
}

/// The phone channels (channels.json in the tracker's folder, readable only by you).
#[tauri::command]
fn get_channels() -> Value {
    std::fs::read(agent_dir().join("channels.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_else(|| serde_json::json!({}))
}

#[tauri::command]
fn set_channels(channels: Value) -> Result<(), String> {
    let p = agent_dir().join("channels.json");
    let _ = std::fs::create_dir_all(agent_dir());
    let tmp = p.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(&channels).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
    }
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())?;
    audit(&["channels"]);
    Ok(())
}

/// Sends a test to one channel (Telegram, ntfy, Slack, Discord, webhook).
#[tauri::command]
async fn test_channel(name: String) -> Result<(), String> {
    run_tracker(vec!["alert".into(), "send".into(), "--event".into(), "test".into(), "--channels".into(), name, "--computer".into(), hostname()]).await.map(|_| ())
}

/// Where DeviceTally's notifications show: "" (top centre, under the notch) or "side" (top right).
#[tauri::command]
fn get_notice_place(state: State<'_, AppState>) -> String {
    state.config.lock().unwrap().notice_place.clone()
}

/// How long the pointer rests on the notch before the list of agents opens (ms), by its name in
/// Alerts. A sweep along the menu bar is shorter than any of them.
const HOVER_REST: [(&str, u32); 3] = [("quick", 150), ("normal", 300), ("slow", 600)];

/// Resting the pointer on the notch lists the agents (Alerts): "off", or how long a rest it takes.
#[tauri::command]
fn get_notch_hover(state: State<'_, AppState>) -> String {
    let c = state.config.lock().unwrap();
    if c.notch_hover_off {
        return "off".into();
    }
    HOVER_REST.iter().find(|(_, ms)| *ms == c.notch_hover_ms).map_or("normal", |(name, _)| name).into()
}

#[tauri::command]
fn set_notch_hover(app: AppHandle, state: State<'_, AppState>, mode: String) -> Result<(), String> {
    let mut c = state.config.lock().unwrap().clone();
    c.notch_hover_off = mode == "off";
    if let Some((_, ms)) = HOVER_REST.iter().find(|(name, _)| *name == mode) {
        c.notch_hover_ms = *ms;
    }
    save_config(&app, &c)?;
    *state.config.lock().unwrap() = c;
    Ok(())
}

/// Sets it and shows one in the new place.
#[tauri::command]
fn set_notice_place(app: AppHandle, state: State<'_, AppState>, place: String) -> Result<(), String> {
    let mut c = state.config.lock().unwrap().clone();
    c.notice_place = if place == "side" { place } else { String::new() };
    save_config(&app, &c)?;
    let _ = app.emit("dt:notice-place", c.notice_place.clone());
    *state.config.lock().unwrap() = c;
    // The card's window is made for one place: a new one next time.
    if let Some(w) = app.get_webview_window("card") {
        close_floating(&w);
    }
    let a = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(400)).await;
        if approve::waiting(&a) {
            approve::show(&a); // the prompt that was on it, in the new place
        } else {
            let side = a.state::<AppState>().config.lock().unwrap().notice_place == "side";
            show_card(&a, "Notifications show here now", if side { "To go back to the top centre: the small button on this card, or Alerts" } else { "Done, needs you and permission prompts" });
        }
    });
    Ok(())
}

/// Long commands (Alerts): whether zsh tells DeviceTally when a command that ran long finishes,
/// and from how many seconds: { on, over, file }. The tracker keeps one line in ~/.zshrc for it.
#[tauri::command]
async fn get_shell_hook() -> Result<Value, String> {
    run_tracker(vec!["shell-hook".into(), "status".into(), "--json".into()]).await
}

#[tauri::command]
async fn set_shell_hook(on: bool, over: u32) -> Result<(), String> {
    let mut args: Vec<String> = vec!["shell-hook".into(), if on { "on" } else { "off" }.into()];
    if on {
        args.extend(["--over".into(), over.clamp(5, 3600).to_string()]);
    }
    run_tracker(args).await.map(|_| ())
}

/// "Approve here" on or off: Claude Code's permission prompts as a card with Allow and Deny.
#[tauri::command]
async fn set_approve_here(on: bool) -> Result<(), String> {
    run_tracker(vec!["approve".into(), "here".into(), if on { "on" } else { "off" }.into()]).await.map(|_| ())
}

/// "Approve from your phone" on or off (a blocking hook, used only while you're away).
#[tauri::command]
async fn set_phone_approve(on: bool) -> Result<(), String> {
    run_tracker(vec!["approve".into(), if on { "on" } else { "off" }.into()]).await.map(|_| ())
}

/// Replies from Telegram: while away, a reply in the Telegram chat to a stopped agent's message is
/// its next instruction (the tracker's blocking Stop hook, `devicetally reply on|off`).
/// The Telegram chats the bot has heard from (Alerts, "Find chat"): [{id, name}], the latest first.
#[tauri::command]
async fn telegram_chats() -> Result<Value, String> {
    run_tracker(vec!["telegram-chats".into()]).await
}

/// Tells a stopped agent what to do next, from the Agents screen (`devicetally tell`): "" once it
/// has it, a line when it gets it later; an error says why it can't.
#[tauri::command]
async fn tell_agent(id: String, text: String) -> Result<String, String> {
    let said = run_tracker(vec!["tell".into(), id, text]).await?;
    let line = said.as_str().unwrap_or_default().trim();
    Ok(if line.starts_with('✓') { String::new() } else { line.to_string() })
}

/// How the reading of the chat goes: null while it does not run, else what stands in its way ("").
#[tauri::command]
fn telegram_status(state: State<'_, AppState>) -> Option<String> {
    let runs = state.listener.lock().unwrap().as_mut().is_some_and(|c| matches!(c.try_wait(), Ok(None)));
    let v: Value = std::fs::read(agent_dir().join("telegram.json")).ok().and_then(|b| serde_json::from_slice(&b).ok())?;
    runs.then(|| v["problem"].as_str().unwrap_or_default().to_string())
}

#[tauri::command]
async fn set_telegram_reply(on: bool) -> Result<(), String> {
    run_tracker(vec!["reply".into(), if on { "on" } else { "off" }.into()]).await.map(|_| ())
}

/// Plan limits through Claude Code's statusline: on or off.
#[tauri::command]
async fn set_limits_feed(state: State<'_, AppState>, on: bool) -> Result<(), String> {
    run_tracker(vec!["statusline".into(), if on { "on" } else { "off" }.into()]).await?;
    if !on {
        let _ = std::fs::remove_file(agent_dir().join("limits.json"));
        *state.limits.lock().unwrap() = None;
    }
    Ok(())
}

/// Whether Claude Code's statusline runs DeviceTally's (the plan-limits feed).
#[tauri::command]
fn limits_feed() -> bool {
    let home = std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_default();
    let dir = std::env::var("CLAUDE_CONFIG_DIR").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from(home).join(".claude"));
    std::fs::read(dir.join("settings.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).and_then(|v| v["statusLine"]["command"].as_str().map(|c| c.contains("devicetally") && c.contains("statusline"))).unwrap_or(false)
}

/// The latest plan limits (5-hour and weekly), from Claude Code's statusline.
#[tauri::command]
fn plan_limits(state: State<'_, AppState>) -> Option<alerting::Limits> {
    state.limits.lock().unwrap().clone().or_else(|| alerting::limits(&agent_dir()))
}

/// Projects seen lately (sessions now and finished tasks), for the alert grid's rows.
#[tauri::command]
fn recent_projects(state: State<'_, AppState>) -> Vec<String> {
    // By the plain name: "client-a/web" is only how two same-named projects are told apart while
    // both run, and a rule kept under it would stop matching afterwards.
    let plain = |p: String| p.rsplit('/').next().unwrap_or_default().to_string();
    let mut v: Vec<String> = activity::read(&agent_dir().join("activity")).into_iter().map(|s| plain(s.project)).collect();
    v.extend(state.agent_log.lock().unwrap().iter().map(|f| plain(f.project.clone())));
    v.retain(|p| !p.is_empty());
    let mut seen = std::collections::HashSet::new();
    v.retain(|p| seen.insert(p.clone()));
    v.truncate(12);
    v
}

/// Writes a line to the signed audit log (the tracker keeps it), in the background.
fn audit(what: &[&str]) {
    let detail = serde_json::json!({ "changed": what }).to_string();
    tauri::async_runtime::spawn(async move {
        let _ = run_tracker(vec!["audit".into(), "add".into(), "--actor".into(), "user".into(), "--action".into(), "settings".into(), "--detail".into(), detail]).await;
    });
}

/// From an agent's change of state (activity::alerts) to an event to route.
fn event_of(a: &activity::Alert) -> alerting::Event {
    alerting::Event { kind: if a.waiting { "needs_you" } else { "done" }, project: a.project.clone(), tool: a.tool.clone(), prompt: a.prompt.clone(), secs: a.secs, title: a.title.clone(), body: a.body.clone(), session: a.id.clone() }
}

/// The phone channels set up in channels.json (Telegram, ntfy, Slack, Discord, webhook).
fn phone_channels() -> Vec<String> {
    let v: Value = std::fs::read(agent_dir().join("channels.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let set = |k: &str, f: &str| v[k][f].as_str().is_some_and(|s| !s.trim().is_empty());
    [("telegram", "token"), ("ntfy", "topic"), ("slack", "url"), ("discord", "url"), ("webhook", "url")].iter().filter(|(k, f)| set(k, f)).map(|(k, _)| k.to_string()).collect()
}

fn hostname() -> String {
    #[cfg(target_os = "macos")]
    if let Ok(o) = std::process::Command::new("scutil").args(["--get", "ComputerName"]).output() {
        let n = String::from_utf8_lossy(&o.stdout).trim().to_string();
        if !n.is_empty() {
            return n;
        }
    }
    std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).ok().filter(|s| !s.is_empty()).or_else(|| std::fs::read_to_string("/etc/hostname").ok().map(|s| s.trim().to_string())).unwrap_or_else(|| "this computer".into())
}

/// Keeps the tracker reading the Telegram chat while replies are on (`devicetally listen`). It ends
/// by itself when they are turned off, when the chat changes (it is started again here), and when
/// this app does: its input is this process's.
fn listen_to_telegram(state: &AppState) {
    let mut child = state.listener.lock().unwrap();
    if child.as_mut().is_some_and(|c| matches!(c.try_wait(), Ok(None))) {
        return;
    }
    *child = None;
    let c = get_channels();
    let set = |f: &str| c["telegram"][f].as_str().is_some_and(|s| !s.trim().is_empty());
    if c["reply"] != true || !set("token") || !set("chat") {
        return;
    }
    let Ok(bin) = std::env::current_exe().map(|e| e.with_file_name(if cfg!(windows) { "devicetally.exe" } else { "devicetally" })) else { return };
    let mut cmd = std::process::Command::new(bin);
    cmd.arg("listen").stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    *child = cmd.spawn().ok();
}

/// Every 10 s: whether you're away (keeps the `away` marker the phone approvals read), the plan
/// limits, and the timed alerts (repeats, long tasks, limits).
fn alert_tick(app: &AppHandle, sessions: &[activity::Session]) {
    let state = app.state::<AppState>();
    let studio = state.config.lock().unwrap().alerts.clone();
    if !phone_channels().is_empty() || cfg!(not(target_os = "linux")) {
        // Unknown idle time (some Linux desktops): treated as away, so phone alerts still go out.
        let idle = alerting::idle_secs();
        state.idle_known.store(idle.is_some(), std::sync::atomic::Ordering::Relaxed);
        // A locked screen counts at once: you got up.
        let away = idle.is_some_and(|s| s >= alerting::AWAY_SECS) || alerting::screen_locked();
        let was = state.away.swap(away, std::sync::atomic::Ordering::Relaxed);
        // Gone and back: note when you left, and on return gather what happened meanwhile.
        if away && !was {
            let left = now_ms() - idle.unwrap_or(0) as i64 * 1000;
            *state.away_since.lock().unwrap() = Some(left);
            // A moment later: a permission prompt is asked on the phone by its own hook, with
            // buttons, once it sees the marker below; the alert that says the same then gives way.
            let missed = alerting::missed(&mut state.phone_held.lock().unwrap(), left, sessions);
            if !missed.is_empty() {
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(6)).await;
                    missed.iter().for_each(to_phone);
                });
            }
        } else if !away && was {
            if let Some(from) = state.away_since.lock().unwrap().take() {
                let log = state.agent_log.lock().unwrap().clone();
                if let Some(r) = alerting::recap(from, now_ms(), &log, sessions) {
                    let (d, w) = (r.done.len(), r.waiting.len());
                    let mut parts = vec![];
                    if d > 0 {
                        parts.push(format!("{d} finished"));
                    }
                    if w > 0 {
                        parts.push(format!("{w} {} you", if w == 1 { "needs" } else { "need" }));
                    }
                    show_card_with(app, "While you were away", &parts.join(" · "), "open:agents", Extra { what: "recap".into(), ..Default::default() }, 8);
                    *state.recap.lock().unwrap() = Some(r);
                }
            }
        }
        // Rewritten every tick while away: the phone approval hook ignores a marker older than a
        // minute (DeviceTally quit while you were away).
        let _ = if away { std::fs::write(agent_dir().join("away"), b"") } else { std::fs::remove_file(agent_dir().join("away")) };
    }
    listen_to_telegram(&state);
    let limits = alerting::limits(&agent_dir());
    let mut events = {
        let mut said = state.said.lock().unwrap();
        let mut ev = alerting::timed(&studio, &mut said, sessions, now_ms());
        if let Some(l) = &limits {
            ev.extend(alerting::limit_events(&studio, &mut said, l, now_ms()));
        }
        ev
    };
    *state.limits.lock().unwrap() = limits;
    // The day's summary, once, at its time.
    if !studio.digest_at.is_empty() {
        let now = chrono::Local::now();
        let (day, hm) = (now.format("%Y-%m-%d").to_string(), now.format("%H:%M").to_string());
        let midnight = now.date_naive().and_hms_opt(0, 0, 0).and_then(|t| t.and_local_timezone(chrono::Local).single()).map_or(now_ms() - 86_400_000, |t| t.timestamp_millis());
        let done = state.agent_log.lock().unwrap().iter().filter(|f| f.at >= midnight).count();
        let (worked, waited) = alerting::totals(&state.timeline.lock().unwrap(), sessions, midnight, now_ms());
        // The day it was last sent survives a restart (an update relaunch would send it again).
        let mark = app.path().app_config_dir().unwrap_or_default().join("digest-day");
        let mut said = state.said.lock().unwrap();
        if said.digest_day.is_empty() {
            said.digest_day = std::fs::read_to_string(&mark).unwrap_or_default().trim().to_string();
        }
        let before = said.digest_day.clone();
        if let Some(e) = alerting::digest(&studio, &mut said, &day, &hm, done, worked, waited) {
            events.push(e);
        }
        if said.digest_day != before {
            let _ = std::fs::write(&mark, &said.digest_day);
        }
    }
    for e in events.drain(..) {
        deliver(app, &e);
    }
    // Once a minute while agents run (and once after a task finishes): what the transcripts say.
    let tick = state.watch_tick.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let live = sessions.iter().any(|s| s.state == "working" || s.state == "waiting");
    let receipts = state.receipt_due.swap(false, std::sync::atomic::Ordering::Relaxed);
    if receipts || (live && tick % 6 == 0) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { watch_agents(&app, receipts).await });
    }
}

/// Reads what the agents are doing from their transcripts (the tracker does the reading): alerts
/// when one looks stuck or two edit the same file, and fills in the receipts of finished tasks.
async fn watch_agents(app: &AppHandle, receipts: bool) {
    let mut args = vec!["agents".to_string(), "--detail".into(), "--json".into()];
    if receipts {
        args.insert(2, "--git".into());
    }
    let Ok(out) = run_tracker(args).await else { return };
    let state = app.state::<AppState>();
    let events = alerting::watch_events(&mut state.said.lock().unwrap(), &out);
    for e in events {
        deliver(app, &e);
    }
    if receipts {
        let mut log = state.agent_log.lock().unwrap();
        let mut changed = false;
        for f in log.iter_mut().filter(|f| f.receipt.is_none() && !f.id.is_empty() && now_ms() - f.at < 15 * 60_000) {
            if let Some(r) = out.as_array().into_iter().flatten().find(|s| s["id"] == f.id.as_str()).and_then(activity::Receipt::of) {
                f.receipt = Some(r);
                changed = true;
            }
        }
        if changed {
            let _ = std::fs::write(agent_dir().join("app-agent-history.json"), serde_json::to_vec(&*log).unwrap_or_default());
        }
    }
}

/// A system notification. macOS: DeviceTally's own sender (shows even while DeviceTally is in front);
/// elsewhere the notification plugin.
/// `session`: the agent session it is about, for the card's Go button; or "open:<tab>" for a notice
/// whose details are on a screen of DeviceTally (its Open button); "" = neither.
/// `what`: what it is about, for the card's label and badge (see `Extra`).
fn notify_user(app: &AppHandle, title: &str, body: &str, sound: Option<&str>, session: &str, what: &str) {
    #[cfg(target_os = "macos")]
    notify_mac(app, title, body, sound, session, what, |_| {});
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (session, what);
        use tauri_plugin_notification::NotificationExt;
        let mut n = app.notification().builder().title(title).body(body);
        if let Some(s) = sound {
            n = n.sound(s);
        }
        let _ = n.show();
    }
}

/// Quiet hours (Alerts) are on right now. Alerts about agents ask in `deliver`; the notices that
/// are not about an agent (disk, a computer's tracking, a new version) ask here and come later.
pub(crate) fn quiet_now(app: &AppHandle) -> bool {
    use chrono::Timelike;
    let t = chrono::Local::now();
    app.state::<AppState>().config.lock().unwrap().alerts.quiet(t.hour() * 60 + t.minute())
}

/// The app in front (macOS bundle identifier; "" elsewhere or when not known).
fn front_app() -> String {
    #[cfg(target_os = "macos")]
    // SAFETY: plain AppKit getters; NSWorkspace may be asked from any thread.
    unsafe {
        use objc2::rc::Retained;
        use objc2::runtime::AnyObject;
        let ws: Retained<AnyObject> = objc2::msg_send![objc2::class!(NSWorkspace), sharedWorkspace];
        let app: Option<Retained<AnyObject>> = objc2::msg_send![&*ws, frontmostApplication];
        let id: Option<Retained<objc2_foundation::NSString>> = app.and_then(|a| objc2::msg_send![&*a, bundleIdentifier]);
        return id.map(|s| s.to_string()).unwrap_or_default();
    }
    #[cfg(not(target_os = "macos"))]
    String::new()
}

/// Whether a notice from `devicetally notify` is shown: not in quiet hours, and not while the app
/// the command ran in (`front`, from the shell hook) is the one in front: you are looking at it.
fn notice_wanted(quiet: bool, front: &str, in_front: &str) -> bool {
    !quiet && (front.is_empty() || front != in_front)
}

/// A notice from `devicetally notify` (the tracker's command line, through approve.rs's door):
/// shown like any other, with the "done" sound for one that finished and the "needs you" sound for
/// one that failed. `what`: "ok", "failed" or "note". False when it was not shown.
pub(crate) fn notify_from_cli(app: &AppHandle, title: &str, body: &str, what: &str, front: &str) -> bool {
    if title.is_empty() || !notice_wanted(quiet_now(app), front, &front_app()) {
        return false;
    }
    let what = if ["ok", "failed"].contains(&what) { what } else { "note" };
    let cfg = app.state::<AppState>().config.lock().unwrap().menubar.alerts.clone();
    notify_user(app, title, body, cfg.sound(what == "failed"), "", what);
    true
}

/// A notification when the disk passes 80% and 90% full (once each, until it drops back).
fn disk_check(app: &AppHandle) {
    let state = app.state::<AppState>();
    let cfg = state.config.lock().unwrap().menubar.alerts.clone();
    let s = state.sampler.lock().unwrap().sample();
    if s.disk_total == 0 {
        return;
    }
    let level = storage::alert_level(1.0 - s.disk_free as f64 / s.disk_total as f64);
    let quiet = quiet_now(app);
    let mut done = state.disk_alerted.lock().unwrap();
    if cfg.disk_alert && level > *done {
        if quiet {
            return; // said when quiet hours are over
        }
        notify_user(app, &format!("Disk {level}% full"), &format!("{} free. Storage shows what is using the space.", stats::bytes(s.disk_free)), cfg.sound(true), "open:storage", "disk");
    }
    *done = level;
}

/// Admin: a notification when a computer shows a new sign of tracking being blocked or removed.
async fn device_check(app: &AppHandle) {
    let state = app.state::<AppState>();
    let server = state.config.lock().unwrap().server.clone();
    let Some(token) = (!server.is_empty()).then(|| state.token(&server)).flatten() else { return };
    let Ok(res) = state.http.get(format!("{server}/api/devices")).header("cookie", format!("dt_session={token}")).send().await else { return };
    let Ok(devices) = res.json::<Value>().await else { return };
    level_versions(app, &devices).await;
    // Quiet hours: nothing is said, and what is new is found (against what was known before
    // them) at the first look afterwards. Only the very first look, which says nothing anyway and
    // notes what is already there, still happens.
    if quiet_now(app) && state.device_alerted.lock().unwrap().is_some() {
        return;
    }
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    let found = device_alerts(&devices, now);
    let new: Vec<_> = {
        let mut seen = state.device_alerted.lock().unwrap();
        let new = match seen.as_ref() {
            Some(s) => found.iter().filter(|(k, ..)| !s.contains(k)).cloned().collect(),
            None => vec![], // problems already there at start are shown in the window, not notified
        };
        *seen = Some(found.iter().map(|(k, ..)| k.clone()).collect());
        new
    };
    let sound = state.config.lock().unwrap().menubar.alerts.sound(true).map(String::from);
    for (_, title, body) in new.into_iter().take(3) {
        notify_user(app, &title, &body, sound.as_deref(), "open:devices", "device");
    }
}

/// One version on every computer of this server (the admin's app does this): a computer that
/// reports an older app than this one is asked to update at its next check-in, which is what
/// "Update now" in Devices does, once per version; one the admin set to "ask the user" is left to
/// its user. A computer already on a newer version means there is a release this one has not
/// looked for yet: it looks at its next round.
async fn level_versions(app: &AppHandle, devices: &Value) {
    // A build made on this computer is not a release: nothing follows it.
    if !local_build_line(app).is_empty() {
        return;
    }
    let state = app.state::<AppState>();
    let me = std::fs::read(agent_dir().join("state.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).and_then(|v| v["device_id"].as_str().map(String::from)).unwrap_or_default();
    // One request at a time, each from a fresh read of the settings: a row is saved whole, and the
    // admin may be changing the same row in Devices (its allowed projects, how it updates).
    for _ in 0..devices.as_array().map_or(0, Vec::len) + 1 {
        let Ok(settings) = api_remote(&state, "GET".into(), "/settings".into(), None).await else { return };
        let (mut asks, ahead) = level_plan(env!("CARGO_PKG_VERSION"), &me, devices, &settings, now_ms());
        if let Some(newer) = ahead {
            update::look_soon(app, &newer);
        }
        let Some((id, row)) = asks.pop() else { return };
        if api_remote(&state, "PUT".into(), format!("/settings/device/{id}"), Some(row)).await.is_err() {
            return;
        }
    }
}

fn version_of(s: &str) -> Option<(u32, u32, u32)> {
    let mut p = s.trim().split('.').map(|x| x.parse::<u32>().ok());
    Some((p.next()??, p.next()??, p.next()??))
}

/// What `level_versions` does, from the server's device list and settings rows: the settings row
/// to save for each computer that is behind `mine` (its own row, with the request added), and
/// the newest version a computer is ahead of `mine` with, if any. `me`: this computer's id (it
/// never asks itself).
fn level_plan(mine: &str, me: &str, devices: &Value, settings: &Value, now: i64) -> (Vec<(String, Value)>, Option<String>) {
    let Some(my) = version_of(mine) else { return (vec![], None) };
    // A row's settings are kept as JSON text.
    let row = |scope: &str, id: &str| {
        settings.as_array().into_iter().flatten().find(|r| r["scope"] == scope && r["scope_id"].as_str().unwrap_or_default() == id)
            .and_then(|r| match &r["json"] { Value::String(t) => serde_json::from_str::<Value>(t).ok(), v => Some(v.clone()) })
            .filter(Value::is_object).unwrap_or_else(|| serde_json::json!({}))
    };
    let global_ask = row("global", "")["app_updates"] == "ask";
    let (mut asks, mut ahead) = (vec![], None::<(u32, u32, u32)>);
    for d in devices.as_array().into_iter().flatten().filter(|d| d["revoked_at"].is_null()) {
        let (Some(id), Some(theirs)) = (d["id"].as_str(), d["health"]["app"].as_str().and_then(version_of)) else { continue };
        if id == me || theirs == my {
            continue;
        }
        if theirs > my {
            ahead = ahead.max(Some(theirs));
            continue;
        }
        let mut own = row("device", id);
        let ask = own["app_updates"].as_str().map_or(global_ask, |m| m == "ask");
        // Asked already for this version, or for a newer one by another of the admin's computers
        // (two of them on different versions must not take turns asking).
        if ask || own["update_for"].as_str().and_then(version_of).is_some_and(|v| v >= my) {
            continue;
        }
        own["update_now"] = now.into();
        own["update_for"] = mine.into();
        asks.push((id.to_string(), own));
    }
    (asks, ahead.map(|(a, b, c)| format!("{a}.{b}.{c}")))
}

/// (key, title, body) for each tracking problem in the admin's device list: blocks, missing hooks,
/// pause, and events from the last day (a lost internet connection isn't one).
fn device_alerts(devices: &Value, now: i64) -> Vec<(String, String, String)> {
    let mut out = vec![];
    for d in devices.as_array().into_iter().flatten().filter(|d| d["revoked_at"].is_null()) {
        let (id, name, h) = (d["id"].as_str().unwrap_or(""), d["name"].as_str().unwrap_or("A computer"), &d["health"]);
        let mut add = |key: String, body: &str| out.push((format!("{id}:{key}"), name.to_string(), body.to_string()));
        if h["server_blocked"].as_bool() == Some(true) {
            add("blocked".into(), "DeviceTally's server is blocked in its hosts file (usage still gets through).");
        } else if h["dns_routed"].as_bool() == Some(true) {
            add("dns".into(), "DNS on this computer blocks DeviceTally's server (usage still gets through).");
        }
        if h["hooks"].as_str() == Some("missing") {
            add("hooks".into(), "Claude Code tracking hooks are missing.");
        }
        if h["paused"].as_bool() == Some(true) {
            add("paused".into(), "Tracking is paused.");
        }
        for e in h["events"].as_array().into_iter().flatten() {
            let (at, text) = (e["at"].as_i64().unwrap_or(0), e["text"].as_str().unwrap_or(""));
            if now - at < 86_400_000 && !text.contains("no internet connection") {
                add(format!("ev:{at}:{}", e["kind"].as_str().unwrap_or("")), text);
            }
        }
    }
    out
}

/// Storage on this computer (read-only), for the Storage tab: the bundled tracker scans (the same
/// scan as `devicetally storage`, on macOS, Linux and Windows).
#[tauri::command]
async fn storage_scan() -> Result<Value, String> {
    run_tracker(vec!["storage".into(), "--json".into()]).await
}

/// Free space over the last 30 days, for the Storage tab's trend (no scan).
#[tauri::command]
async fn storage_history() -> Result<Value, String> {
    run_tracker(vec!["storage".into(), "history".into(), "--json".into()]).await
}

/// Notes today's free space in the tracker's storage history, once a day: the trend keeps going in
/// "just this computer" mode too, where no background sync runs.
async fn storage_sample() {
    static DAY: Mutex<String> = Mutex::new(String::new());
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    if *DAY.lock().unwrap() == today {
        return;
    }
    if run_tracker(vec!["storage".into(), "sample".into()]).await.is_ok() {
        *DAY.lock().unwrap() = today;
    }
}

/// Opens Privacy & Security → Full Disk Access, where DeviceTally can be turned on once.
#[tauri::command]
async fn open_full_disk_access(app: AppHandle) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_url("x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles", None::<&str>).map_err(|e| e.to_string())
}

/// Moves a cache folder to the Bin (recoverable until the Bin is emptied): the tracker checks it's
/// one DeviceTally may move. On macOS the app then moves it with macOS's own call, so Finder's Put
/// Back works; elsewhere the tracker moves it (Recycle Bin on Windows, the desktop's Trash on Linux).
/// The UI asks first.
#[tauri::command]
async fn trash_path(path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        run_tracker(vec!["storage".into(), "trash".into(), "--check".into(), "--json".into(), path.clone()]).await?;
        use objc2_foundation::{NSFileManager, NSString, NSURL};
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path));
        NSFileManager::defaultManager().trashItemAtURL_resultingItemURL_error(&url, None).map_err(|e| e.localizedDescription().to_string())
    }
    #[cfg(not(target_os = "macos"))]
    run_tracker(vec!["storage".into(), "trash".into(), "--json".into(), path]).await.map(|_| ())
}

/// Shows a file or folder in Finder (Explorer on Windows). Only paths inside the home folder.
#[tauri::command]
async fn reveal_path(path: String) -> Result<(), String> {
    let home = PathBuf::from(std::env::var("HOME").unwrap_or_default());
    let p = PathBuf::from(&path);
    if !p.starts_with(&home) || path.contains("..") || !p.exists() {
        return Err("not_found".into());
    }
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg("-R").arg(&p).spawn();
    #[cfg(windows)]
    let r = std::process::Command::new("explorer").arg(format!("/select,{}", p.display())).spawn();
    #[cfg(all(not(target_os = "macos"), not(windows)))]
    let r = std::process::Command::new("xdg-open").arg(p.parent().unwrap_or(&p)).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

/// Opens System Settings → Notifications (macOS), to allow DeviceTally's banners.
#[tauri::command]
fn open_notification_settings() {
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg("x-apple.systempreferences:com.apple.Notifications-Settings.extension").spawn();
}

/// Settings → Agent status: try the current alerts.
#[tauri::command]
async fn test_alert(app: AppHandle, state: State<'_, AppState>, waiting: bool) -> Result<String, String> {
    let cfg = state.config.lock().unwrap().menubar.alerts.clone();
    let a = if waiting {
        activity::Alert { waiting: true, title: "Claude Code needs you".into(), body: "devicetally · a permission or a question (test)".into(), ..Default::default() }
    } else {
        activity::Alert { waiting: false, title: "Claude Code finished".into(), body: "devicetally · took 3 min (test)".into(), ..Default::default() }
    };
    // With a notification: send it and say how it was shown (macOS's own, or DeviceTally's card).
    let banner = if waiting { cfg.wait_banner } else { cfg.done_banner };
    #[cfg(target_os = "macos")]
    if banner {
        let (tx, rx) = tokio::sync::oneshot::channel();
        let tx = Mutex::new(Some(tx));
        notify_mac(&app, &a.title, &a.body, cfg.sound(waiting), "", if waiting { "needs_you" } else { "done" }, move |r| {
            if let Some(tx) = tx.lock().unwrap().take() {
                let _ = tx.send(r);
            }
        });
        return Ok(rx.await.unwrap_or("card").into());
    }
    if banner {
        notify_user(&app, &a.title, &a.body, cfg.sound(waiting), "", if waiting { "needs_you" } else { "done" });
    } else if let Some(s) = cfg.sound(waiting) {
        play_sound(s);
    }
    Ok("shown".into())
}

/// Folders macOS looks in for alert sounds, the user's own first (same order as notifications use).
fn sound_dirs() -> Vec<PathBuf> {
    let home = PathBuf::from(std::env::var("HOME").unwrap_or_default());
    if cfg!(target_os = "macos") {
        vec![home.join("Library/Sounds"), PathBuf::from("/Library/Sounds"), PathBuf::from("/System/Library/Sounds")]
    } else if cfg!(windows) {
        vec![PathBuf::from(std::env::var("WINDIR").unwrap_or_else(|_| "C:\\Windows".into())).join("Media")]
    } else {
        // The freedesktop sound theme (GNOME, KDE, XFCE…), and any the user added.
        vec![home.join(".local/share/sounds"), PathBuf::from("/usr/share/sounds/freedesktop/stereo"), PathBuf::from("/usr/share/sounds")]
    }
}

/// The file for an alert sound by name. A name this system lacks (a Mac sound such as "Glass" on
/// Windows or Linux) falls back to the system's usual notification sound.
fn sound_file(name: &str) -> Option<PathBuf> {
    let files: Vec<PathBuf> = sound_dirs().into_iter().flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten()).map(|e| e.path()).collect();
    let by = |n: &str| files.iter().find(|p| p.file_stem().is_some_and(|s| s.to_string_lossy().eq_ignore_ascii_case(n))).cloned();
    let fallback: &[&str] = if cfg!(windows) { &["Windows Notify System Generic", "Windows Notify", "notify", "chimes"] } else if cfg!(target_os = "linux") { &["complete", "message", "bell"] } else { &[] };
    by(name).or_else(|| fallback.iter().find_map(|n| by(n)))
}

/// Every alert sound on this Mac: the system's and any the user added to ~/Library/Sounds.
#[tauri::command]
async fn list_sounds() -> Result<Vec<String>, String> {
    let mut names: Vec<String> = vec![];
    for dir in sound_dirs() {
        for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let p = e.path();
            if p.extension().is_some_and(|x| ["aiff", "aif", "wav", "caf", "m4a", "mp3", "oga", "ogg"].contains(&x.to_string_lossy().to_lowercase().as_str())) {
                if let Some(n) = p.file_stem().map(|n| n.to_string_lossy().into_owned()) {
                    if !names.contains(&n) {
                        names.push(n);
                    }
                }
            }
        }
    }
    names.sort();
    Ok(names)
}

#[tauri::command]
async fn preview_sound(name: String) -> Result<(), String> {
    if !name.is_empty() && !name.contains('/') && !name.contains("..") {
        play_sound(&name);
    }
    Ok(())
}

/// macOS: DeviceTally's own notice (the island under the notch, or the card), always. `result`
/// gets "card", or "system" when Apple's notification system took it.
///
/// Apple's system is not asked any more, except with DEVICETALLY_SYSTEM_NOTIFICATIONS=1 (a
/// support switch). Until 2.5 it was asked first and always refused, because the app was ad-hoc
/// signed. From 2.5 the release builds carry a certificate (scripts/mac-cert.sh), and macOS might
/// say yes to that: it would then put up its own question at the first notice, and every notice
/// after an Allow would be a plain banner, without Go, Allow and Deny, or what is waiting behind
/// it. The island is what DeviceTally's notices are.
#[cfg(target_os = "macos")]
fn notify_mac(app: &AppHandle, title: &str, body: &str, sound: Option<&str>, session: &str, what: &str, result: impl Fn(&'static str) + Send + Sync + 'static) {
    let (t, b, s, what) = (title.to_string(), body.to_string(), sound.map(String::from), what.to_string());
    // A card about an agent says which session ("agent:<id>"): its button jumps to that window.
    let kind = if session.is_empty() || session.starts_with("open:") { session.to_string() } else { format!("agent:{session}") };
    let app2 = app.clone();
    let own = move || {
        show_card_with(&app2, &t, &b, &kind, Extra { what: what.clone(), ..Default::default() }, 6);
        if let Some(s) = &s {
            play_sound(s);
        }
    };
    if std::env::var("DEVICETALLY_SYSTEM_NOTIFICATIONS").is_err() {
        own();
        return result("card");
    }
    notify::send(title, body, sound, move |r| {
        if r.is_ok() {
            return result("system");
        }
        own();
        result("card");
    });
}

/// DeviceTally's own notification: a small card at the top right, over any app (even full screen),
/// gone after 6 s; a click opens DeviceTally.
fn show_card(app: &AppHandle, title: &str, body: &str) {
    show_card_as(app, title, body, "", 6);
}

/// How far the notch notice's window reaches above the screen (its glass has this corner radius).
#[cfg(target_os = "macos")]
const HANG: f64 = 22.0;

/// The height of the menu bar on the built-in screen where it has a notch (0 without one), kept
/// for the pointer watch too. Main thread only.
#[cfg(target_os = "macos")]
static NOTCH_INSET: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

#[cfg(target_os = "macos")]
fn notch_inset() -> f64 {
    // SAFETY: called on the main thread (window work, and once at start).
    let mtm = unsafe { objc2_foundation::MainThreadMarker::new_unchecked() };
    let top = objc2_app_kit::NSScreen::screens(mtm).firstObject().map(|s| s.safeAreaInsets().top).unwrap_or(0.0).clamp(0.0, 60.0);
    NOTCH_INSET.store(top as u32, std::sync::atomic::Ordering::Relaxed);
    top
}

/// The notch of the screen with the menu bar: its left and right edges (screen points) and its
/// height. None on a screen without one. Main thread only.
#[cfg(target_os = "macos")]
fn notch_span() -> Option<(f64, f64, f64)> {
    let inset = notch_inset();
    // SAFETY: called on the main thread.
    let mtm = unsafe { objc2_foundation::MainThreadMarker::new_unchecked() };
    let screen = objc2_app_kit::NSScreen::screens(mtm).firstObject()?;
    if inset <= 0.0 {
        HARDWARE_ISLAND.store(false, std::sync::atomic::Ordering::Relaxed);
        return None;
    }
    // The notch lies between the two free areas of the menu bar beside it.
    let (frame, left, right) = (screen.frame(), screen.auxiliaryTopLeftArea(), screen.auxiliaryTopRightArea());
    let (x0, x1) = (left.origin.x + left.size.width, right.origin.x);
    let mid = frame.origin.x + frame.size.width / 2.0;
    if island_gap(x1 - x0, frame.size.width) {
        HARDWARE_ISLAND.store(true, std::sync::atomic::Ordering::Relaxed);
        return None;
    }
    HARDWARE_ISLAND.store(false, std::sync::atomic::Ordering::Relaxed);
    Some(if x1 - x0 > 40.0 && x1 - x0 < 400.0 { (x0, x1, inset) } else { (mid - 95.0, mid + 95.0, inset) })
}

/// The MacBook Pro with a Dynamic Island in place of the notch (late 2026): the gap in its menu
/// bar is a pill of about 59 to 70 pt on a screen about 1512 pt wide (some 4% of the width), where
/// a notch takes 11 to 13% (179 of 1470 pt on a MacBook Air, about 190 of 1512 on a 14-inch Pro).
/// As a share of the screen's width, because a scaled resolution ("Larger Text", "More Space")
/// changes both in points and leaves the share as it is. macOS draws its own activities around
/// that pill, so DeviceTally draws nothing there: no strip, no island, and its notices show at the
/// top right. (Reasoned from Apple's figures; no such Mac was at hand.)
#[cfg(any(target_os = "macos", test))]
fn island_gap(width: f64, screen: f64) -> bool {
    screen > 0.0 && width / screen > 0.02 && width / screen < 0.08
}

#[cfg(target_os = "macos")]
static HARDWARE_ISLAND: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The island's place on the screen while it shows (x, y, width, height in screen points, y up).
#[cfg(target_os = "macos")]
static CARD_RECT: Mutex<Option<[f64; 4]>> = Mutex::new(None);

/// Whether the pointer is on the island: it stays open as long as you're on it.
fn pointer_on_card() -> bool {
    #[cfg(target_os = "macos")]
    if let Some([x, y, w, h]) = *CARD_RECT.lock().unwrap() {
        // SAFETY: a class method that only reads the pointer's place.
        let p: objc2_foundation::NSPoint = unsafe { objc2::msg_send![objc2::class!(NSEvent), mouseLocation] };
        return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h + 2.0;
    }
    false
}

/// The island's size when open, without the notch's own height; and the margin its window keeps
/// around it for the bounce and the shadow.
#[cfg(target_os = "macos")]
const ISLAND: (f64, f64, f64, f64) = (460.0, 60.0, 40.0, 44.0);

/// The notice grows out of the notch: from the notch's size to a little past its own, then settles.
/// `hang`: how far the window reaches above the screen.
#[cfg(target_os = "macos")]
fn spring_out(w: &tauri::WebviewWindow, grow: bool, hang: f64) {
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    let Ok(ptr) = w.ns_window() else { return };
    // SAFETY: Tauri returns the live NSWindow for this webview window, on the main thread.
    let win = unsafe { &*(ptr as *const objc2_app_kit::NSWindow) };
    // Where it ends up: centred on the screen with the menu bar, `HANG` above its top edge.
    // SAFETY: on the main thread.
    let mtm = unsafe { objc2_foundation::MainThreadMarker::new_unchecked() };
    let Some(screen) = objc2_app_kit::NSScreen::screens(mtm).firstObject().map(|s| s.frame()) else { return };
    let size = win.frame().size;
    let end = NSRect::new(NSPoint::new(screen.origin.x + (screen.size.width - size.width) / 2.0, screen.origin.y + screen.size.height + hang - size.height), size);
    if !grow {
        win.setFrame_display(end, true);
        return;
    }
    // Same top edge and centre, another size.
    let sized = |w: f64, h: f64| NSRect::new(NSPoint::new(end.origin.x + (end.size.width - w) / 2.0, end.origin.y + end.size.height - h), NSSize::new(w, h));
    let glide = |to: NSRect, secs: f64| unsafe {
        let ctx = objc2::class!(NSAnimationContext);
        let _: () = objc2::msg_send![ctx, beginGrouping];
        let now: objc2::rc::Retained<objc2::runtime::AnyObject> = objc2::msg_send![ctx, currentContext];
        let _: () = objc2::msg_send![&*now, setDuration: secs];
        let proxy: objc2::rc::Retained<objc2_app_kit::NSWindow> = objc2::msg_send![win, animator];
        proxy.setFrame_display(to, true);
        let _: () = objc2::msg_send![ctx, endGrouping];
    };
    win.setFrame_display(sized(190.0, (end.size.height - 60.0).max(hang + 6.0)), true);
    glide(sized(end.size.width + 18.0, end.size.height + 7.0), 0.2);
    let w2 = w.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(210)).await;
        let w3 = w2.clone();
        let _ = w2.run_on_main_thread(move || {
            let Ok(ptr) = w3.ns_window() else { return };
            // SAFETY: as above.
            let win = unsafe { &*(ptr as *const objc2_app_kit::NSWindow) };
            unsafe {
                let ctx = objc2::class!(NSAnimationContext);
                let _: () = objc2::msg_send![ctx, beginGrouping];
                let now: objc2::rc::Retained<objc2::runtime::AnyObject> = objc2::msg_send![ctx, currentContext];
                let _: () = objc2::msg_send![&*now, setDuration: 0.16f64];
                let proxy: objc2::rc::Retained<objc2_app_kit::NSWindow> = objc2::msg_send![win, animator];
                proxy.setFrame_display(end, true);
                let _: () = objc2::msg_send![ctx, endGrouping];
            }
        });
    });
}

/// macOS, notices under the notch: moving the pointer onto the notch opens a notice with what the
/// agents are doing. An empty, see-through panel lies exactly over the notch (nothing can be
/// clicked there anyway) and macOS says when the pointer enters it: no work at all until then.
#[cfg(target_os = "macos")]
static HOVER_APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();

#[cfg(target_os = "macos")]
objc2::define_class!(
    #[unsafe(super(objc2_app_kit::NSView, objc2_app_kit::NSResponder, objc2::runtime::NSObject))]
    #[thread_kind = objc2::MainThreadOnly]
    #[name = "DeviceTallyNotchView"]
    struct NotchView;

    impl NotchView {
        // Opens after the pointer has rested on the notch for a moment (not when it only sweeps
        // along the menu bar), with a light tap on the trackpad.
        #[unsafe(method(mouseEntered:))]
        fn entered(&self, _event: &objc2::runtime::AnyObject) {
            let Some(app) = HOVER_APP.get() else { return };
            OVER_NOTCH.store(true, std::sync::atomic::Ordering::Relaxed);
            // Which entry this is: the rest is counted from the latest one (a pointer that crossed
            // the notch, left and came back has only rested since it came back).
            let entry = NOTCH_ENTRY.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
            let app = app.clone();
            let rest = match app.state::<AppState>().config.lock().unwrap().notch_hover_ms {
                0 => 300,
                ms => ms,
            };
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(rest as u64)).await;
                let a = app.clone();
                let _ = app.run_on_main_thread(move || {
                    let state = a.state::<AppState>();
                    let (place_side, hover_off) = {
                        let c = state.config.lock().unwrap();
                        (c.notice_place == "side", c.notch_hover_off)
                    };
                    if !OVER_NOTCH.load(std::sync::atomic::Ordering::Relaxed) || NOTCH_ENTRY.load(std::sync::atomic::Ordering::Relaxed) != entry || place_side || hover_off || (state.card_id.load(std::sync::atomic::Ordering::Relaxed) != 0 && a.get_webview_window("card").is_some_and(|w| w.is_visible().unwrap_or(false))) {
                        return; // turned off, or a notice is showing (one that is closing opens again)
                    }
                    // Only as the island: its rows are drawn there (the screen with the notch may
                    // no longer be the one with the menu bar).
                    if notch_span().is_none() {
                        return;
                    }
                    // Nothing to list: the notch stays as it is (it used to open to say so, with
                    // "Click to open DeviceTally").
                    let (title, rows, n) = glance(now_ms());
                    if n == 0 {
                        return;
                    }
                    // SAFETY: AppKit's haptic performer, on the main thread (1 = alignment, 0 = default time).
                    unsafe {
                        let tap: objc2::rc::Retained<objc2::runtime::AnyObject> = objc2::msg_send![objc2::class!(NSHapticFeedbackManager), defaultPerformer];
                        let _: () = objc2::msg_send![&*tap, performFeedbackPattern: 1isize, performanceTime: 0usize];
                    }
                    show_card_as(&a, &title, &rows, &format!("glance:{n}"), 5);
                });
            });
        }

        #[unsafe(method(mouseExited:))]
        fn exited(&self, _event: &objc2::runtime::AnyObject) {
            OVER_NOTCH.store(false, std::sync::atomic::Ordering::Relaxed);
        }
    }
);

#[cfg(target_os = "macos")]
static OVER_NOTCH: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// How many times the pointer has come onto the notch.
#[cfg(target_os = "macos")]
static NOTCH_ENTRY: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// The strip over the notch (kept for the whole run) and what it was last placed for: the notch's
/// left and right edges, its height and the top of its screen. Main thread only.
#[cfg(target_os = "macos")]
static NOTCH_STRIP: Mutex<Option<(usize, Option<[i64; 4]>)>> = Mutex::new(None);

#[cfg(target_os = "macos")]
fn watch_notch(app: AppHandle) {
    let _ = HOVER_APP.set(app.clone());
    place_notch(&app);
}

/// Puts the strip over the notch of the screen with the menu bar, and keeps it there: asked again
/// every ten seconds, it moves the strip when the displays changed (another main display, another
/// resolution) and takes it away while the screen with the menu bar has no notch (lid closed on a
/// monitor). It used to be placed once at start: started with the lid closed, the list never
/// opened until DeviceTally was started again.
#[cfg(target_os = "macos")]
fn place_notch(app: &AppHandle) {
    use objc2::rc::{Allocated, Retained};
    use objc2::runtime::AnyObject;
    use objc2::{msg_send, MainThreadOnly};
    use objc2_app_kit::{NSPopUpMenuWindowLevel, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    let _ = app.run_on_main_thread(move || {
        // SAFETY: on the main thread.
        let mtm = unsafe { objc2_foundation::MainThreadMarker::new_unchecked() };
        let top = objc2_app_kit::NSScreen::screens(mtm).firstObject().map(|s| s.frame()).map(|f| f.origin.y + f.size.height).unwrap_or(0.0);
        let span = notch_span();
        let want = span.map(|(x0, x1, inset)| [x0 as i64, x1 as i64, inset as i64, top as i64]);
        let mut strip = NOTCH_STRIP.lock().unwrap();
        let at = span.map(|(x0, x1, inset)| NSRect::new(NSPoint::new(x0, top - inset), NSSize::new(x1 - x0, inset)));
        match (*strip, at) {
            (Some((_, placed)), _) if placed == want => {}
            (Some((ptr, _)), at) => {
                // SAFETY: the panel made below, never released.
                let panel = unsafe { &*(ptr as *const NSWindow) };
                match at {
                    Some(at) => {
                        panel.setFrame_display(at, false);
                        panel.orderFrontRegardless();
                    }
                    None => panel.orderOut(None),
                }
                *strip = Some((ptr, want));
            }
            (None, None) => {}
            (None, Some(at)) => {
                // SAFETY: plain AppKit calls on the main thread; the panel and its view live for the whole run.
                unsafe {
                    let panel: Retained<NoticePanel> = msg_send![NoticePanel::alloc(mtm), initWithContentRect: at, styleMask: NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel, backing: 2usize, defer: false];
                    panel.setReleasedWhenClosed(false);
                    panel.setOpaque(false);
                    panel.setBackgroundColor(Some(&objc2_app_kit::NSColor::clearColor()));
                    panel.setHasShadow(false);
                    panel.setLevel(NSPopUpMenuWindowLevel);
                    panel.setCollectionBehavior(NSWindowCollectionBehavior::CanJoinAllSpaces | NSWindowCollectionBehavior::FullScreenAuxiliary | NSWindowCollectionBehavior::Stationary | NSWindowCollectionBehavior::IgnoresCycle);
                    let bounds = NSRect::new(NSPoint::new(0.0, 0.0), at.size);
                    let view: Retained<NotchView> = msg_send![NotchView::alloc(mtm), initWithFrame: bounds];
                    let area: Allocated<AnyObject> = msg_send![objc2::class!(NSTrackingArea), alloc];
                    // Entered and exited (0x01), whichever app is in front (0x80), over what shows of
                    // the view (0x200: it follows the strip when that is moved).
                    let area: Retained<AnyObject> = msg_send![area, initWithRect: bounds, options: 0x281usize, owner: &*view, userInfo: Option::<&AnyObject>::None];
                    let _: () = msg_send![&*view, addTrackingArea: &*area];
                    panel.setContentView(Some(&view));
                    panel.orderFrontRegardless();
                    *strip = Some((Retained::into_raw(panel) as usize, want));
                }
            }
        }
    });
}

/// The system's own glass (macOS 26 and later, as its volume overlay) under the notice's page.
/// False where there is none: the older dark material is used then.
#[cfg(target_os = "macos")]
fn has_glass() -> bool {
    objc2::runtime::AnyClass::get(c"NSGlassEffectView").is_some()
}

#[cfg(target_os = "macos")]
fn add_glass(w: &tauri::WebviewWindow) {
    use objc2::rc::{Allocated, Retained};
    use objc2::msg_send;
    let (Ok(ptr), Some(cls)) = (w.ns_window(), objc2::runtime::AnyClass::get(c"NSGlassEffectView")) else { return };
    // SAFETY: Tauri returns the live NSWindow for this webview window, on the main thread.
    let win = unsafe { &*(ptr as *const objc2_app_kit::NSWindow) };
    let Some(content) = win.contentView() else { return };
    // SAFETY: a plain view, sized with the window, put below the page.
    unsafe {
        let alloc: Allocated<objc2_app_kit::NSView> = msg_send![cls, alloc];
        let glass: Retained<objc2_app_kit::NSView> = msg_send![alloc, initWithFrame: content.bounds()];
        let _: () = msg_send![&*glass, setAutoresizingMask: 18usize]; // width and height
        let _: () = msg_send![&*glass, setCornerRadius: HANG];
        let _: () = msg_send![&*content, addSubview: &*glass, positioned: -1isize, relativeTo: Option::<&objc2_app_kit::NSView>::None];
    }
}

/// What the agents are doing (the notch's hover): a title, and a row per agent with its own Go
/// (the ones that need you first, then working, then finished, newest first; four at most), as
/// JSON for the page. With several projects open, each is named and reached by its own row.
#[cfg(target_os = "macos")]
fn glance(now: i64) -> (String, String, usize) {
    glance_of(activity::read(&agent_dir().join("activity")), now, &GLANCE_HIDDEN.lock().unwrap())
}

/// Rows taken off the notch's list (its ×, its Clear, or a Go on a finished one): the session and
/// the moment its state began. A row comes back when that changes (it needs you, it finishes, a new
/// task), so hiding one never hides what it does next.
static GLANCE_HIDDEN: Mutex<std::collections::BTreeMap<String, i64>> = Mutex::new(std::collections::BTreeMap::new());

/// The list's ×, and its Clear (`id` ""): every finished one). The list shows again without it, or
/// closes when nothing is left.
#[tauri::command]
fn glance_hide(app: AppHandle, id: String) {
    let all = activity::read(&agent_dir().join("activity"));
    {
        let mut hidden = GLANCE_HIDDEN.lock().unwrap();
        let alive: std::collections::BTreeSet<&str> = all.iter().map(|s| s.id.as_str()).collect();
        hidden.retain(|k, _| alive.contains(k.as_str()));
        for s in all.iter().filter(|s| if id.is_empty() { s.state == "done" } else { s.id == id }) {
            hidden.insert(s.id.clone(), s.since);
        }
    }
    #[cfg(target_os = "macos")]
    if CARD_KIND.lock().unwrap().starts_with("glance") && app.get_webview_window("card").is_some_and(|w| w.is_visible().unwrap_or(false)) {
        let (title, rows, n) = glance(now_ms());
        if n == 0 {
            card_action(app, false);
        } else {
            show_card_as(&app, &title, &rows, &format!("glance:{n}"), 5);
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// The notch's list: the agents that need you, then the ones working, then the finished ones (for
/// an hour; DeviceTally's window keeps them all). Four rows at most, so it never covers the screen:
/// with more, the finished ones become one row ("3 done", with Clear), and past that a last row
/// says how many more there are.
#[cfg(any(target_os = "macos", test))]
fn glance_of(mut all: Vec<activity::Session>, now: i64, hidden: &std::collections::BTreeMap<String, i64>) -> (String, String, usize) {
    let age = |s: &activity::Session| match s.state.as_str() {
        "working" => 3 * 3600_000,
        "waiting" => 86_400_000,
        _ => 3600_000,
    };
    all.retain(|s| !s.ended && now - s.since < age(s) && hidden.get(&s.id) != Some(&s.since));
    let live = |state: &str| all.iter().filter(|s| s.state == state).count();
    let (working, waiting, done) = (live("working"), live("waiting"), live("done"));
    let title = match (working, waiting) {
        (0, 0) if done == 0 => "No agents running".to_string(),
        (0, 0) => format!("{done} done"),
        (w, 0) => format!("{w} working"),
        (0, n) => format!("{n} need you").replace("1 need you", "1 needs you"),
        (w, n) => format!("{w} working · {n} waiting for you"),
    };
    all.sort_by_key(|s| (s.state != "waiting", s.state != "working", -s.since));
    let row = |s: &activity::Session| serde_json::json!({ "id": s.id, "state": s.state, "project": s.project, "prompt": s.prompt });
    let active = all.len() - done;
    let mut rows: Vec<Value> = if all.len() <= 4 {
        all.iter().map(row).collect()
    } else if active <= 3 {
        // The finished ones as one row, with Clear.
        let mut r: Vec<Value> = all[..active].iter().map(row).collect();
        r.push(serde_json::json!({ "id": "", "state": "done_all", "project": format!("{done} done"), "prompt": "" }));
        r
    } else {
        all[..4].iter().map(row).collect()
    };
    // Past four that need you or work: a last row says how many more there are (finished ones too).
    let rest = if all.len() > 4 && active > 3 { all.len() - 4 } else { 0 };
    if rest > 0 {
        rows.push(serde_json::json!({ "id": "", "state": "more", "project": format!("{rest} more"), "prompt": "" }));
    }
    let n = rows.len();
    (title, Value::Array(rows).to_string(), n)
}

/// How many lines of a permission prompt's command the island shows below its first row: none
/// while the command fits beside the buttons, else the whole of it on up to four lines (the page
/// lays it out the same way: `ASK_LINE` characters a line).
#[cfg(any(target_os = "macos", test))]
fn ask_lines(body: &str) -> usize {
    const ASK_SHORT: usize = 30;
    // What a line of the island holds in its code font, with a little to spare (61 fit).
    const ASK_LINE: usize = 58;
    // In the code font every character is one cell wide, the ones outside ASCII two at most.
    let cells = |s: &str| s.chars().map(|c| if c.is_ascii() { 1 } else { 2 }).sum::<usize>();
    if cells(body) <= ASK_SHORT && !body.contains('\n') {
        return 0;
    }
    // Wrapped as the page wraps it: at spaces; a word longer than a line is broken where it ends.
    let mut lines = 0;
    for para in body.split('\n') {
        lines += 1;
        let mut col = 0;
        for word in para.split(' ') {
            let w = cells(word);
            let joined = if col == 0 { w } else { col + 1 + w };
            if joined <= ASK_LINE {
                col = joined;
            } else if w <= ASK_LINE {
                lines += 1;
                col = w;
            } else {
                lines += usize::from(col > 0) + (w - 1) / ASK_LINE;
                col = (w - 1) % ASK_LINE + 1;
            }
        }
    }
    lines.min(4)
}

/// The island's height below the notch for a card of this kind: one notice, a row per agent, or a
/// permission prompt with its whole command.
#[cfg(any(target_os = "macos", test))]
fn island_height(kind: &str, body: &str) -> f64 {
    if kind.starts_with("approve:") {
        return match ask_lines(body) {
            0 => ISLAND_LOW,
            lines => ISLAND_LOW + 14.0 + 16.0 * lines as f64,
        };
    }
    match kind.strip_prefix("glance:").and_then(|n| n.parse::<f64>().ok()) {
        Some(n) if n > 1.0 => 16.0 + 34.0 * n,
        _ => ISLAND_LOW,
    }
}

/// The island's height below the notch for one notice.
#[cfg(any(target_os = "macos", test))]
const ISLAND_LOW: f64 = 60.0;

/// What a notice carries beside its text.
/// `what`: what it is about, for its label and badge: an alert's kind (done, needs_you, long, limit,
/// stuck, conflict, digest), "disk", "device", "recap", or from `devicetally notify`: "ok",
/// "failed", "note". "" = said by its title, as before 2.5.
/// `more`: how many other notices wait behind it ("+2" beside its label).
/// `session`: a permission prompt's agent session, for its "Go" (an agent notice has it in its kind).
#[derive(Clone, Default)]
pub(crate) struct Extra {
    pub what: String,
    pub more: usize,
    pub session: String,
}

/// Notices that came while a permission prompt had the card. They used to be dropped; now the
/// prompt shows how many wait ("+2"), and the newest is shown when it is answered.
struct Held {
    title: String,
    body: String,
    kind: String,
    extra: Extra,
    secs: u64,
    at: i64,
}
static HELD: Mutex<Vec<Held>> = Mutex::new(Vec::new());

/// How many notices wait behind the permission prompt.
pub(crate) fn held() -> usize {
    HELD.lock().unwrap().len()
}

/// The permission prompt is answered: the newest notice that waited behind it, with how many more
/// there were (those are in the list on the notch and in DeviceTally). False when none waited.
pub(crate) fn show_held(app: &AppHandle) -> bool {
    let mut all = std::mem::take(&mut *HELD.lock().unwrap());
    // One that has waited long is no longer news.
    all.retain(|h| now_ms() - h.at < 10 * 60_000);
    let Some(h) = all.pop() else { return false };
    show_card_in(app, &h.title, &h.body, &h.kind, Extra { more: all.len(), ..h.extra }, h.secs, false);
    true
}

/// A card of a kind ("" plain, "update" with Update now / Later, "agent:<session>" with a jump
/// button, "glance:<rows>" the notch's hover (its body is the agents as JSON), "approve:<id>"),
/// shown for `secs` seconds.
fn show_card_as(app: &AppHandle, title: &str, body: &str, kind: &str, secs: u64) {
    show_card_in(app, title, body, kind, Extra::default(), secs, false)
}

/// The same, saying what the notice is about (see `Extra`).
pub(crate) fn show_card_with(app: &AppHandle, title: &str, body: &str, kind: &str, extra: Extra, secs: u64) {
    show_card_in(app, title, body, kind, extra, secs, false)
}

/// `again`: the second try after the kept window, made for another place, was asked to close.
fn show_card_in(app: &AppHandle, title: &str, body: &str, kind: &str, extra: Extra, secs: u64, again: bool) {
    // A permission prompt waiting for Allow or Deny keeps the card. A notice about something that
    // happened waits behind it (the newest per agent or screen; eight at most); the prompt is
    // shown again with their number.
    if !kind.starts_with("approve:") && approve::waiting(app) {
        if !extra.what.is_empty() {
            {
                let mut held = HELD.lock().unwrap();
                held.retain(|h| h.kind != kind || kind.is_empty());
                held.push(Held { title: title.into(), body: body.into(), kind: kind.into(), extra, secs, at: now_ms() });
                let over = held.len().saturating_sub(8);
                held.drain(..over);
            }
            approve::show(app);
        }
        return;
    }
    let pct = |s: &str| s.bytes().map(|c| if c.is_ascii_alphanumeric() { (c as char).to_string() } else { format!("%{c:02X}") }).collect::<String>();
    let (title, body) = (title.to_string(), body.to_string());
    let kind = kind.to_string();
    *CARD_KIND.lock().unwrap() = kind.clone();
    #[cfg(target_os = "macos")]
    let below = island_height(&kind, &body);
    #[cfg(not(target_os = "macos"))]
    let below = 60.0;
    let payload = serde_json::json!({ "title": &title, "body": &body, "kind": &kind, "id": now_ms(), "h": below, "what": &extra.what, "more": extra.more, "session": &extra.session });
    let app2 = app.clone();
    let notch = app.state::<AppState>().config.lock().unwrap().notice_place != "side";
    let _ = app.run_on_main_thread(move || {
        // (Asked here, on the main thread: the answer is the screen's, as it is now.)
        #[cfg(target_os = "macos")]
        let notch = notch && { let _ = notch_span(); !HARDWARE_ISLAND.load(std::sync::atomic::Ordering::Relaxed) };
        // The card: 356 x 76 at the top right. Under the notch: 440 wide and 64 tall, hanging from
        // the top edge of the screen (macOS: through the menu bar's height, so it joins the notch,
        // and `HANG` more above the screen, which hides the glass's rounded top corners).
        // On a Mac with a notch it is an island instead: the notch itself grows (black, drawn by
        // the page in a see-through window that starts at the top edge of the screen).
        #[cfg(target_os = "macos")]
        let span = if notch { notch_span() } else { None };
        #[cfg(not(target_os = "macos"))]
        let span: Option<(f64, f64, f64)> = None;
        #[cfg(target_os = "macos")]
        let (top, above) = if span.is_some() { (0.0, 0.0) } else if notch { (notch_inset(), HANG) } else { (0.0, 0.0) };
        #[cfg(not(target_os = "macos"))]
        let (top, above) = (0.0, 0.0);
        #[cfg(target_os = "macos")]
        let (width, height) = match span {
            Some((_, _, inset)) => (ISLAND.0 + 2.0 * ISLAND.2, inset + below + ISLAND.3),
            None if notch => (440.0, 64.0 + top + above),
            None => (364.0, 84.0), // the card and 8 around it, for its close button on the corner
        };
        #[cfg(not(target_os = "macos"))]
        let (width, height) = if notch { (440.0, 64.0 + top + above) } else { (356.0, 76.0) };
        let place = match span {
            // (`below`, not `island_height`: this line is compiled on Windows and Linux too.)
            Some((x0, x1, inset)) => format!("island&n={}&nw={}&h={}", inset as u32, (x1 - x0).round() as u32, below as u32),
            None if notch => format!("notch&n={}", (top + above) as u32),
            None => String::new(),
        };
        let island = span.is_some();
        let was_showing = app2.get_webview_window("card").is_some_and(|w| w.is_visible().unwrap_or(false));
        // The window is kept between notices (see `put_away`). It is made for one place (the
        // island, the capsule or the side card): another screen arrangement since then, and it is
        // closed and this notice comes a moment later in a new one.
        let made_for = |w: &tauri::WebviewWindow| w.url().ok().and_then(|u| u.query().map(|q| q.split('&').find_map(|kv| kv.strip_prefix("p=")).unwrap_or("").to_string())).unwrap_or_default();
        let page = format!("view=card&t={}&b={}&k={}&w={}&m={}&s={}&p={}", pct(&title), pct(&body), pct(&kind), pct(&extra.what), extra.more, pct(&extra.session), place);
        if let Some(old) = app2.get_webview_window("card").filter(|w| made_for(w) != place.split('&').next().unwrap_or("")) {
            if !again {
                close_floating(&old);
                let (a, t, b, k, x) = (app2.clone(), title.clone(), body.clone(), kind.clone(), extra.clone());
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(300)).await;
                    show_card_in(&a, &t, &b, &k, x, secs, true);
                });
                return;
            }
            // It could not be closed (macOS keeps a window something still watches, see `unfloat`),
            // or is slow to go: the notice shows in it all the same, its page loaded for the new place.
            if let Ok(mut url) = old.url() {
                url.set_query(Some(&page));
                let _ = old.navigate(url);
            }
        }
        let w = match app2.get_webview_window("card") {
            Some(w) => {
                // Kept from the notice before: this one may be taller or shorter (the agents' rows).
                let _ = w.set_size(tauri::LogicalSize::new(width, height));
                w
            }
            None => {
                let b = WebviewWindowBuilder::new(&app2, "card", WebviewUrl::App(format!("index.html?{page}").into()))
                    .title("DeviceTally")
                    .inner_size(width, height);
                // macOS: the system's own dark glass (as its volume and brightness overlays), always
                // lit: this window is never the active one.
                #[cfg(target_os = "macos")]
                let b = if notch && !island && !has_glass() {
                    use tauri::utils::config::WindowEffectsConfig;
                    use tauri::window::{Effect, EffectState};
                    b.effects(WindowEffectsConfig { effects: vec![Effect::HudWindow], state: Some(EffectState::Active), radius: Some(HANG), color: None, ..Default::default() })
                } else {
                    b
                };
                let Ok(w) = b
                    .decorations(false)
                    .transparent(true)
                    .resizable(false)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .focused(false)
                    // Its buttons take the first click, though DeviceTally isn't the app in front.
                    .accept_first_mouse(true)
                    .visible(false)
                    .shadow(!island)
                    .build()
                else {
                    return;
                };
                #[cfg(target_os = "macos")]
                float_everywhere(&w, false);
                #[cfg(target_os = "macos")]
                if notch && !island {
                    add_glass(&w);
                }
                w
            }
        };
        // Top right, just under the menu bar, like a Mac notification. On the screen with the menu
        // bar, not the window's own: a new window starts on the screen you work on (macOS: the one
        // with the window in front), so an island measured there landed beside the notch.
        // macOS, notch and island: placed natively below (spring_out); tao's set_position is
        // asynchronous there and would land after it, so it is not used for them.
        if !(cfg!(target_os = "macos") && notch) {
            if let Ok(Some(m)) = w.primary_monitor() {
                let sf = m.scale_factor();
                let (size, origin) = (m.size().to_logical::<f64>(sf), m.position().to_logical::<f64>(sf));
                let at = if notch { ((size.width - width) / 2.0, 10.0) } else if cfg!(target_os = "macos") { (size.width - width - 8.0, 30.0) } else { (size.width - width - 12.0, 36.0) };
                let _ = w.set_position(tauri::LogicalPosition::new(origin.x + at.0, origin.y + at.1));
            }
        }
        let _ = w.emit("dt:card", payload.clone());
        // A kept window that is no longer a panel (it was being closed for another screen
        // arrangement and was reused before it went) shows on no full-screen Space: a panel again.
        #[cfg(target_os = "macos")]
        if !is_panel(&w) {
            float_everywhere(&w, false);
        }
        // The island in its place before it shows, so it never flashes on another screen.
        #[cfg(target_os = "macos")]
        if island {
            spring_out(&w, false, 0.0);
        }
        let _ = w.show();
        #[cfg(target_os = "macos")]
        #[cfg(target_os = "macos")]
        if let Some((x0, x1, inset)) = span {
            // The page draws the opening; the window only has to sit at the top edge, centred on the notch.
            spring_out(&w, false, 0.0);
            let mtm = unsafe { objc2_foundation::MainThreadMarker::new_unchecked() };
            let top = objc2_app_kit::NSScreen::screens(mtm).firstObject().map(|s| s.frame()).map(|f| f.origin.y + f.size.height).unwrap_or(0.0);
            let h = below;
            *CARD_RECT.lock().unwrap() = Some([(x0 + x1) / 2.0 - ISLAND.0 / 2.0, top - inset - h, ISLAND.0, inset + h]);
        } else {
            // The card: its whole window (the close button sits on its corner).
            // (Read a moment later: the window is moved into place after this returns.)
            *CARD_RECT.lock().unwrap() = None;
            let w5 = w.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(450)).await;
                let w6 = w5.clone();
                let _ = w5.run_on_main_thread(move || {
                    if !w6.is_visible().unwrap_or(false) {
                        return;
                    }
                    let rect = w6.ns_window().ok().map(|p| unsafe { &*(p as *const objc2_app_kit::NSWindow) }.frame()).map(|f| [f.origin.x, f.origin.y, f.size.width, f.size.height]);
                    if std::env::var("DEVICETALLY_NOTCH_DEBUG").is_ok() {
                        eprintln!("card debug: pointer area {rect:?}");
                    }
                    *CARD_RECT.lock().unwrap() = rect;
                });
            });
        }
        #[cfg(target_os = "macos")]
        if notch && !island {
            spring_out(&w, !was_showing, HANG);
            if std::env::var("DEVICETALLY_NOTCH_DEBUG").is_ok() {
                let w9 = w.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(700)).await;
                    let w8 = w9.clone();
                    let _ = w9.run_on_main_thread(move || {
                        if let Ok(ptr) = w8.ns_window() {
                            let win = unsafe { &*(ptr as *const objc2_app_kit::NSWindow) };
                            let (f, mtm) = (win.frame(), unsafe { objc2_foundation::MainThreadMarker::new_unchecked() });
                            let sc = objc2_app_kit::NSScreen::screens(mtm).firstObject().map(|s| s.frame()).unwrap();
                            eprintln!("notch debug: window top is {} pt above the screen top (want {HANG}), {}x{}, centre off by {}, inset {}", f.origin.y + f.size.height - (sc.origin.y + sc.size.height), f.size.width, f.size.height, (f.origin.x + f.size.width / 2.0) - (sc.origin.x + sc.size.width / 2.0), notch_inset());
                        }
                    });
                });
            }
        }
        let _ = (was_showing, island);
        let id = payload["id"].as_i64().unwrap_or(0);
        let (app3, glance) = (app2.clone(), kind.starts_with("glance"));
        tauri::async_runtime::spawn(async move {
            // Gone after `secs`, but never from under the pointer; the notch's hover goes as soon
            // as the pointer has left it. Stops when a newer card replaced it or it was closed.
            // The page is told when the pointer comes and goes (its window is never the active
            // one, so it gets no hover of its own on macOS): the card shows its buttons then.
            let (mut ms, mut was) = (0u64, false);
            loop {
                // The notch's hover is watched closely, so it goes the moment the pointer leaves.
                let step = if glance { 25 } else { 80 };
                tokio::time::sleep(Duration::from_millis(step)).await;
                ms += step;
                if app3.state::<AppState>().card_id.load(std::sync::atomic::Ordering::Relaxed) != id {
                    return;
                }
                let on = pointer_on_card();
                // Said again while it is on the card, so a page that was still loading hears it too.
                if on || on != was {
                    if let Err(e) = app3.emit("dt:card-hover", on) {
                        eprintln!("card debug: emit failed: {e}");
                    }
                }
                if on != was {
                    was = on;
                    if std::env::var("DEVICETALLY_NOTCH_DEBUG").is_ok() {
                        eprintln!("card debug: pointer on the card: {on}");
                    }
                }
                // (The first moment: the island is still opening under the pointer.)
                if (glance && ms >= 240 && !on) || (ms >= secs * 1000 && !on) {
                    return close_card(&app3);
                }
            }
        });
        app2.state::<AppState>().card_id.store(id, std::sync::atomic::Ordering::Relaxed);
        #[cfg(target_os = "macos")]
        make_sure_shown(&app2, &w, id, (title.clone(), body.clone(), kind.clone(), extra.clone(), secs), again);
    });
}

/// Closes the notification card. The island first goes back into the notch (the page draws that).
pub(crate) fn close_card(app: &AppHandle) {
    let Some(w) = app.get_webview_window("card") else { return };
    let gone = &app.state::<AppState>().card_id;
    gone.store(0, std::sync::atomic::Ordering::Relaxed);
    if !w.url().is_ok_and(|u| u.query().is_some_and(|q| q.contains("p=island"))) {
        return put_away(&w);
    }
    let _ = w.emit("dt:card-out", ());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // The page's closing (panels.css, the island) takes 360 ms: content out, then the shape.
        tokio::time::sleep(Duration::from_millis(360)).await;
        // Unless a new notice opened it again meanwhile.
        if app.state::<AppState>().card_id.load(std::sync::atomic::Ordering::Relaxed) == 0 {
            if let Some(w) = app.get_webview_window("card") {
                put_away(&w);
            }
        }
    });
}

/// Takes the card off the screen and keeps its window for the next notice. A window made and
/// destroyed per notice was never given back by macOS: each notice and each rest of the pointer
/// on the notch left one more hidden window behind (about 1.3 MB each, found on 2.4.0 with 12 of
/// them after a morning). One window, shown again, also opens at once.
fn put_away(w: &tauri::WebviewWindow) {
    let w2 = w.clone();
    let _ = w.run_on_main_thread(move || {
        let _ = w2.hide();
    });
}

/// Support check (DEVICETALLY_NOTCH_DEBUG): a line from the card's page.
#[tauri::command]
fn debug_note(text: String) {
    if std::env::var("DEVICETALLY_NOTCH_DEBUG").is_ok() {
        eprintln!("card debug (page): {text}");
    }
}

/// A card from the page: "update" (Update now / Later, stays a minute) or a plain one.
#[tauri::command]
fn show_notice(app: AppHandle, title: String, body: String, kind: String, what: Option<String>) {
    // "agent": a sample about the most recent session, named after its project, so its Go button
    // has somewhere to go and the name on the notice is where it goes.
    let (title, kind) = if kind == "agent" {
        match activity::read(&agent_dir().join("activity")).into_iter().max_by_key(|s| s.since) {
            Some(s) => (if s.project.is_empty() { title } else { title.replacen("devicetally", &s.project, 1) }, format!("agent:{}", s.id)),
            None => (title, String::new()),
        }
    } else {
        (title, kind)
    };
    show_card_with(&app, &title, &body, &kind, Extra { what: what.unwrap_or_default(), ..Default::default() }, if kind == "update" { 60 } else { 8 });
}

/// The update card's buttons: Update now installs at once; Later skips that version.
#[tauri::command]
fn card_update(app: AppHandle, install: bool) {
    close_card(&app);
    if install {
        let a = app.clone();
        tauri::async_runtime::spawn(async move { update::check(&a, true).await });
    } else {
        update::later(&app);
    }
}

/// A newer version found by the last check (the popover's quiet line), if any.
#[tauri::command]
fn update_available(app: AppHandle) -> Option<String> {
    let v = update::load(&app).available;
    (!v.is_empty() && v != app.package_info().version.to_string()).then_some(v)
}

/// "Update automatically" as Settings shows it: whether updates install by themselves on this
/// computer, and whether that is the admin's doing (the switch then has no say).
#[tauri::command]
async fn get_auto_update(app: AppHandle) -> (bool, bool) {
    let (mode, _) = update::policy(&app).await; // as the updater reads it
    (update::installs_itself(&mode, &update::load(&app)), mode == "auto")
}

#[tauri::command]
fn set_auto_update(app: AppHandle, on: bool) {
    let mut m = update::load(&app);
    (m.auto, m.ask) = (on, !on);
    update::save(&app, &m);
}

/// How this computer should update, and who says so: ("ask" | "auto" as the admin set it, or "own"
/// on a computer without a server; the admin's update-now time in ms). The device's own setting
/// wins over the global one. Read with this computer's device key. See `update::installs_itself`.
async fn update_policy_of(state: &AppState) -> Result<(String, i64), String> {
    let Some((server, key)) = state.agent.lock().unwrap().clone() else { return Ok(("own".into(), 0)) };
    let res = state.http.get(format!("{server}/api/v1/config")).bearer_auth(&key).send().await.and_then(|r| r.error_for_status()).map_err(|e| e.to_string())?;
    policy_of(&res.json().await.map_err(|e| e.to_string())?).ok_or_else(|| "not the server's settings".into())
}

/// None for an answer that isn't the server's settings (an error in JSON, another program's page):
/// that is "the server can't be reached", not "the admin says automatic".
fn policy_of(config: &Value) -> Option<(String, i64)> {
    let me = config["device_id"].as_str().unwrap_or_default();
    let rows = config["settings"].as_array()?;
    let row = |scope: &str, id: &str| rows.iter().find(|r| r["scope"] == scope && r["scope_id"].as_str().unwrap_or_default() == id).map(|r| r["json"].clone());
    let (global, device) = (row("global", ""), row("device", me));
    let mode = [&device, &global].iter().find_map(|r| r.as_ref().and_then(|j| j["app_updates"].as_str().map(String::from))).unwrap_or_else(|| "auto".into());
    let now = device.as_ref().and_then(|j| j["update_now"].as_i64()).unwrap_or(0);
    // Automatic unless the admin chose "ask": joined computers keep themselves up to date.
    Some((if mode == "ask" { mode } else { "auto".into() }, now))
}

/// The card's click and close.
#[tauri::command]
fn card_action(app: AppHandle, open: bool) {
    close_card(&app);
    let kind = CARD_KIND.lock().unwrap().clone();
    if open && kind == "spaces" {
        // Desktop & Dock, where Mission Control's switches are.
        #[cfg(target_os = "macos")]
        let _ = std::process::Command::new("open").arg("x-apple.systempreferences:com.apple.Desktop-Settings.extension").spawn();
    } else if open {
        // The notice's own "Open" button ("open:<tab>": where its details are).
        let _ = show_main(&app, kind.strip_prefix("open:").unwrap_or("agents"));
    }
}

/// The kind of the card showing (what its click opens).
static CARD_KIND: Mutex<String> = Mutex::new(String::new());

/// An alert sound by name, from the user's or the system's sound folders, without blocking: afplay on
/// macOS; on Linux the first player there is (PulseAudio's paplay, PipeWire's pw-play, ALSA's aplay);
/// on Windows .NET's SoundPlayer, with no window.
fn play_sound(name: &str) {
    let Some(f) = sound_file(name) else { return };
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("afplay").arg(f).spawn();
    #[cfg(target_os = "linux")]
    for player in ["paplay", "pw-play", "aplay"] {
        if std::process::Command::new(player).arg(&f).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().is_ok() {
            break;
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let script = format!("(New-Object Media.SoundPlayer '{}').PlaySync()", f.to_string_lossy().replace('\'', "''"));
        let _ = std::process::Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &script]).creation_flags(0x0800_0000).spawn();
    }
}

/// Windows and Linux: Agent status as a badge on the tray icon (those trays show no drawn items):
/// an orange ring while working, a red dot when it needs you, a green dot when done. Set only when
/// the state changes, so it costs nothing in between. Main thread.
#[cfg(not(target_os = "macos"))]
fn tray_badge(app: &AppHandle, agent: menubar::Agent) {
    static LAST: Mutex<Option<menubar::Agent>> = Mutex::new(None);
    let mut last = LAST.lock().unwrap();
    if *last == Some(agent) {
        return;
    }
    let (Some(tray), Some(base)) = (app.tray_by_id(TRAY_ID), app.default_window_icon()) else { return };
    let img = match agent {
        menubar::Agent::Idle => base.clone(),
        a => tauri::image::Image::new_owned(badge(base.rgba(), base.width(), base.height(), a.rgb(), a != menubar::Agent::Working), base.width(), base.height()),
    };
    if tray.set_icon(Some(img)).is_ok() {
        *last = Some(agent);
    }
}

/// An icon (RGBA) with a status badge in its lower right: a dot (filled) or a ring, edged in white so
/// it reads on light and dark taskbars. The shape says the state without the colour.
#[cfg_attr(target_os = "macos", allow(dead_code))]
fn badge(rgba: &[u8], w: u32, h: u32, rgb: [u8; 3], filled: bool) -> Vec<u8> {
    let mut px = rgba.to_vec();
    let size = w.min(h) as f32;
    let r = size * 0.24;
    let (cx, cy) = (w as f32 - r * 1.25, h as f32 - r * 1.25);
    for y in 0..h {
        for x in 0..w {
            let d = ((x as f32 + 0.5 - cx).powi(2) + (y as f32 + 0.5 - cy).powi(2)).sqrt();
            let c = if d <= r && (filled || d >= r * 0.5) {
                [rgb[0], rgb[1], rgb[2]]
            } else if d <= r * 1.25 {
                [255, 255, 255]
            } else {
                continue;
            };
            let i = ((y * w + x) * 4) as usize;
            px[i..i + 4].copy_from_slice(&[c[0], c[1], c[2], 255]);
        }
    }
    px
}

/// Tells the server this computer is up (its config request records "last seen"), so the admin can
/// tell an idle computer from a disconnected one even when Claude Code isn't in use.
async fn heartbeat(app: &AppHandle) {
    let state = app.state::<AppState>();
    let agent = state.agent.lock().unwrap().clone();
    let Some((server, key)) = agent else { return };
    // What the tracker last wrote (hooks, removed transcripts, other settings folders), plus whether
    // tracking is paused, whether this computer is locked, and its disk.
    let dir = agent_dir();
    let mut health: Value = std::fs::read(dir.join("health.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(serde_json::json!({}));
    let paused = std::fs::read(dir.join("state.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).is_some_and(|v| v["paused"] == true);
    let disk = state.sampler.lock().unwrap().sample();
    if let Some(h) = health.as_object_mut() {
        h.insert("paused".into(), paused.into());
        h.insert("locked".into(), lock::is_locked().into());
        h.insert("disk_free".into(), disk.disk_free.into());
        h.insert("disk_total".into(), disk.disk_total.into());
        h.insert("app".into(), env!("CARGO_PKG_VERSION").into());
        h.insert("os".into(), std::env::consts::OS.into());
        // Always sent (null when fine): the server merges reports, so a left-out key would keep an
        // old error forever.
        if let Some(l) = state.limits.lock().unwrap().clone() {
            h.insert("limits".into(), serde_json::to_value(l).unwrap_or_default());
        }
        h.insert("update_error".into(), state.update_error.lock().unwrap().clone().map(Value::String).unwrap_or(Value::Null));
    }
    let res = state.http.post(format!("{server}/api/v1/health")).bearer_auth(&key).json(&health).send().await;
    // Servers before 0.10 have no /health; their config request still records "last seen".
    if res.map(|r| r.status().as_u16() == 404).unwrap_or(false) {
        let _ = state.http.get(format!("{server}/api/v1/config")).bearer_auth(key).send().await;
    }
}

/// Settings → Lock this computer: is it locked?
#[tauri::command]
async fn lock_status() -> Result<Value, String> {
    let locked = lock::is_locked();
    // The system copy only changes when relocking; after an app update it may be older.
    let bundled = std::env::current_exe().ok().map(|e| e.with_file_name(if cfg!(windows) { "devicetally.exe" } else { "devicetally" })).and_then(|p| std::fs::read(p).ok());
    let outdated = locked && bundled.is_some_and(|b| std::fs::read(lock::BIN).ok().is_some_and(|s| s != b));
    Ok(serde_json::json!({ "locked": locked, "outdated": outdated, "supported": true }))
}

/// Locks this computer (admin; macOS, Windows, Linux): the tracker into a system folder and DeviceTally's hooks into
/// Claude Code's system-wide settings. macOS asks for an administrator's password.
#[tauri::command]
async fn lock_computer(app: AppHandle, state: State<'_, AppState>, only_ours: bool, block_skip: bool) -> Result<(), String> {
    let server = state.config.lock().unwrap().server.clone();
    if state.token(&server).is_none() {
        return Err("Sign in as admin first.".into());
    }
    let agent = std::env::current_exe().map_err(|e| e.to_string())?.with_file_name(if cfg!(windows) { "devicetally.exe" } else { "devicetally" });
    let existing = std::fs::read_to_string(lock::MANAGED).unwrap_or_default();
    let merged = lock::with_hooks(&existing, only_ours, block_skip)?;
    let tmp = app.path().app_data_dir().map_err(|e| e.to_string())?.join("managed-settings.json");
    std::fs::create_dir_all(tmp.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, merged).map_err(|e| e.to_string())?;
    // A copy the administrator step can read (an AppImage's own files can't be read by root).
    let staged = tmp.with_file_name(if cfg!(windows) { "devicetally-locked.exe" } else { "devicetally-locked" });
    std::fs::copy(&agent, &staged).map_err(|e| e.to_string())?;
    let script = lock::lock_script(&staged.to_string_lossy(), &tmp.to_string_lossy());
    let r = tokio::task::spawn_blocking(move || lock::as_admin(&script, "DeviceTally wants to lock tracking on this computer, so it can't be turned off without an administrator.")).await.map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&tmp);
    let _ = std::fs::remove_file(&staged);
    r?;
    audit(&["lock"]);
    // The tracker drops its user-level hooks at its next sync (they'd run twice).
    let _ = std::process::Command::new(lock::BIN).arg("sync").spawn();
    heartbeat(&app).await;
    Ok(())
}

/// Unlocks (admin): removes DeviceTally's hooks from the system-wide settings and the
/// system copy of the tracker; the tracker puts its user-level hooks back at the next sync.
#[tauri::command]
async fn unlock_computer(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let server = state.config.lock().unwrap().server.clone();
    if state.token(&server).is_none() {
        return Err("Sign in as admin first.".into());
    }
    let existing = std::fs::read_to_string(lock::MANAGED).unwrap_or_default();
    let cleaned = if existing.trim().is_empty() { "{}".to_string() } else { lock::without_hooks(&existing)? };
    let tmp = app.path().app_data_dir().map_err(|e| e.to_string())?.join("managed-settings.json");
    std::fs::create_dir_all(tmp.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, cleaned).map_err(|e| e.to_string())?;
    let script = lock::unlock_script(&tmp.to_string_lossy());
    let r = tokio::task::spawn_blocking(move || lock::as_admin(&script, "DeviceTally wants to unlock tracking on this computer.")).await.map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&tmp);
    r?;
    audit(&["unlock"]);
    let agent = agent_dir().join("bin").join(if cfg!(windows) { "devicetally.exe" } else { "devicetally" });
    let _ = std::process::Command::new(agent).arg("sync").spawn();
    heartbeat(&app).await;
    Ok(())
}

/// The menu bar's own appearance, read from a menu-bar item (it follows the wallpaper, not only the
/// system's dark mode): 0 unknown, 1 light, 2 dark.
#[cfg(target_os = "macos")]
static BAR_LOOK: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

/// Whether text without its own colour should be white in a coloured menu-bar image: the menu
/// bar's look, else macOS dark mode (checked at most every 10 s).
#[cfg(target_os = "macos")]
fn dark_mode() -> bool {
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    match BAR_LOOK.load(Ordering::Relaxed) {
        1 => return false,
        2 => return true,
        _ => {}
    }
    static DARK: AtomicBool = AtomicBool::new(false);
    static CHECKED: AtomicU64 = AtomicU64::new(0);
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if now.saturating_sub(CHECKED.load(Ordering::Relaxed)) >= 10 {
        CHECKED.store(now, Ordering::Relaxed);
        let out = std::process::Command::new("defaults").args(["read", "-g", "AppleInterfaceStyle"]).output();
        DARK.store(out.is_ok_and(|o| String::from_utf8_lossy(&o.stdout).contains("Dark")), Ordering::Relaxed);
    }
    DARK.load(Ordering::Relaxed)
}

/// Draws the user's menu-bar item (every 2 s). System counters are read only if an item needs them,
/// and the icon is replaced only when it changed.
fn draw_menubar(app: &AppHandle) {
    let state = app.state::<AppState>();
    let cfg = menubar_shown(&state);
    let needs_stats = cfg.items.iter().any(|i| matches!(i.as_str(), "net" | "cpu" | "temp" | "mem" | "disk" | "battery"));
    let sessions = activity::read(&agent_dir().join("activity"));
    let agent = activity::agent(&sessions, now_ms(), *state.activity_seen.lock().unwrap());
    *state.agent_now.lock().unwrap() = agent;
    let fresh = state.last_sample.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_millis(1800));
    let mut values = menubar::Values {
        agent,
        // The image only ever holds a still mark: the moving one is a layer (ring_layer).
        tick: menubar::RING_STILL,
        tokens: state.tokens_today.lock().unwrap().clone(),
        limit: limit_text(&state),
        stats: if needs_stats && fresh {
            state.last_stats.lock().unwrap().clone()
        } else if needs_stats {
            *state.last_sample.lock().unwrap() = Some(std::time::Instant::now());
            let mut sampler = state.sampler.lock().unwrap();
            let mut s = sampler.sample();
            if cfg.items.iter().any(|i| i == "temp") {
                let mut t = state.temp.lock().unwrap();
                s.cpu_temp = match *t {
                    Some((at, c)) if at.elapsed() < Duration::from_secs(15) => c,
                    _ => {
                        let c = sampler.cpu_temp();
                        *t = Some((std::time::Instant::now(), c));
                        c
                    }
                };
            }
            *state.last_stats.lock().unwrap() = s.clone();
            record(&state, &s);
            s
        } else {
            Default::default()
        },
        now: chrono::Local::now().naive_local(),
        battery_anim: 0,
    };
    // Only macOS draws the turning ring (Linux and Windows show text). On battery power it moves
    // only with the 2-second redraw: a ring turning several times a second for a long task cost
    // a lot of battery.
    // The working mark moves as a layer the system animates (no redraws here); Reduce Motion or
    // the setting off gives a still mark.
    let moving = cfg!(target_os = "macos") && cfg.agent_animate && agent.0 == menubar::Agent::Working && cfg.items.iter().any(|i| i == "agent") && !reduce_motion();
    // Charger plugged in or unplugged: a short animation on the battery-in-icon item.
    if values.stats.battery.is_some() {
        let mut b = state.battery_change.lock().unwrap();
        if b.0.is_some_and(|was| was != values.stats.charging) {
            b.1 = Some(std::time::Instant::now());
        }
        b.0 = Some(values.stats.charging);
        let step = b.1.map(|t| (t.elapsed().as_millis() as u64 / menubar::RING_MS) as u8 + 1).filter(|s| *s <= menubar::BATTERY_STEPS);
        values.battery_anim = step.unwrap_or(0);
        if step.is_none() {
            b.1 = None;
        }
    }
    let battery_moving = values.battery_anim > 0 && cfg.items.iter().any(|i| i == "battery");
    state.battery_moving.store(battery_moving, std::sync::atomic::Ordering::Relaxed);
    let mut units = menubar::units(&cfg, &values);
    if moving {
        menubar::hide_agent(&mut units);
    }
    // Claude Code status dot, first in the item: orange working, red needs you, green done.
    // The older "status dot" setting, until it's replaced by the Agent status item.
    let dot = if cfg.status_dot && !cfg.items.iter().any(|i| i == "agent") { activity::dot(&sessions, now_ms(), *state.activity_seen.lock().unwrap()) } else { None };
    // Banners and sounds: once per session change.
    let fired = {
        let mut seen = state.seen_sessions.lock().unwrap();
        let first = seen.is_none();
        if !first {
            let new = activity::changes(seen.as_ref().unwrap(), &sessions, now_ms());
            for c in new.iter().filter(|c| c.state == "gone") {
                seen.as_mut().unwrap().insert(c.id.clone(), ("gone".into(), c.at));
            }
            if !new.is_empty() {
                let mut t = state.timeline.lock().unwrap();
                let cut = now_ms() - 8 * 86_400_000;
                t.retain(|c| c.at > cut);
                t.extend(new);
                let _ = std::fs::write(agent_dir().join("app-agent-timeline.json"), serde_json::to_vec(&*t).unwrap_or_default());
            }
        }
        {
            let mut log = state.agent_log.lock().unwrap();
            let before = log.len();
            let a = activity::alerts(seen.get_or_insert_with(Default::default), first, &sessions, now_ms(), cfg.alerts.min_seconds as i64 * 1000, &mut log);
            if log.len() != before {
                state.receipt_due.store(true, std::sync::atomic::Ordering::Relaxed);
                // About 8 days (Your week), at most 3000 tasks.
                let cut = now_ms() - 8 * 86_400_000;
                log.retain(|f| f.at > cut);
                log.truncate(3000);
                let _ = std::fs::write(agent_dir().join("app-agent-history.json"), serde_json::to_vec(&*log).unwrap_or_default());
            }
            a
        }
    };
    for a in fired {
        // "Done" comes with what backs it: the tracker reads the task's tests from the transcript
        // first (a fraction of a second; on any failure the alert goes out as it is).
        if !a.waiting && !a.id.is_empty() && a.tool.is_empty() {
            let (app, mut e, id) = (app.clone(), event_of(&a), a.id.clone());
            tauri::async_runtime::spawn(async move {
                if let Ok(out) = run_tracker(vec!["agents".into(), "--detail".into(), "--json".into()]).await {
                    let proof = out.as_array().into_iter().flatten().find(|s| s["id"] == id.as_str()).and_then(activity::Receipt::of).map(|r| r.proof()).unwrap_or_default();
                    if !proof.is_empty() {
                        e.body = format!("{} · {proof}", e.body);
                    }
                }
                deliver(&app, &e);
            });
        } else {
            deliver(app, &event_of(&a));
        }
    }
    if let Some(d) = dot {
        units.insert(0, menubar::status_unit(d.rgb()));
    }
    // Separate items (macOS): one menu-bar item per module, each opening its own panel.
    let separate = cfg!(target_os = "macos") && !cfg.combined && !cfg.items.is_empty();
    // Images are drawn here; the menu bar itself is changed only on the main thread (below).
    #[cfg(target_os = "macos")]
    let drawn: Vec<(String, Option<Drawn>)> = {
        // The animation's frames are drawn once per look (the key); after that only its place is sent.
        let ring = |base_at: Option<(f32, f32)>, colored: bool| -> Option<Ring> {
            let base_at = base_at.filter(|_| moving)?;
            let own = cfg.ring_color.then(|| agent.0.rgb());
            let fg = if dark_mode() { [255, 255, 255] } else { [0, 0, 0] };
            let style = cfg.styles.get("agent");
            let key = format!("{}|{:?}|{:?}|{}|{}|{:?}|{}|{}", cfg.agent_motion, own, fg, cfg.scale(), colored, style, cfg.value_color, cfg.label_color);
            let mut have = state.ring_key.lock().unwrap();
            if let Some((k, at, size)) = have.as_ref().filter(|h| h.0 == key) {
                return Some(Ring { key: k.clone(), frames: None, at: (base_at.0 - at.0, base_at.1 - at.1), size: *size });
            }
            let frames = menubar::agent_frames(&cfg, &values, fg);
            let (_, w, h, at) = frames.first()?.clone();
            *have = Some((key.clone(), at, (w, h)));
            Some(Ring { key, frames: Some(frames.into_iter().map(|(rgba, w, h, _)| (rgba, w, h)).collect()), at: (base_at.0 - at.0, base_at.1 - at.1), size: (w, h) })
        };
        if separate {
            cfg.items
                .iter()
                .map(|item| {
                    let one = menubar::MenuBar { items: vec![item.clone()], solo: true, ..cfg.clone() };
                    let mut u = menubar::units(&one, &values);
                    if moving {
                        menubar::hide_agent(&mut u);
                    }
                    let colored = one.colored() || u.iter().any(|x| x.color.is_some());
                    let fg = if colored && dark_mode() { [255, 255, 255] } else { [0, 0, 0] };
                    let img = menubar::render(&one, &u, fg);
                    let at = (item == "agent").then(menubar::agent_at).flatten();
                    (item.clone(), img.map(|(rgba, w, h)| Drawn { rgba, w, h, colored, tip: format!("DeviceTally: {}", menubar::text(&u)), ring: ring(at, colored) }))
                })
                .collect()
        } else {
            let colored = cfg.colored() || dot.is_some() || units.iter().any(|u| u.color.is_some());
            let fg = if colored && dark_mode() { [255, 255, 255] } else { [0, 0, 0] };
            let tip = if units.is_empty() { "DeviceTally".to_string() } else { format!("DeviceTally: {}", menubar::text(&units)) };
            let (img, hidden) = menubar::render_fit(&cfg, &units, fg);
            // None when the agent item was cut for width (render clears it first).
            let _ = hidden;
            let at = menubar::agent_at();
            vec![(String::new(), img.map(|(rgba, w, h)| Drawn { rgba, w, h, colored, tip, ring: ring(at, colored) }))]
        }
    };
    if !moving {
        *state.ring_key.lock().unwrap() = None;
    }
    #[cfg(not(target_os = "macos"))]
    let drawn: Vec<(String, Option<Drawn>)> = vec![];
    let want: Vec<String> = if separate { cfg.items.clone() } else { vec![] };
    let tip = if units.is_empty() { "DeviceTally".to_string() } else { format!("DeviceTally: {}", menubar::text(&units)) };
    // Adding or removing menu-bar items from another thread made that thread wait for the main
    // thread while holding locks the main thread needed: the app froze. Everything that touches the
    // menu bar now runs on the main thread, one update at a time.
    let app2 = app.clone();
    #[cfg(not(target_os = "macos"))]
    let shown = if cfg.items.iter().any(|i| i == "agent") { agent.0 } else { menubar::Agent::Idle };
    let _ = app.run_on_main_thread(move || {
        apply_menubar(&app2, &want, drawn, tip);
        #[cfg(not(target_os = "macos"))]
        tray_badge(&app2, shown);
    });
}

/// The 5-hour plan limit for the menu bar ("62%"), while its window is current.
fn limit_text(state: &AppState) -> Option<String> {
    let l = state.limits.lock().unwrap().clone()?;
    let w = l.five_hour?;
    (w.resets_at > now_ms()).then(|| format!("{:.0}%", w.used))
}

/// The menu bar as configured, without the items of modules that are off.
fn menubar_shown(state: &AppState) -> menubar::MenuBar {
    let c = state.config.lock().unwrap();
    let mut m = c.menubar.clone();
    m.items.retain(|i| c.modules.shows(i));
    m
}

#[tauri::command]
fn get_modules(state: State<'_, AppState>) -> Modules {
    state.config.lock().unwrap().modules
}

/// Turns modules on or off; the menu bar follows at once, the 5-minute jobs at their next round.
#[tauri::command]
async fn set_modules(app: AppHandle, state: State<'_, AppState>, modules: Modules) -> Result<(), String> {
    let mut c = state.config.lock().unwrap().clone();
    c.modules = modules;
    save_config(&app, &c)?;
    *state.config.lock().unwrap() = c;
    if !modules.usage {
        *state.tokens_today.lock().unwrap() = None;
    }
    audit(&["modules"]);
    draw_menubar(&app);
    Ok(())
}

/// Time between frames while the charger animation plays (a few seconds after plugging in).
const FRAME_MS: u64 = 250;

/// Whether macOS is set to reduce motion (checked at most every 10 s).
fn reduce_motion() -> bool {
    #[cfg(target_os = "macos")]
    {
        use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
        static ON: AtomicBool = AtomicBool::new(false);
        static CHECKED: AtomicU64 = AtomicU64::new(0);
        let now = (now_ms() / 1000) as u64;
        if now.saturating_sub(CHECKED.load(Ordering::Relaxed)) >= 10 {
            CHECKED.store(now, Ordering::Relaxed);
            let ws: Option<objc2::rc::Retained<objc2::runtime::AnyObject>> = unsafe { objc2::msg_send![objc2::class!(NSWorkspace), sharedWorkspace] };
            ON.store(ws.is_some_and(|w| unsafe { objc2::msg_send![&*w, accessibilityDisplayShouldReduceMotion] }), Ordering::Relaxed);
        }
        return ON.load(Ordering::Relaxed);
    }
    #[cfg(not(target_os = "macos"))]
    false
}

/// One menu-bar image, drawn and ready to show.
struct Drawn {
    rgba: Vec<u8>,
    w: u32,
    h: u32,
    colored: bool,
    tip: String,
    /// The working animation over this image, if it has the agent mark and it should move.
    ring: Option<Ring>,
}

/// The working animation as a layer over a menu-bar item: its frames (None: as already shown,
/// see `key`) and where it goes, in px from the image's top left.
struct Ring {
    key: String,
    frames: Option<Vec<(Vec<u8>, u32, u32)>>,
    at: (f32, f32),
    size: (u32, u32),
}

/// Shows drawn images in the menu bar. Main thread only.
/// What each menu-bar item was last told: its tooltip, and whether it shows ("" is the one item
/// of the combined look). An item is told only what changed: telling it the same again made
/// AppKit redraw the item's copies for the other menu bars each time (a full-screen Space has its
/// own), about 10 ms for every item every 2 s, the largest part of what DeviceTally cost with the
/// display on (profiled on 2.5: 123 of 291 ms of main-thread work in 15 s).
static ITEM_TOLD: Mutex<std::collections::BTreeMap<String, (Option<String>, Option<bool>)>> = Mutex::new(std::collections::BTreeMap::new());

fn tell_shown(item: &str, t: &tauri::tray::TrayIcon, shown: bool) {
    let mut told = ITEM_TOLD.lock().unwrap();
    let e = told.entry(item.to_string()).or_default();
    if e.1 != Some(shown) {
        let _ = t.set_visible(shown);
        e.1 = Some(shown);
    }
}

fn tell_tip(item: &str, t: &tauri::tray::TrayIcon, tip: &str) {
    let mut told = ITEM_TOLD.lock().unwrap();
    let e = told.entry(item.to_string()).or_default();
    if e.0.as_deref() != Some(tip) {
        let _ = t.set_tooltip(Some(tip));
        e.0 = Some(tip.to_string());
    }
}

fn apply_menubar(app: &AppHandle, want: &[String], drawn: Vec<(String, Option<Drawn>)>, tip: String) {
    let state = app.state::<AppState>();
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    let separate = !want.is_empty();
    sync_trays(app, want);
    tell_shown("", &tray, !separate);
    if !cfg!(target_os = "macos") {
        // Linux trays show a title next to the icon (no tooltips, no clicks); Windows a tooltip.
        static LAST: Mutex<String> = Mutex::new(String::new());
        let mut last = LAST.lock().unwrap();
        if *last != tip {
            if cfg!(target_os = "linux") {
                let _ = tray.set_title(Some(if tip == "DeviceTally" { "" } else { tip.as_str() }));
            }
            let _ = tray.set_tooltip(Some(&tip));
            *last = tip;
        }
        return;
    }
    let mut icons = state.item_icons.lock().unwrap();
    for (item, d) in drawn {
        let t = if separate { app.tray_by_id(&format!("mb-{item}")) } else { Some(tray.clone()) };
        let Some(t) = t else { continue };
        match d {
            Some(d) => {
                if separate {
                    tell_shown(&item, &t, true);
                }
                tell_tip(&item, &t, &d.tip);
                let prev = icons.get(&item);
                if prev.map(|p| &p.0) != Some(&d.rgba) {
                    // The image and whether macOS tints it (a template), together: a plain set_icon
                    // makes it not a template, so an item without colours of its own turned black
                    // on its first redraw and could not be seen on a dark menu bar.
                    let _ = t.set_icon_with_as_template(Some(tauri::image::Image::new_owned(d.rgba.clone(), d.w, d.h)), !d.colored);
                    if prev.map(|p| p.1) != Some(!d.colored) {
                        let _ = t.set_title(None::<&str>);
                    }
                    fit_height(&t, d.w, d.h, separate);
                    icons.insert(item, (d.rgba, !d.colored));
                }
                // The working animation over it (or none). If it couldn't be shown as sent (the
                // item is new, so it has no frames yet), the next redraw sends the frames again.
                if !ring_layer(&t, d.ring, (d.w, d.h)) {
                    *state.ring_key.lock().unwrap() = None;
                }
            }
            // Nothing to show (e.g. no temperature sensor, no battery): hide that item.
            None if separate => tell_shown(&item, &t, false),
            None => {
                if icons.remove(&item).is_some() {
                    if let Ok(img) = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png")) {
                        let _ = t.set_icon_with_as_template(Some(img), true);
                    }
                }
            }
        }
    }
}

/// Puts the working animation over a menu-bar item as a layer (or removes it): its frames play
/// as a discrete keyframe animation in the system's render server, so nothing is redrawn here
/// while it moves. False when the layer needed frames that weren't sent. Main thread.
fn ring_layer(t: &tauri::tray::TrayIcon, ring: Option<Ring>, img: (u32, u32)) -> bool {
    #[cfg(target_os = "macos")]
    return t
        .with_inner_tray_icon(move |inner| {
            use objc2::rc::Retained;
            use objc2::runtime::AnyObject;
            use objc2::{class, msg_send};
            use objc2_foundation::{ns_string, NSArray, NSMutableArray, NSPoint, NSRect, NSSize, NSString};
            let Some(item) = inner.ns_status_item() else { return true };
            // SAFETY: called on the main thread (apply_menubar); plain Core Animation calls on the
            // status item's own button.
            unsafe {
                let mtm = objc2_foundation::MainThreadMarker::new_unchecked();
                let Some(button) = item.button(mtm) else { return true };
                {
                    // The menu bar's look, so the layer's colour follows a light/dark change mid-task.
                    use objc2_app_kit::NSAppearanceCustomization;
                    let dark = button.effectiveAppearance().name().to_string().contains("Dark");
                    BAR_LOOK.store(if dark { 2 } else { 1 }, std::sync::atomic::Ordering::Relaxed);
                }
                let root: Option<Retained<AnyObject>> = msg_send![&*button, layer];
                let old: Option<Retained<AnyObject>> = root.as_ref().and_then(|root| {
                    let subs: Option<Retained<NSArray<AnyObject>>> = msg_send![&**root, sublayers];
                    subs?.iter().find(|l| {
                        let name: Option<Retained<NSString>> = msg_send![&**l, name];
                        name.is_some_and(|n| n.to_string().starts_with("dt-ring"))
                    })
                });
                let Some(ring) = ring else {
                    if let Some(l) = old {
                        let _: () = msg_send![&*l, removeFromSuperlayer];
                    }
                    return true;
                };
                let _: () = msg_send![&*button, setWantsLayer: true];
                let root: Option<Retained<AnyObject>> = msg_send![&*button, layer];
                let Some(root) = root else { return true };
                // The image sits centred in the button; the layer goes where the mark's room is.
                let b: NSRect = msg_send![&*button, bounds];
                let (iw, ih) = (img.0 as f64 / 2.0, img.1 as f64 / 2.0);
                let (w, h) = (ring.size.0 as f64 / 2.0, ring.size.1 as f64 / 2.0);
                let half = |v: f64| (v * 2.0).round() / 2.0; // whole pixels at 2x
                let x = half((b.size.width - iw) / 2.0 + ring.at.0 as f64 / 2.0);
                let top = (b.size.height - ih) / 2.0 + ring.at.1 as f64 / 2.0;
                let flipped: bool = msg_send![&*root, isGeometryFlipped];
                let frame = NSRect::new(NSPoint::new(x, half(if flipped { top } else { b.size.height - top - h })), NSSize::new(w, h));
                let name = NSString::from_str(&format!("dt-ring:{}", ring.key));
                let _: () = msg_send![class!(CATransaction), begin];
                let _: () = msg_send![class!(CATransaction), setDisableActions: true];
                let same = old.as_ref().is_some_and(|l| {
                    let n: Option<Retained<NSString>> = msg_send![&**l, name];
                    n.is_some_and(|n| *n == *name)
                });
                let ok = if same {
                    let _: () = msg_send![&**old.as_ref().unwrap(), setFrame: frame];
                    true
                } else {
                    if let Some(l) = old {
                        let _: () = msg_send![&*l, removeFromSuperlayer];
                    }
                    match ring.frames {
                        None => false,
                        Some(frames) => {
                            let images = NSMutableArray::<AnyObject>::new();
                            for (rgba, w, h) in &frames {
                                if let Some(rep) = bitmap(rgba, *w, *h) {
                                    let cg: *mut CGImage = msg_send![&*rep, CGImage];
                                    if !cg.is_null() {
                                        images.addObject(&*(cg as *const AnyObject));
                                    }
                                }
                            }
                            let l: Retained<AnyObject> = msg_send![class!(CALayer), layer];
                            let _: () = msg_send![&*l, setName: &*name];
                            let _: () = msg_send![&*l, setFrame: frame];
                            let _: () = msg_send![&*l, setContentsScale: 2.0f64];
                            if let Some(first) = images.firstObject() {
                                let _: () = msg_send![&*l, setContents: &*first];
                            }
                            let anim: Retained<AnyObject> = msg_send![class!(CAKeyframeAnimation), animationWithKeyPath: ns_string!("contents")];
                            let _: () = msg_send![&*anim, setValues: &*images];
                            let _: () = msg_send![&*anim, setCalculationMode: ns_string!("discrete")];
                            let _: () = msg_send![&*anim, setDuration: (menubar::RING_STEPS as u64 * menubar::RING_MS) as f64 / 1000.0];
                            let _: () = msg_send![&*anim, setRepeatCount: f32::INFINITY];
                            let _: () = msg_send![&*anim, setRemovedOnCompletion: false];
                            let _: () = msg_send![&*l, addAnimation: &*anim, forKey: ns_string!("dt-ring")];
                            let _: () = msg_send![&*root, addSublayer: &*l];
                            true
                        }
                    }
                };
                let _: () = msg_send![class!(CATransaction), commit];
                // Support check: DEVICETALLY_RING_DUMP=<file.png> saves the item as drawn, with the layer.
                if let (true, Ok(path)) = (ok, std::env::var("DEVICETALLY_RING_DUMP")) {
                    let rep: Option<Retained<objc2_app_kit::NSBitmapImageRep>> = msg_send![&*button, bitmapImageRepForCachingDisplayInRect: b];
                    if let Some(rep) = rep {
                        let _: () = msg_send![&*button, cacheDisplayInRect: b, toBitmapImageRep: &*rep];
                        let none: Retained<AnyObject> = msg_send![class!(NSDictionary), dictionary];
                        let png: Option<Retained<objc2_foundation::NSData>> = msg_send![&*rep, representationUsingType: 4usize, properties: &*none];
                        if let Some(png) = png {
                            let _ = std::fs::write(&path, png.to_vec());
                        }
                        let view_flipped: bool = msg_send![&*button, isFlipped];
                        eprintln!("ring dump: bounds {}x{} image {iw}x{ih} layer at {},{} {w}x{h} flipped layer {flipped} view {view_flipped}", b.size.width, b.size.height, frame.origin.x, frame.origin.y);
                    }
                }
                ok
            }
        })
        .unwrap_or(true);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (t, ring, img);
        true
    }
}

/// A CGImage as Objective-C sees it (only ever handled by pointer).
#[cfg(target_os = "macos")]
#[repr(C)]
struct CGImage {
    _private: [u8; 0],
}
#[cfg(target_os = "macos")]
unsafe impl objc2::encode::RefEncode for CGImage {
    const ENCODING_REF: objc2::encode::Encoding = objc2::encode::Encoding::Pointer(&objc2::encode::Encoding::Struct("CGImage", &[]));
}

/// An RGBA image (straight alpha) as a bitmap AppKit can hand out as a CGImage.
#[cfg(target_os = "macos")]
fn bitmap(rgba: &[u8], w: u32, h: u32) -> Option<objc2::rc::Retained<objc2_app_kit::NSBitmapImageRep>> {
    use objc2_app_kit::{NSBitmapImageRep, NSDeviceRGBColorSpace};
    // SAFETY: a fresh bitmap of exactly w × h × 4 bytes that AppKit allocates; filled below.
    unsafe {
        let rep = NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            objc2::AllocAnyThread::alloc(), std::ptr::null_mut(), w as isize, h as isize, 8, 4, true, false, NSDeviceRGBColorSpace, (w * 4) as isize, 32,
        )?;
        let data = rep.bitmapData();
        if data.is_null() || rgba.len() < (w * h * 4) as usize {
            return None;
        }
        let out = std::slice::from_raw_parts_mut(data, (w * h * 4) as usize);
        // AppKit's bitmaps are premultiplied.
        for (o, p) in out.chunks_exact_mut(4).zip(rgba.chunks_exact(4)) {
            let a = p[3] as u32;
            o.copy_from_slice(&[(p[0] as u32 * a / 255) as u8, (p[1] as u32 * a / 255) as u8, (p[2] as u32 * a / 255) as u8, p[3]]);
        }
        Some(rep)
    }
}

/// The tray library always shows images 18 pt high, so a 44 px (22 pt, full menu-bar height) image
/// was squeezed, shrinking everything in it. Show it at its real size: 2 px per point.
/// Separate items are also made exactly as wide as their image: macOS otherwise adds its own
/// padding around each one, so the Spacing setting couldn't bring them close together.
fn fit_height(t: &tauri::tray::TrayIcon, w: u32, h: u32, exact: bool) {
    #[cfg(target_os = "macos")]
    let _ = t.with_inner_tray_icon(move |inner| {
        let Some(item) = inner.ns_status_item() else { return };
        // SAFETY: called on the main thread (apply_menubar).
        let mtm = unsafe { objc2_foundation::MainThreadMarker::new_unchecked() };
        if let Some(img) = item.button(mtm).and_then(|b| b.image()) {
            img.setSize(objc2_foundation::NSSize::new(w as f64 / 2.0, h as f64 / 2.0));
        }
        item.setLength(if exact { w as f64 / 2.0 } else { objc2_app_kit::NSVariableStatusItemLength });
        if let Some(b) = item.button(mtm) {
            use objc2_app_kit::NSAppearanceCustomization;
            let dark = b.effectiveAppearance().name().to_string().contains("Dark");
            BAR_LOOK.store(if dark { 2 } else { 1 }, std::sync::atomic::Ordering::Relaxed);
        }
    });
    #[cfg(not(target_os = "macos"))]
    let _ = (t, w, h, exact);
}

// Menu-bar commands are async so Tauri runs them off the main (window) thread.
/// Shows or hides DeviceTally's Dock icon, and remembers it.
#[tauri::command]
async fn set_dock(app: AppHandle, state: State<'_, AppState>, show: bool) -> Result<(), String> {
    let mut c = state.config.lock().unwrap().clone();
    c.show_in_dock = show;
    save_config(&app, &c)?;
    *state.config.lock().unwrap() = c;
    #[cfg(target_os = "macos")]
    {
        let a = app.clone();
        let _ = app.run_on_main_thread(move || {
            // At once, with the window open too (until 2.2.0 the icon stayed while the window was
            // open, for its full-screen Space: the switch looked broken).
            let _ = a.set_activation_policy(if show { tauri::ActivationPolicy::Regular } else { tauri::ActivationPolicy::Accessory });
            // macOS puts the app behind the others when its Dock icon goes: the window stays in front.
            if let Some(w) = a.get_webview_window("main") {
                let _ = w.set_focus();
            }
        });
    }
    Ok(())
}

#[tauri::command]
async fn get_dock(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state.config.lock().unwrap().show_in_dock)
}

#[tauri::command]
async fn get_menubar(state: State<'_, AppState>) -> Result<menubar::MenuBar, String> {
    Ok(state.config.lock().unwrap().menubar.clone())
}

#[tauri::command]
async fn set_menubar(app: AppHandle, state: State<'_, AppState>, cfg: menubar::MenuBar) -> Result<(), String> {
    let mut c = state.config.lock().unwrap().clone();
    c.menubar = cfg;
    save_config(&app, &c)?;
    *state.config.lock().unwrap() = c;
    draw_menubar(&app);
    Ok(())
}

/// While a slider is dragged: shows the configuration in the real menu bar without saving it
/// (set_menubar saves when it's let go).
#[tauri::command]
async fn set_menubar_live(app: AppHandle, state: State<'_, AppState>, cfg: menubar::MenuBar) -> Result<(), String> {
    state.config.lock().unwrap().menubar = cfg;
    draw_menubar(&app);
    Ok(())
}

/// What a configuration would look like, for the live preview in Settings: RGBA pixels at 2x.
#[tauri::command]
async fn menubar_preview(state: State<'_, AppState>, mut cfg: menubar::MenuBar) -> Result<Value, String> {
    // One item of separate items: drawn with its own spacing, as in the menu bar.
    cfg.solo = !cfg.combined && cfg.items.len() == 1;
    // Uses the latest reading; a fresh sample per preview made the numbers jump and cost CPU.
    let mut stats = {
        let last = state.last_stats.lock().unwrap().clone();
        if last.mem_total > 0 { last } else { state.sampler.lock().unwrap().sample() }
    };
    if cfg.items.iter().any(|i| i == "temp") && stats.cpu_temp.is_none() {
        stats.cpu_temp = state.sampler.lock().unwrap().cpu_temp();
    }
    let sessions = activity::read(&agent_dir().join("activity"));
    let values = menubar::Values {
        agent: activity::agent(&sessions, now_ms(), *state.activity_seen.lock().unwrap()),
        tick: ((now_ms() as u64 / menubar::RING_MS) % menubar::RING_STEPS as u64) as u8,
        tokens: state.tokens_today.lock().unwrap().clone().or(Some("151M".into())),
        limit: limit_text(&state).or(Some("62%".into())),
        stats,
        now: chrono::Local::now().naive_local(),
        battery_anim: 0,
    };
    let units = menubar::units(&cfg, &values);
    // As it looks on a light and on a dark menu bar.
    #[cfg(target_os = "macos")]
    if let ((Some((light, w, h)), hidden), (Some((dark, _, _)), _)) = (menubar::render_fit(&cfg, &units, [0, 0, 0]), menubar::render_fit(&cfg, &units, [255, 255, 255])) {
        // Base64, not a JSON array of numbers: ~4x smaller and fast to decode, so sliders stay smooth.
        use base64::Engine;
        let b64 = |v: Vec<u8>| base64::engine::general_purpose::STANDARD.encode(v);
        return Ok(serde_json::json!({ "width": w, "height": h, "light": b64(light), "dark": b64(dark), "hidden": hidden, "text": menubar::text(&units) }));
    }
    Ok(serde_json::json!({ "width": 0, "height": 0, "text": menubar::text(&units) }))
}

/// This computer right now (popover strip), sampled on demand while it is open.
#[tauri::command]
async fn system_stats(state: State<'_, AppState>) -> Result<stats::Stats, String> {
    let mut sampler = state.sampler.lock().unwrap();
    let mut s = sampler.sample();
    s.cpu_temp = sampler.cpu_temp();
    drop(sampler);
    record(&state, &s);
    *state.last_stats.lock().unwrap() = s.clone();
    Ok(s)
}

#[derive(Serialize)]
struct AppStatus {
    server: String,
    signed_in: bool,
    this_device_connected: bool,
    agent_server: String,
    /// "Just this computer": no server; usage is counted here by the tracker.
    local: bool,
}

/// "Just this computer" mode: the tracker's local marker, and no server connection.
fn local_mode(state: &AppState) -> bool {
    state.agent.lock().unwrap().is_none() && agent_dir().join("local").exists()
}

/// Runs the bundled tracker and parses its JSON output (local usage).
async fn run_tracker(args: Vec<String>) -> Result<Value, String> {
    let bin = std::env::current_exe().map_err(|e| e.to_string())?.with_file_name(if cfg!(windows) { "devicetally.exe" } else { "devicetally" });
    let out = tokio::task::spawn_blocking(move || {
        let mut cmd = std::process::Command::new(bin);
        cmd.args(&args).stdin(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        cmd.output()
    });
    // A tracker run that hangs must not hold up what waits on it (a "done" alert, a screen).
    let out = tokio::time::timeout(std::time::Duration::from_secs(60), out)
        .await
        .map_err(|_| "DeviceTally's tracker took too long to answer.".to_string())?
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        // "devicetally: needs an administrator…" reads as "Needs an administrator…" in the app.
        let msg = String::from_utf8_lossy(&out.stderr);
        let msg = msg.trim().trim_start_matches("devicetally: ");
        if msg.is_empty() {
            return Err(format!("DeviceTally's tracker stopped without saying why ({}).", out.status));
        }
        let mut c = msg.chars();
        return Err(c.next().map(|f| f.to_uppercase().chain(c).collect()).unwrap_or_default());
    }
    // Commands that only say what they did print plain text (or nothing).
    Ok(serde_json::from_slice(&out.stdout).unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&out.stdout).trim().to_string())))
}

/// Sets up "Just this computer": the bundled tracker installs itself and the hooks, no server.
#[tauri::command]
async fn setup_local(app: AppHandle) -> Result<(), String> {
    let bin = std::env::current_exe().map_err(|e| e.to_string())?.with_file_name(if cfg!(windows) { "devicetally.exe" } else { "devicetally" });
    let out = tokio::task::spawn_blocking(move || {
        let mut cmd = std::process::Command::new(bin);
        cmd.arg("local").stdin(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        cmd.output()
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().lines().last().unwrap_or("Setup failed.").to_string());
    }
    refresh_tray(&app).await;
    Ok(())
}

/// This machine's enrolled agent: (server, device key) from its state file.
fn agent_dir() -> PathBuf {
    std::env::var("DEVICETALLY_HOME").map(PathBuf::from).unwrap_or_else(|_| {
        if cfg!(windows) {
            PathBuf::from(std::env::var("LOCALAPPDATA").unwrap_or_default()).join("devicetally")
        } else {
            PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".devicetally")
        }
    })
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Claude Code's sessions on this computer, as the agent's hooks recorded them.
#[tauri::command]
async fn activity() -> Result<Vec<activity::Session>, String> {
    let mut s = activity::read(&agent_dir().join("activity"));
    let hidden = GLANCE_HIDDEN.lock().unwrap().clone();
    for x in s.iter_mut() {
        x.seen = hidden.get(&x.id) == Some(&x.since);
    }
    s.sort_by(|a, b| b.since.cmp(&a.since));
    Ok(s)
}

/// A build made on this computer, not a release ("" for a release): `./try` packs a line about it
/// (the commit and when) into the app as local-build.txt; `npm run try` sets DEVICETALLY_OPEN_WINDOW.
/// The app says "Local build" with that line, and leaves updates alone.
pub(crate) fn local_build_line(app: &AppHandle) -> String {
    let packed = app.path().resource_dir().ok().and_then(|d| std::fs::read_to_string(d.join("local-build.txt")).ok());
    match packed {
        Some(line) => line.trim().to_string(),
        None if std::env::var("DEVICETALLY_OPEN_WINDOW").is_ok() => "started with npm run try".into(),
        None => String::new(),
    }
}

#[tauri::command]
fn local_build(app: AppHandle) -> String {
    local_build_line(&app)
}

/// Whether the menu bar looks dark right now (for the preview in Settings).
#[tauri::command]
async fn menubar_dark() -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    return Ok(dark_mode());
    #[cfg(not(target_os = "macos"))]
    Ok(false)
}

/// Finished agent tasks, newest first, for the Agents panel.
#[tauri::command]
async fn agent_history(state: State<'_, AppState>) -> Result<Vec<activity::Finished>, String> {
    Ok(state.agent_log.lock().unwrap().clone())
}

fn read_agent() -> Option<(String, String)> {
    let dir = agent_dir();
    let v: Value = serde_json::from_slice(&std::fs::read(dir.join("state.json")).ok()?).ok()?;
    let (server, key) = (v["server"].as_str()?.to_string(), v["device_key"].as_str()?.to_string());
    (!server.is_empty() && !key.is_empty()).then_some((server, key))
}

#[tauri::command]
fn status(state: State<'_, AppState>) -> AppStatus {
    let server = state.config.lock().unwrap().server.clone();
    let agent = read_agent();
    *state.agent.lock().unwrap() = agent.clone();
    AppStatus {
        signed_in: !server.is_empty() && state.token(&server).is_some(),
        this_device_connected: agent.is_some(),
        local: agent.is_none() && agent_dir().join("local").exists(),
        agent_server: agent.map(|a| a.0).unwrap_or_default(),
        server,
    }
}

#[tauri::command]
async fn sign_in(app: AppHandle, state: State<'_, AppState>, server: String, email: String, password: String) -> Result<(), String> {
    let server = server.trim().trim_end_matches('/').to_string();
    let server = if server.starts_with("http") { server } else { format!("https://{server}") };
    let res = state
        .http
        .post(format!("{server}/api/auth/login"))
        .json(&serde_json::json!({ "email": email, "password": password }))
        .send()
        .await
        .map_err(|_| "Could not reach that server. Check the address.".to_string())?;
    match res.status().as_u16() {
        200 => {}
        401 => return Err("Email or password is not right.".into()),
        429 => return Err("Too many wrong attempts. Wait a few minutes.".into()),
        409 => return Err("This server has no admin login yet. Tick \"First time on this server\" and enter its setup token.".into()),
        s => return Err(format!("The server answered {s}.")),
    }
    // The login sets an HttpOnly session cookie; the app keeps that token in session.json (owner-only).
    let token = res
        .headers()
        .get_all("set-cookie")
        .iter()
        .filter_map(|v| v.to_str().ok())
        .find_map(|c| c.strip_prefix("dt_session=").map(|rest| rest.split(';').next().unwrap_or("").to_string()))
        .filter(|t| !t.is_empty())
        .ok_or("The server did not start a session.")?;
    write_session(&app, &server, Some(&token))?;
    state.set_token(Some(token));
    let cfg = Config { server, ..state.config.lock().unwrap().clone() };
    save_config(&app, &cfg)?;
    *state.config.lock().unwrap() = cfg;
    refresh_tray(&app).await;
    Ok(())
}

#[tauri::command]
async fn sign_out(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let server = state.config.lock().unwrap().server.clone();
    if let Some(token) = state.token(&server) {
        let _ = state.http.post(format!("{server}/api/auth/logout")).header("cookie", format!("dt_session={token}")).send().await;
    }
    let _ = write_session(&app, &server, None);
    state.set_token(None);
    // Another saved server? Switch to it instead of leaving the app signed out.
    if let Some(next) = read_sessions(&app).keys().next().cloned() {
        let cfg = Config { server: next.clone(), ..state.config.lock().unwrap().clone() };
        let _ = save_config(&app, &cfg);
        *state.config.lock().unwrap() = cfg;
        state.set_token(read_session(&app, &next));
    }
    refresh_tray(&app).await;
    Ok(())
}

#[tauri::command]
async fn summary(state: State<'_, AppState>, range: String) -> Result<Value, String> {
    let range = match range.as_str() {
        "7d" | "30d" => range,
        _ => "today".to_string(),
    };
    let admin = { let server = state.config.lock().unwrap().server.clone(); !server.is_empty() && state.token(&server).is_some() };
    match get_summary(&state, &range).await {
        // As in `api`: this computer's own count when the server can't answer.
        Err(e) if !admin && server_down(&e) && state.agent.lock().unwrap().is_some() => {
            let days = match range.as_str() { "30d" => "30", "7d" => "7", _ => "1" };
            let mut v = run_tracker(vec!["usage".into(), "summary".into(), days.into()]).await.map_err(|_| e.clone())?;
            v["fallback"] = e.into();
            Ok(v)
        }
        r => r,
    }
}

/// Creates a one-time code with the owner session and runs the bundled agent's `enroll` with it.
#[tauri::command]
async fn add_this_device(state: State<'_, AppState>, name: String) -> Result<String, String> {
    let server = state.config.lock().unwrap().server.clone();
    let token = state.token(&server).ok_or("Sign in first.")?;
    let res = state
        .http
        .post(format!("{server}/api/devices/enroll"))
        .header("cookie", format!("dt_session={token}"))
        .json(&serde_json::json!({ "name": name }))
        .send()
        .await
        .map_err(|_| "Could not reach your server.".to_string())?;
    if !res.status().is_success() {
        return Err(format!("Could not create a code ({}).", res.status().as_u16()));
    }
    let code = res.json::<Value>().await.map_err(|e| e.to_string())?["code"].as_str().unwrap_or("").to_string();
    run_enroll(&state, server, code).await
}

/// Connects this machine with a code from the admin (Devices → Add device): no admin login needed.
#[tauri::command]
async fn connect_with_code(app: AppHandle, state: State<'_, AppState>, server: String, code: String) -> Result<String, String> {
    let server = server.trim().trim_end_matches('/').to_string();
    let server = if server.starts_with("http") { server } else { format!("https://{server}") };
    let out = run_enroll(&state, server, code.trim().to_uppercase()).await?;
    refresh_tray(&app).await;
    Ok(out)
}

/// Stops tracking on this computer: the agent removes its hooks (restoring Claude's settings) and its data.
#[tauri::command]
async fn disconnect_this_computer(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    // A joined computer can't remove itself while the server still tracks it: it asks the admin
    // (Settings → Request to disconnect), and once approved its key stops working.
    let server = state.config.lock().unwrap().server.clone();
    let admin = !server.is_empty() && state.token(&server).is_some();
    if !admin {
        let agent = state.agent.lock().unwrap().clone();
        if let Some((agent_server, key)) = agent {
            if let Ok(r) = state.http.get(format!("{agent_server}/api/v1/config")).bearer_auth(key).send().await {
                if r.status().is_success() {
                    return Err("needs_admin_approval".into());
                }
            }
        }
    }
    uninstall_agent(&app, &state).await
}

async fn uninstall_agent(app: &AppHandle, state: &AppState) -> Result<(), String> {
    let agent = std::env::current_exe().map_err(|e| e.to_string())?.with_file_name(if cfg!(windows) { "devicetally.exe" } else { "devicetally" });
    let out = tokio::task::spawn_blocking(move || {
        let mut cmd = std::process::Command::new(agent);
        cmd.arg("uninstall").stdin(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        cmd.output()
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    *state.agent.lock().unwrap() = None;
    refresh_tray(app).await;
    Ok(())
}

/// Admin, when stopping DeviceTally: deletes the server and its database from Cloudflare, then
/// removes DeviceTally's hooks and sign-in from this computer. The Cloudflare token isn't kept.
#[tauri::command]
async fn delete_server(app: AppHandle, state: State<'_, AppState>, cf_token: String) -> Result<(), String> {
    use reqwest::Method;
    let token = cf_token.trim();
    let server = state.config.lock().unwrap().server.clone();
    if state.token(&server).is_none() {
        return Err("signed_out".into());
    }
    let accounts = cf(&state.http, token, Method::GET, "/accounts", None).await?;
    let id = accounts.as_array().and_then(|a| a.first()).and_then(|a| a["id"].as_str()).ok_or("That token can't see a Cloudflare account.")?.to_string();
    let sub = cf(&state.http, token, Method::GET, &format!("/accounts/{id}/workers/subdomain"), None).await?;
    // Only delete the server this app is signed in to.
    if format!("https://{SERVER_NAME}.{}.workers.dev", sub["subdomain"].as_str().unwrap_or_default()) != server {
        return Err(format!("This Cloudflare account doesn't hold {server}. Use a token from the account where it runs."));
    }
    progress(&app, "Deleting the server");
    cf(&state.http, token, Method::DELETE, &format!("/accounts/{id}/workers/scripts/{SERVER_NAME}?force=true"), None).await?;
    progress(&app, "Deleting the database");
    let dbs = cf(&state.http, token, Method::GET, &format!("/accounts/{id}/d1/database?name={SERVER_NAME}"), None).await?;
    if let Some(db) = dbs.as_array().and_then(|a| a.iter().find(|d| d["name"] == SERVER_NAME)) {
        cf(&state.http, token, Method::DELETE, &format!("/accounts/{id}/d1/database/{}", db["uuid"].as_str().unwrap_or_default()), None).await?;
    }
    progress(&app, "Removing DeviceTally from this computer");
    let _ = uninstall_agent(&app, &state).await;
    let _ = write_session(&app, &server, None);
    state.set_token(None);
    let cfg = Config { server: String::new(), ..state.config.lock().unwrap().clone() };
    save_config(&app, &cfg)?;
    *state.config.lock().unwrap() = cfg;
    refresh_tray(&app).await;
    Ok(())
}

/// The tracker's version ("1.2.0"), from `<bin> version`.
fn tracker_version(bin: &std::path::Path) -> Option<Vec<u64>> {
    let mut cmd = std::process::Command::new(bin);
    cmd.arg("version").stdin(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().ok()?;
    let v: Vec<u64> = String::from_utf8_lossy(&out.stdout).trim().split('.').map(|p| p.parse().ok()).collect::<Option<_>>()?;
    (v.len() == 3).then_some(v)
}

/// Whether a release's own tracker (version `new`) takes the place of the installed one (`old`;
/// None = it doesn't say): when it is newer, and on a Mac also when it is the same version in other
/// bytes (`same_file` is asked only then).
fn tracker_goes_in(old: Option<&[u64]>, new: &[u64], same_file: impl FnOnce() -> bool) -> bool {
    match old {
        Some(o) if o > new => false,
        Some(o) if o == new => cfg!(target_os = "macos") && !same_file(),
        _ => true,
    }
}

/// The hooks run the tracker installed in ~/.devicetally/bin, which only updated itself once a
/// day: after an app update it could stay old for good (an old one records no agent status).
/// At start, an installed tracker older than the one in the app is replaced by it. A local build
/// (`./try`) always puts its own in, so what is tried is the working folder's tracker too (it
/// carries the app's version, and stays until a release of that version or a newer one replaces it).
///
/// On a Mac the same version from elsewhere is replaced too: a tracker of 2.6 or before that updated
/// itself took the release's unsigned build, which macOS treats as a new program (it asks again for
/// the folders the projects are in). The app's copy is signed like the app, so the answer is kept
/// from then on. (From 2.7 a tracker that updates itself takes this same signed copy.)
fn update_tracker(local: bool) {
    let name = if cfg!(windows) { "devicetally.exe" } else { "devicetally" };
    let installed = agent_dir().join("bin").join(name);
    let Ok(bundled) = std::env::current_exe().map(|e| e.with_file_name(name)) else { return };
    if !installed.exists() || !bundled.exists() {
        return;
    }
    // A local build with the same tracker as last time: nothing to swap (macOS stops the first
    // background run after each swap of an unsigned program).
    if local && std::fs::read(&bundled).ok() == std::fs::read(&installed).ok() {
        return;
    }
    if !local {
        let (Some(new), old) = (tracker_version(&bundled), tracker_version(&installed)) else { return };
        if !tracker_goes_in(old.as_deref(), &new, || std::fs::read(&bundled).ok() == std::fs::read(&installed).ok()) {
            return;
        }
    }
    // Copy beside it, then rename over it: a hook running right now keeps the old file.
    let tmp = installed.with_extension("new");
    if std::fs::copy(&bundled, &tmp).is_ok() && std::fs::rename(&tmp, &installed).is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
}

/// Runs the bundled agent's `enroll`, then remembers this machine's device key.
async fn run_enroll(state: &AppState, server: String, code: String) -> Result<String, String> {
    let agent = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name(if cfg!(windows) { "devicetally.exe" } else { "devicetally" });
    let out = tokio::task::spawn_blocking(move || {
        let mut cmd = std::process::Command::new(agent);
        cmd.args(["enroll", &server, &code]).stdin(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        cmd.output()
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("Could not start the bundled agent: {e}"))?;
    let text = String::from_utf8_lossy(&out.stdout).to_string() + &String::from_utf8_lossy(&out.stderr);
    if !out.status.success() {
        return Err(text.trim().lines().last().unwrap_or("The agent failed.").to_string());
    }
    *state.agent.lock().unwrap() = read_agent();
    Ok(text.trim().lines().last().unwrap_or("Connected.").trim_start_matches('\r').to_string())
}

/// Every request from the main window goes through here: the admin's session or this device's key is
/// added by Rust, so the window never holds credentials. A device may only read its own overview and
/// sessions (the server also enforces this); prompt text and admin actions need the admin session.
#[tauri::command]
async fn api(state: State<'_, AppState>, method: String, path: String, body: Option<Value>) -> Result<Value, String> {
    let admin = { let server = state.config.lock().unwrap().server.clone(); !server.is_empty() && state.token(&server).is_some() };
    match api_remote(&state, method.clone(), path.clone(), body).await {
        // The server can't answer (offline, its free limit, an error): a connected computer still
        // sees its own usage, counted here by the tracker, with the reason. (The admin's view of all
        // computers exists only on the server.)
        Err(e) if !admin && method == "GET" && (path == "/overview" || path.starts_with("/overview?")) && server_down(&e) && state.agent.lock().unwrap().is_some() => {
            let days = path.split(['?', '&']).find_map(|p| p.strip_prefix("days=")).and_then(|d| d.parse::<u32>().ok()).unwrap_or(30);
            let mut v = run_tracker(vec!["usage".into(), days.clamp(1, 3660).to_string(), "--json".into()]).await.map_err(|_| e.clone())?;
            v["fallback"] = e.into();
            Ok(v)
        }
        r => r,
    }
}

/// Errors where the server couldn't answer (as opposed to "not allowed" or "signed out").
fn server_down(e: &str) -> bool {
    e == "offline" || e == "db_limit" || e == "server_error" || (e.starts_with("server_5"))
}

async fn api_remote(state: &AppState, method: String, path: String, body: Option<Value>) -> Result<Value, String> {
    if !path.starts_with('/') || path.contains("..") {
        return Err("bad_path".into());
    }
    let server = state.config.lock().unwrap().server.clone();
    let admin = (!server.is_empty()).then(|| state.token(&server)).flatten();
    let req = if let Some(token) = admin {
        let m = reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
        let r = state.http.request(m, format!("{server}/api{path}")).header("cookie", format!("dt_session={token}"));
        if let Some(b) = body { r.json(&b) } else { r }
    } else {
        let agent = state.agent.lock().unwrap().clone();
        let Some((agent_server, key)) = agent else {
            // Just this computer: the overview is counted here; nothing else exists without a server.
            if local_mode(&state) && method == "GET" && (path == "/overview" || path.starts_with("/overview?")) {
                let days = path.split(['?', '&']).find_map(|p| p.strip_prefix("days=")).and_then(|d| d.parse::<u32>().ok()).unwrap_or(30);
                return run_tracker(vec!["usage".into(), days.clamp(1, 3660).to_string(), "--json".into()]).await;
            }
            return Err(if local_mode(&state) { "local".into() } else { "not_set_up".into() });
        };
        let read = method == "GET" && ["/overview", "/sessions", "/summary", "/audit"].iter().any(|p| path == *p || path.starts_with(&format!("{p}?")) || path.starts_with("/sessions/"));
        let request = path == "/disconnect-request" && ["GET", "POST", "DELETE"].contains(&method.as_str());
        if !read && !request {
            return Err("admin_only".into());
        }
        let m = reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
        let r = state.http.request(m, format!("{agent_server}/api/v1{path}")).bearer_auth(key);
        if method == "POST" { r.json(&serde_json::json!({})) } else { r }
    };
    let res = req.send().await.map_err(|_| "offline".to_string())?;
    let status = res.status().as_u16();
    let v: Value = res.json().await.unwrap_or(Value::Null);
    match status {
        200..=299 => Ok(v),
        401 => Err("signed_out".into()),
        _ => Err(v["error"].as_str().map(String::from).unwrap_or(format!("server_{status}"))),
    }
}

/// Saves an export (admin) to the Downloads folder and returns its path.
#[tauri::command]
async fn save_export(app: AppHandle, state: State<'_, AppState>, format: String) -> Result<String, String> {
    let server = state.config.lock().unwrap().server.clone();
    let token = state.token(&server).ok_or("signed_out")?;
    let format = if format == "csv" { "csv" } else { "json" };
    let res = state.http.get(format!("{server}/api/export?format={format}")).header("cookie", format!("dt_session={token}")).send().await.map_err(|_| "offline".to_string())?;
    if !res.status().is_success() {
        return Err(format!("server_{}", res.status().as_u16()));
    }
    let bytes = res.bytes().await.map_err(|e| e.to_string())?;
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    let name = format!("devicetally-export-{}.{format}", chrono_day());
    let path = dir.join(name);
    std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

fn chrono_day() -> String {
    ymd(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() / 86_400).unwrap_or(0) as i64)
}

/// Days since 1970-01-01 -> "YYYY-MM-DD" (civil-from-days, no date crate).
fn ymd(days: i64) -> String {
    let (z, era) = { let z = days + 719_468; (z, z.div_euclid(146_097)) };
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

// ---------- "Set up DeviceTally": create the server in the user's own Cloudflare account ----------
// Same steps as `npm run setup`, through Cloudflare's API with a token the user creates (Workers Scripts
// Edit, D1 Edit, Account Settings Read). The token is used for this and not stored.

const WORKER_JS: &str = include_str!("../server/worker.js");
const MIGRATIONS: &str = include_str!("../server/migrations.json");
const SERVER_VERSION: &str = include_str!("../server/version.txt");
const SERVER_NAME: &str = "devicetally";

async fn cf(http: &reqwest::Client, token: &str, method: reqwest::Method, path: &str, body: Option<Value>) -> Result<Value, String> {
    let mut req = http.request(method, format!("https://api.cloudflare.com/client/v4{path}")).bearer_auth(token);
    if let Some(b) = body {
        req = req.json(&b);
    }
    let v: Value = req.send().await.map_err(|_| "Could not reach Cloudflare. Check your connection.".to_string())?.json().await.map_err(|e| e.to_string())?;
    if v["success"].as_bool() == Some(true) {
        return Ok(v["result"].clone());
    }
    Err(cf_error(&v))
}

fn cf_error(v: &Value) -> String {
    let e = &v["errors"][0];
    match e["code"].as_i64() {
        Some(9109 | 10000 | 9106 | 6003 | 1000) => "Cloudflare didn't accept that token. Create it again with the button above, and copy the whole token.".into(),
        _ => format!("Cloudflare said: {}", e["message"].as_str().unwrap_or("unknown error")),
    }
}

fn progress(app: &AppHandle, msg: &str) {
    use tauri::Emitter;
    let _ = app.emit("setup-progress", msg.to_string());
}

/// Creates (or finishes creating) the server and returns its address and one-time setup token.
#[tauri::command]
async fn create_server(app: AppHandle, state: State<'_, AppState>, cf_token: String) -> Result<Value, String> {
    let report = |m: &str| progress(&app, m);
    provision(&state.http, cf_token.trim(), SERVER_NAME, false, &report).await
}

/// Updates an existing server to the version bundled in this app (admin, Settings → Server).
#[tauri::command]
async fn update_server(app: AppHandle, state: State<'_, AppState>, cf_token: String) -> Result<Value, String> {
    let report = |m: &str| progress(&app, m);
    provision(&state.http, cf_token.trim(), SERVER_NAME, true, &report).await
}

/// The version of the server code bundled in this app (it changes less often than the app).
#[tauri::command]
fn bundled_server_version() -> &'static str {
    SERVER_VERSION.trim()
}

/// `update`: false creates a server (or reports one exists); true updates the existing one in place,
/// applying only new migrations and keeping its secret.
async fn provision(http: &reqwest::Client, token: &str, name: &str, update: bool, progress: &(dyn Fn(&str) + Send + Sync)) -> Result<Value, String> {
    use reqwest::Method;
    progress("Checking your Cloudflare account");
    let accounts = cf(http, token, Method::GET, "/accounts", None).await?;
    let account = accounts.as_array().and_then(|a| a.first()).ok_or("That token can't see a Cloudflare account. Create it again and keep \"All accounts\" selected.")?;
    let id = account["id"].as_str().unwrap_or_default().to_string();

    // Your free workers.dev address: brand-new accounts don't have one yet, so pick one.
    let sub = match cf(http, token, Method::GET, &format!("/accounts/{id}/workers/subdomain"), None).await {
        Ok(r) if r["subdomain"].as_str().is_some_and(|s| !s.is_empty()) => r["subdomain"].as_str().unwrap().to_string(),
        _ => {
            progress("Choosing your free workers.dev address");
            let base: String = account["name"].as_str().unwrap_or("devicetally").to_lowercase().chars().filter(|c| c.is_ascii_alphanumeric()).take(16).collect();
            let mut chosen = None;
            for n in 0..5 {
                let suffix: u32 = (std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().subsec_nanos() + n) % 10_000;
                let cand = format!("{}{suffix}", if base.len() >= 3 { base.as_str() } else { "devicetally" });
                if cf(http, token, Method::PUT, &format!("/accounts/{id}/workers/subdomain"), Some(serde_json::json!({ "subdomain": cand }))).await.is_ok() {
                    chosen = Some(cand);
                    break;
                }
            }
            chosen.ok_or("Could not create your workers.dev address. Open Cloudflare → Workers & Pages once, then try again.")?
        }
    };
    let server = format!("https://{name}.{sub}.workers.dev");

    // Already set up in this account? Then this is a sign-in (or an update), not a new server.
    let exists = cf(http, token, Method::GET, &format!("/accounts/{id}/workers/scripts/{name}/settings"), None).await.is_ok();
    if exists && !update {
        return Ok(serde_json::json!({ "exists": true, "server": server }));
    }
    if update && !exists {
        return Err("No DeviceTally server was found in this Cloudflare account. Use the token from the account where you set it up.".into());
    }

    progress("Creating your database");
    let existing = cf(http, token, Method::GET, &format!("/accounts/{id}/d1/database?name={name}"), None).await?;
    let db_id = match existing.as_array().and_then(|a| a.iter().find(|d| d["name"] == name)) {
        Some(d) => d["uuid"].as_str().unwrap_or_default().to_string(),
        None => cf(http, token, Method::POST, &format!("/accounts/{id}/d1/database"), Some(serde_json::json!({ "name": name }))).await?["uuid"]
            .as_str()
            .unwrap_or_default()
            .to_string(),
    };

    progress("Creating tables");
    let query_path = format!("/accounts/{id}/d1/database/{db_id}/query");
    let query = |sql: String| cf(http, token, Method::POST, &query_path, Some(serde_json::json!({ "sql": sql })));
    query("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)".into()).await?;
    let applied = query("SELECT name FROM d1_migrations".into()).await?;
    let done: Vec<String> = applied[0]["results"].as_array().map(|r| r.iter().filter_map(|x| x["name"].as_str().map(String::from)).collect()).unwrap_or_default();
    let migrations: Vec<Value> = serde_json::from_str(MIGRATIONS).map_err(|e| e.to_string())?;
    for m in migrations {
        let name = m["name"].as_str().unwrap_or_default();
        if done.iter().any(|d| d == name) {
            continue;
        }
        // Recorded the same way as `wrangler d1 migrations apply`, so `npm run update` keeps working.
        query(format!("{}\nINSERT INTO d1_migrations (name) VALUES ('{}');", m["sql"].as_str().unwrap_or_default(), name.replace('\'', ""))).await?;
    }

    progress(if update { "Uploading the new server version" } else { "Uploading the server" });
    let setup_token: String = {
        use std::fmt::Write;
        let mut s = String::new();
        for b in random_bytes() {
            let _ = write!(s, "{b:02x}");
        }
        s
    };
    let mut bindings = vec![
        serde_json::json!({ "type": "d1", "name": "DB", "id": db_id }),
        serde_json::json!({ "type": "plain_text", "name": "RELEASE_REPO", "text": "bipul0525/devicetally" }),
    ];
    if !update {
        bindings.push(serde_json::json!({ "type": "secret_text", "name": "SETUP_TOKEN", "text": setup_token }));
    }
    let metadata = serde_json::json!({
        "main_module": "index.js",
        "compatibility_date": "2026-08-22",
        "bindings": bindings,
        // An update must not wipe the existing setup secret.
        "keep_bindings": ["secret_text"],
        "observability": { "enabled": true },
    });
    let form = reqwest::multipart::Form::new()
        .part("metadata", reqwest::multipart::Part::text(metadata.to_string()).mime_str("application/json").map_err(|e| e.to_string())?)
        .part("index.js", reqwest::multipart::Part::text(WORKER_JS).file_name("index.js").mime_str("application/javascript+module").map_err(|e| e.to_string())?);
    let v: Value = http
        .put(format!("https://api.cloudflare.com/client/v4/accounts/{id}/workers/scripts/{name}"))
        .bearer_auth(token)
        .multipart(form)
        .send()
        .await
        .map_err(|_| "Could not reach Cloudflare. Check your connection.".to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    if v["success"].as_bool() != Some(true) {
        return Err(cf_error(&v));
    }

    progress("Turning on your address");
    cf(http, token, Method::POST, &format!("/accounts/{id}/workers/scripts/{name}/subdomain"), Some(serde_json::json!({ "enabled": true, "previews_enabled": false }))).await?;
    cf(http, token, Method::PUT, &format!("/accounts/{id}/workers/scripts/{name}/schedules"), Some(serde_json::json!([{ "cron": "17 3 * * *" }]))).await?;

    progress("Waiting for your server to come online");
    for _ in 0..60 {
        if let Ok(r) = http.get(format!("{server}/api/auth/state")).send().await {
            if r.status().is_success() {
                if update {
                    return Ok(serde_json::json!({ "updated": true, "server": server, "version": SERVER_VERSION.trim() }));
                }
                return Ok(serde_json::json!({ "exists": false, "server": server, "setup_token": setup_token }));
            }
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
    Err(format!("Your server was created but isn't answering yet. Wait a minute, then choose \"I already have a server\" and use {server}"))
}

fn random_bytes() -> [u8; 24] {
    let mut b = [0u8; 24];
    getrandom::fill(&mut b).expect("random");
    b
}

/// First run of a new server: create the admin login with the setup token, then sign in.
#[tauri::command]
async fn create_admin(app: AppHandle, state: State<'_, AppState>, server: String, token: String, email: String, password: String, timezone: String) -> Result<(), String> {
    let server = server.trim().trim_end_matches('/').to_string();
    let server = if server.starts_with("http") { server } else { format!("https://{server}") };
    let res = state
        .http
        .post(format!("{server}/api/auth/setup"))
        .json(&serde_json::json!({ "token": token, "email": email, "password": password, "timezone": timezone }))
        .send()
        .await
        .map_err(|_| "Could not reach that server.".to_string())?;
    match res.status().as_u16() {
        200 => {}
        403 => return Err("That setup token is not right.".into()),
        409 => return Err("This server already has an admin. Sign in instead.".into()),
        400 => return Err("Use a valid email and a password of at least 10 characters.".into()),
        s => return Err(format!("The server answered {s}.")),
    }
    sign_in(app, state, server, email, password).await
}

/// "Open DeviceTally": the main window (the web dashboard is gone; everything lives in the app).
#[tauri::command]
fn open_dashboard(app: AppHandle) -> Result<(), String> {
    show_main(&app, "agents").map_err(|e| e.to_string())
}

#[tauri::command]
fn open_settings(app: AppHandle) -> Result<(), String> {
    show_main(&app, "settings").map_err(|e| e.to_string())
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

fn show_main_settings(app: &AppHandle) -> tauri::Result<()> {
    show_main(app, "settings")
}

/// The main window, opened on a given tab. macOS: a normal window, like other Mac apps (it opened
/// full screen in its own Space in 2.1 and 2.2.0; the green button still does that). Windows and
/// Linux: maximized, or as you left it. A Dock icon only when that is turned on (Settings).
fn show_main(app: &AppHandle, tab: &str) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window("popover") {
        let _ = w.hide();
    }
    #[cfg(target_os = "macos")]
    if app.state::<AppState>().config.lock().unwrap().show_in_dock {
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(&format!("window.dispatchEvent(new CustomEvent('dt:tab', {{ detail: '{tab}' }}))"));
        let _ = w.unminimize();
        w.show()?;
        return w.set_focus();
    }
    let b = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(format!("index.html?view=main&tab={tab}").into()))
        .title(if local_build_line(app).is_empty() { "DeviceTally" } else { "DeviceTally (local build)" })
        .inner_size(1280.0, 820.0)
        // Tauri's file-drop handler swallows the page's own drag and drop (reordering menu-bar items).
        .disable_drag_drop_handler()
        .min_inner_size(900.0, 600.0)
        .center();
    // macOS: the sidebar is the system's own material, with the window buttons over it.
    #[cfg(target_os = "macos")]
    let b = {
        use tauri::utils::config::WindowEffectsConfig;
        use tauri::window::{Effect, EffectState};
        b.title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .transparent(true)
            .effects(WindowEffectsConfig { effects: vec![Effect::Sidebar], state: Some(EffectState::FollowsWindowActiveState), radius: None, color: None, ..Default::default() })
    };
    #[cfg(not(target_os = "macos"))]
    let b = b.maximized(app.state::<AppState>().config.lock().unwrap().window_full.unwrap_or(true));
    let w = b.build()?;
    // In front of the app you were in (an app without a Dock icon doesn't come forward by itself).
    #[cfg(target_os = "macos")]
    let _ = w.set_focus();
    // Windows and Linux: maximized or not, as you left it.
    let a = app.clone();
    #[cfg(not(target_os = "macos"))]
    let w2 = w.clone();
    w.on_window_event(move |e| match e {
        #[cfg(not(target_os = "macos"))]
        WindowEvent::Resized(size) => {
            // Minimizing isn't leaving full page (Windows reports it as a resize to nothing).
            if w2.is_minimized().unwrap_or(false) || size.width == 0 || size.height == 0 {
                return;
            }
            let now = w2.is_maximized().unwrap_or(false);
            let st = a.state::<AppState>();
            let mut c = st.config.lock().unwrap();
            if c.window_full.unwrap_or(true) != now {
                c.window_full = Some(now);
                let _ = save_config(&a, &c);
            }
        }
        // Closed: a menu-bar utility again (no Dock icon), unless the Dock icon is turned on.
        #[cfg(target_os = "macos")]
        WindowEvent::Destroyed if !a.state::<AppState>().config.lock().unwrap().show_in_dock => {
            let _ = a.set_activation_policy(tauri::ActivationPolicy::Accessory);
        }
        _ => {}
    });
    Ok(())
}

// The popover as a macOS panel that can take keyboard focus (a borderless panel can't by default).
#[cfg(target_os = "macos")]
objc2::define_class!(
    #[unsafe(super(objc2_app_kit::NSPanel, objc2_app_kit::NSWindow, objc2_app_kit::NSResponder, objc2::runtime::NSObject))]
    #[thread_kind = objc2::MainThreadOnly]
    #[name = "DeviceTallyPopoverPanel"]
    struct PopoverPanel;

    impl PopoverPanel {
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key(&self) -> bool {
            true
        }
    }
);

// The notification as a panel that stays where it is put: macOS otherwise moves a window that
// reaches above the screen back under the menu bar, and the notice hangs from above the screen.
#[cfg(target_os = "macos")]
objc2::define_class!(
    #[unsafe(super(objc2_app_kit::NSPanel, objc2_app_kit::NSWindow, objc2_app_kit::NSResponder, objc2::runtime::NSObject))]
    #[thread_kind = objc2::MainThreadOnly]
    #[name = "DeviceTallyNoticePanel"]
    struct NoticePanel;

    impl NoticePanel {
        #[unsafe(method(constrainFrameRect:toScreen:))]
        fn constrain(&self, frame: objc2_foundation::NSRect, _screen: Option<&objc2_app_kit::NSScreen>) -> objc2_foundation::NSRect {
            frame
        }
    }
);

/// macOS: show a window over full-screen apps and on every desktop, like other menu-bar apps.
/// Only a non-activating panel can do that: a normal window (or activating the app) makes macOS
/// switch to the desktop the app belongs to instead. `key`: it takes the keyboard while open (the
/// menu-bar panels); the notification card doesn't, so typing stays in the app you're in.
#[cfg(target_os = "macos")]
fn float_everywhere(w: &tauri::WebviewWindow, key: bool) {
    use objc2::ClassType;
    use objc2_app_kit::{NSPopUpMenuWindowLevel, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask};
    let Ok(ptr) = w.ns_window() else { return };
    let panel: &objc2::runtime::AnyClass = if key { PopoverPanel::class() } else { NoticePanel::class() };
    // SAFETY: Tauri returns the live NSWindow for this webview window, and setup runs on the main
    // thread. Neither panel class adds instance variables, so switching only changes behaviour.
    // (The runtime call itself: objc2's `set_class` refuses classes of different sizes in debug
    // builds, and Tauri's window class is 8 bytes bigger. The window keeps the memory it was made with.)
    let win = unsafe { &*(ptr as *const NSWindow) };
    let was = unsafe { objc2::ffi::object_setClass(ptr as *mut _, panel) };
    FLOATING.lock().unwrap().insert(w.label().to_string(), (panel as *const _ as usize, was as usize));
    win.setStyleMask(win.styleMask() | NSWindowStyleMask::NonactivatingPanel);
    win.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    win.setLevel(NSPopUpMenuWindowLevel);
    win.setHidesOnDeactivate(false);
}

/// Whether a window is a panel now (`float_everywhere`), not the plain window it was made as.
#[cfg(target_os = "macos")]
fn is_panel(w: &tauri::WebviewWindow) -> bool {
    let Ok(ptr) = w.ns_window() else { return false };
    let Some((panel, _)) = FLOATING.lock().unwrap().get(w.label()).copied() else { return false };
    // SAFETY: Tauri returns the live NSWindow for this webview window.
    unsafe { &*(ptr as *const objc2::runtime::AnyObject) }.class() as *const _ as usize == panel
}

/// Whether the system shows a window of this app (by its window number) on the screen now.
/// None: the system has no such window.
#[cfg(target_os = "macos")]
fn window_on_screen(number: isize) -> Option<bool> {
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2_foundation::NSString;
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> *mut AnyObject;
    }
    // SAFETY: as in `app_on_screen`: a new array (Copy rule) read through its own accessors.
    unsafe {
        // That one window only (8: kCGWindowListOptionIncludingWindow).
        let list = Retained::from_raw(CGWindowListCopyWindowInfo(8, u32::try_from(number).ok()?))?;
        let n: usize = msg_send![&*list, count];
        if n == 0 {
            return None;
        }
        let w: Retained<AnyObject> = msg_send![&*list, objectAtIndex: 0usize];
        let v: Option<Retained<AnyObject>> = msg_send![&*w, objectForKey: &*NSString::from_str("kCGWindowIsOnscreen")];
        Some(v.is_some_and(|v| { let b: bool = msg_send![&*v, boolValue]; b }))
    }
}

/// A moment after a notice is shown: is it on the screen? On 24 Dec 2026 the owner's notices
/// stopped showing (the sound still played): after a change of displays the kept card window was
/// moved into place and shown, and the system never put it on the screen, notice after notice,
/// until DeviceTally was started again. If it is not on the screen it is put there again; if that
/// does not take either, the window is let go and the notice shows in a new one (once).
#[cfg(target_os = "macos")]
fn make_sure_shown(app: &AppHandle, w: &tauri::WebviewWindow, id: i64, notice: (String, String, String, Extra, u64), again: bool) {
    let (app, w) = (app.clone(), w.clone());
    tauri::async_runtime::spawn(async move {
        // Another notice has the window by now, or it was put away: not this one's business any more.
        let mine = |app: &AppHandle| app.state::<AppState>().card_id.load(std::sync::atomic::Ordering::Relaxed) == id;
        for round in 0..2 {
            tokio::time::sleep(Duration::from_millis(400)).await;
            if !mine(&app) {
                return;
            }
            let (tx, rx) = tokio::sync::oneshot::channel();
            let w2 = w.clone();
            let _ = w.run_on_main_thread(move || {
                // Put away meanwhile (a short notice, or the next one): nothing to check.
                let wanted = w2.is_visible().unwrap_or(false);
                let number = w2.ns_window().ok().map(|p| unsafe { &*(p as *const objc2_app_kit::NSWindow) }.windowNumber());
                let shown = !wanted || number.and_then(window_on_screen) == Some(true);
                if !shown && round == 0 {
                    if !is_panel(&w2) {
                        float_everywhere(&w2, false);
                    }
                    if let Ok(p) = w2.ns_window() {
                        unsafe { &*(p as *const objc2_app_kit::NSWindow) }.orderFrontRegardless();
                    }
                }
                let _ = tx.send(shown);
            });
            if rx.await.unwrap_or(true) {
                return;
            }
            if std::env::var("DEVICETALLY_NOTCH_DEBUG").is_ok() {
                eprintln!("card debug: not on the screen after {} ms{}", 400 * (round + 1), if round == 0 { ", shown again" } else { "" });
            }
        }
        if again || !mine(&app) {
            return; // already a new window: not again and again
        }
        // Let the window go, and show the notice in a new one.
        let w2 = w.clone();
        let _ = w.run_on_main_thread(move || {
            if unfloat(&w2) {
                let _ = w2.destroy();
            } else {
                let _ = w2.hide();
            }
        });
        tokio::time::sleep(Duration::from_millis(300)).await;
        if !mine(&app) {
            return;
        }
        let (t, b, k, x, secs) = notice;
        show_card_in(&app, &t, &b, &k, x, secs, true);
    });
}

/// Per window made a panel by `float_everywhere` (its label): the panel class, and the class it had before.
#[cfg(target_os = "macos")]
static FLOATING: Mutex<std::collections::BTreeMap<String, (usize, usize)>> = Mutex::new(std::collections::BTreeMap::new());

/// A floating window as it was created, for when it is destroyed. macOS files a window's
/// observers under the class it had when they were added: WebKit and AppKit start observing the
/// window before it becomes a panel, so taking them off the panel throws ("... because it is not
/// registered as an observer"), and that ended the app whenever the popover was closed (2.0 to
/// 2.2.0). False when something began observing it as a panel: then neither class is safe, and
/// the window must stay (hidden) instead. Main thread only.
#[cfg(target_os = "macos")]
fn unfloat(w: &tauri::WebviewWindow) -> bool {
    let Ok(ptr) = w.ns_window() else { return false };
    let Some((panel, was)) = FLOATING.lock().unwrap().get(w.label()).copied() else { return true }; // never a panel
    // SAFETY: Tauri returns the live NSWindow for this webview window, and this runs on the main thread.
    let now = unsafe { &*(ptr as *const objc2::runtime::AnyObject) }.class() as *const _ as usize;
    if now == was {
        return true; // already back
    }
    if now != panel {
        return false;
    }
    // SAFETY: `was` is the class this same window was made with (classes live for the whole run).
    unsafe { objc2::ffi::object_setClass(ptr as *mut _, was as *const objc2::runtime::AnyClass) };
    true
}

/// Closes a floating window (a menu-bar panel, the notification card), its web view with it.
pub(crate) fn close_floating(w: &tauri::WebviewWindow) {
    let w2 = w.clone();
    let _ = w.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        if !unfloat(&w2) {
            let _ = w2.hide();
            return;
        }
        let _ = w2.close();
    });
}

/// Keeps one menu-bar item per module in `want`, in order (macOS adds new items to the left, so
/// they're created right to left). Recreated only when the list changes.
fn sync_trays(app: &AppHandle, want: &[String]) {
    let state = app.state::<AppState>();
    if state.tray_items.lock().unwrap().as_slice() == want {
        return;
    }
    let order: Vec<String> = want.iter().rev().cloned().collect();
    make_trays(app, &order, want);
    // macOS may put an item back where one of the same creation number sat before (after the
    // items were dragged in the menu bar itself): look where they really landed, once.
    #[cfg(target_os = "macos")]
    {
        let (app, want, order) = (app.clone(), want.to_vec(), order);
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(900)).await;
            let a = app.clone();
            let _ = app.run_on_main_thread(move || {
                if a.state::<AppState>().tray_items.lock().unwrap().as_slice() != want.as_slice() {
                    return;
                }
                let xs: Vec<Option<f64>> = want.iter().map(|k| a.tray_by_id(&format!("mb-{k}")).and_then(|t| t.rect().ok().flatten()).map(|r| match r.position { tauri::Position::Physical(p) => p.x as f64, tauri::Position::Logical(p) => p.x })).collect();
                if std::env::var("DEVICETALLY_NOTCH_DEBUG").is_ok() {
                    eprintln!("menu bar debug: want {want:?}, x {xs:?}");
                }
                if let Some(again) = tray_reorder(&want, &order, &xs) {
                    make_trays(&a, &again, &want);
                }
            });
        });
    }
}

/// The order to create the items in so that they land as `want` (left to right), given where
/// they landed (`xs`, per item of `want`) when created in `made` order. None when they are
/// already in order, or when it can't be told (an item not laid out, or hidden for lack of room).
fn tray_reorder(want: &[String], made: &[String], xs: &[Option<f64>]) -> Option<Vec<String>> {
    let xs: Vec<f64> = xs.iter().copied().collect::<Option<_>>()?;
    if xs.windows(2).all(|p| p[0] < p[1]) {
        return None;
    }
    // The items as they stand, left to right; no two in the same place.
    let mut stand: Vec<usize> = (0..want.len()).collect();
    stand.sort_by(|&a, &b| xs[a].total_cmp(&xs[b]));
    if stand.windows(2).any(|p| xs[p[1]] - xs[p[0]] < 4.0) {
        return None;
    }
    // The item standing in place `j` was the `i`th created: the `i`th created must be `want[j]`.
    let mut again = made.to_vec();
    for (j, &at) in stand.iter().enumerate() {
        let i = made.iter().position(|k| *k == want[at])?;
        again[i] = want[j].clone();
    }
    Some(again)
}

/// Makes the menu-bar items anew, in `order`; `want` is how they then read, left to right.
fn make_trays(app: &AppHandle, order: &[String], want: &[String]) {
    let state = app.state::<AppState>();
    let mut have = state.tray_items.lock().unwrap();
    for k in have.iter() {
        let _ = app.remove_tray_by_id(&format!("mb-{k}"));
    }
    state.item_icons.lock().unwrap().clear();
    // New items know nothing yet (the combined item, "", is not one of them).
    ITEM_TOLD.lock().unwrap().retain(|k, _| k.is_empty());
    have.clear();
    let mut made = vec![];
    for k in order {
        let id = format!("mb-{k}");
        let panel = k.clone();
        let Ok(menu) = tray_menu(app) else { continue };
        let built = TrayIconBuilder::with_id(&id)
            .icon(tauri::image::Image::new_owned(vec![0; 4 * 4 * 4], 4, 4))
            .icon_as_template(true)
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_tray_icon_event(move |tray, event| {
                tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);
                if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                    toggle_popover(tray.app_handle(), &panel);
                }
            })
            .on_menu_event(on_tray_menu)
            .build(app);
        if built.is_ok() {
            made.push(k.clone());
        }
    }
    *have = want.iter().filter(|k| made.contains(k)).cloned().collect();
}

fn tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let open = MenuItem::with_id(app, "dashboard", "Open DeviceTally", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit DeviceTally", true, None::<&str>)?;
    Menu::with_items(app, &[&open, &settings, &PredefinedMenuItem::separator(app)?, &quit])
}

fn on_tray_menu(app: &AppHandle, e: tauri::menu::MenuEvent) {
    match e.id.as_ref() {
        "dashboard" => {
            let _ = show_main(app, "agents");
        }
        "settings" => {
            let _ = show_main_settings(app);
        }
        "quit" => app.exit(0),
        _ => {}
    }
}

/// Keeps the last ~3 minutes of readings (one every 2 s) for the panels' graphs.
fn record(state: &AppState, s: &stats::Stats) {
    let mut h = state.history.lock().unwrap();
    // The menu bar and an open panel may both read; keep one point per ~2 s.
    if h.back().is_some_and(|p| now_ms() - p.t < 1500) {
        return;
    }
    h.push_back(stats::Point::from(s, now_ms()));
    while h.len() > 90 {
        h.pop_front();
    }
}

/// Opens the main window on a tab (e.g. a panel's "What's using space?" → Storage).
#[tauri::command]
fn open_tab(app: AppHandle, tab: String) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("popover") {
        let _ = w.hide();
    }
    let tab = if ["overview", "sessions", "devices", "menubar", "storage", "settings"].contains(&tab.as_str()) { tab } else { "overview".into() };
    show_main(&app, &tab).map_err(|e| e.to_string())
}

/// Top processes for the CPU ("cpu") or Memory ("mem") panel.
#[tauri::command]
async fn top_processes(state: State<'_, AppState>, by: String) -> Result<Vec<stats::Proc>, String> {
    Ok(state.sampler.lock().unwrap().top(&by, 5))
}

/// Network panel details: connectivity checks (ms, null = failed), latency, jitter, DNS, MAC and
/// the totals since the last reset.
#[tauri::command]
async fn net_details(state: State<'_, AppState>) -> Result<Value, String> {
    *state.net_wanted.lock().unwrap() = Some(std::time::Instant::now());
    let s = state.last_stats.lock().unwrap().clone();
    let base = *state.net_base.lock().unwrap();
    let (latency, jitter) = state.connectivity.lock().unwrap().latency();
    let checks: Vec<Option<f32>> = state.connectivity.lock().unwrap().checks.iter().copied().collect();
    let mac = sysinfo::Networks::new_with_refreshed_list().iter().find(|(n, _)| **n == s.net_iface).map(|(_, d)| d.mac_address().to_string()).unwrap_or_default();
    Ok(serde_json::json!({
        "checks": checks, "latency": latency, "jitter": jitter, "dns": net::dns(), "mac": mac,
        "total_down": s.net_total_down.saturating_sub(base.0), "total_up": s.net_total_up.saturating_sub(base.1), "reset": base != (0, 0),
    }))
}

/// Starts the network totals from zero now.
#[tauri::command]
async fn reset_net_totals(state: State<'_, AppState>) -> Result<(), String> {
    let s = state.last_stats.lock().unwrap().clone();
    *state.net_base.lock().unwrap() = (s.net_total_down, s.net_total_up);
    Ok(())
}

/// Apps using the network now (macOS), busiest first.
#[tauri::command]
async fn net_processes(app: AppHandle) -> Result<Vec<net::NetProc>, String> {
    tokio::task::spawn_blocking(move || app.state::<AppState>().net_apps.lock().unwrap().top(6)).await.map_err(|e| e.to_string())
}

/// This connection's public address, country and provider (ipinfo.io), asked only while the
/// Network panel is open, at most every 30 minutes unless refreshed.
#[tauri::command]
async fn public_ip(state: State<'_, AppState>, refresh: bool) -> Result<Value, String> {
    if let Some((t, v)) = state.public_ip.lock().unwrap().clone() {
        if !refresh && t.elapsed() < Duration::from_secs(1800) {
            return Ok(v);
        }
    }
    let v: Value = state.http.get("https://ipinfo.io/json").send().await.map_err(|e| e.to_string())?.json().await.map_err(|e| e.to_string())?;
    let v = serde_json::json!({ "ip": v["ip"], "country": v["country"], "city": v["city"], "org": v["org"] });
    *state.public_ip.lock().unwrap() = Some((std::time::Instant::now(), v.clone()));
    Ok(v)
}

/// Recent readings for a panel's graph.
#[tauri::command]
async fn stats_history(state: State<'_, AppState>) -> Result<Vec<stats::Point>, String> {
    Ok(state.history.lock().unwrap().iter().cloned().collect())
}

/// The panel to show when the popover opens ("all", or one module such as "net").
#[tauri::command]
async fn current_panel(state: State<'_, AppState>) -> Result<String, String> {
    Ok(state.panel.lock().unwrap().clone())
}

/// Popover height per panel: the full summary is tall, a module's panel shorter.
fn panel_height(panel: &str) -> f64 {
    match panel {
        "all" | "net" => 620.0,
        "agent" => 600.0,
        "tokens" => 520.0,
        "mem" => 460.0,
        "clock" => 430.0,
        "disk" => 360.0,
        "battery" => 340.0,
        _ => 440.0, // cpu, temp
    }
}

/// The popover's window, created when first needed. It is closed (its web view with it) once it
/// has been hidden for 2 minutes, so with every window shut no web view runs at all.
fn popover(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(w) = app.get_webview_window("popover") {
        return Some(w);
    }
    use tauri::utils::config::WindowEffectsConfig;
    use tauri::window::{Effect, EffectState};
    let w = WebviewWindowBuilder::new(app, "popover", WebviewUrl::App("index.html".into()))
        .inner_size(340.0, 560.0)
        .visible(false)
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .shadow(true)
        .effects(WindowEffectsConfig { effects: vec![Effect::Popover, Effect::Mica], state: Some(EffectState::FollowsWindowActiveState), radius: Some(10.0), color: None, ..Default::default() })
        .build()
        .ok()?;
    #[cfg(target_os = "macos")]
    float_everywhere(&w, true);
    // The popover closes when it loses focus, like a system popover.
    let w2 = w.clone();
    w.on_window_event(move |e| {
        if let WindowEvent::Focused(false) = e {
            let _ = w2.hide();
            let w3 = w2.clone();
            let hidden_at = now_ms();
            *w2.app_handle().state::<AppState>().popover_hidden.lock().unwrap() = hidden_at;
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_secs(120)).await;
                let still = *w3.app_handle().state::<AppState>().popover_hidden.lock().unwrap() == hidden_at;
                if still && !w3.is_visible().unwrap_or(true) {
                    close_floating(&w3);
                }
            });
        }
    });
    Some(w)
}

fn toggle_popover(app: &AppHandle, panel: &str) {
    let Some(w) = popover(app) else { return };
    let state = app.state::<AppState>();
    let same = *state.panel.lock().unwrap() == panel;
    if w.is_visible().unwrap_or(false) && same {
        let _ = w.hide();
    } else {
        *state.activity_seen.lock().unwrap() = now_ms();
        *state.popover_hidden.lock().unwrap() = 0;
        *state.panel.lock().unwrap() = panel.to_string();
        let _ = w.emit("dt:panel", panel.to_string());
        let _ = w.set_size(tauri::LogicalSize::new(340.0, panel_height(panel)));
        let _ = w.move_window(Position::TrayCenter);
        let _ = w.show();
        // macOS: the panel takes focus itself; activating the app would leave the full-screen space.
        #[cfg(not(target_os = "macos"))]
        let _ = w.set_focus();
    }
}

pub fn run() {
    // macOS puts a gap (about 16 pt) between menu-bar items, read when an app starts. DeviceTally
    // sets its own copy to 0, so its items sit together (the Spacing setting adds room); other
    // apps' items keep the Mac-wide value.
    #[cfg(target_os = "macos")]
    {
        let d = objc2_foundation::NSUserDefaults::standardUserDefaults();
        d.setInteger_forKey(0, &objc2_foundation::NSString::from_str("NSStatusItemSpacing"));
        d.setInteger_forKey(2, &objc2_foundation::NSString::from_str("NSStatusItemSelectionPadding"));
    }
    tauri::Builder::default()
        // One DeviceTally at a time: opening it again (Finder, Spotlight, login) shows the running one.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = show_main(app, "agents");
        }))
        .plugin(tauri_plugin_positioner::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![status, get_shell_hook, set_shell_hook, sign_in, sign_out, summary, add_this_device, connect_with_code, setup_local, api, save_export, create_admin, create_server, update_server, delete_server, bundled_server_version, disconnect_this_computer, servers, switch_server, get_menubar, set_menubar, set_dock, get_dock, set_menubar_live, menubar_preview, menubar_dark, local_build, system_stats, stats_history, current_panel, top_processes, net_details, reset_net_totals, net_processes, public_ip, open_tab, activity, agent_history, test_alert, open_notification_settings, card_action, show_notice, debug_note, card_update, get_auto_update, set_auto_update, update_available, update::restart_updated, get_modules, set_modules, get_alerts, set_alerts, get_channels, set_channels, test_channel, set_phone_approve, set_telegram_reply, tell_agent, telegram_chats, telegram_status, set_approve_here, get_notice_place, set_notice_place, get_notch_hover, set_notch_hover, glance_hide, approve::card_answer, set_limits_feed, limits_feed, plan_limits, recent_projects, agent_timeline, my_audit, request_action, agent_detail, agent_context, self_usage, tracking_status, away_recap, dismiss_recap, focus_agent, access::access_status, access::access_follow_spaces, access::access_open, permission_stats, permission_rule, quality_drift, preview_sound, list_sounds, storage_scan, storage_history, open_full_disk_access, reveal_path, trash_path, lock_status, lock_computer, unlock_computer, open_dashboard, open_settings, quit])
        .setup(|app| {
            let handle = app.handle().clone();
            let first_start = !config_path(&handle).exists(); // before the line below writes it
            let cfg = load_config(&handle);
            // A menu-bar utility: no Dock icon or app switcher entry, unless asked for.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(if cfg.show_in_dock { tauri::ActivationPolicy::Regular } else { tauri::ActivationPolicy::Accessory });
            app.manage(AppState {
                config: Mutex::new(cfg.clone()),
                http: reqwest::Client::builder().timeout(Duration::from_secs(15)).dns_resolver(std::sync::Arc::new(netx::Resolver)).build()?,
                token: Mutex::new(Some(read_session(&handle, &cfg.server))),
                agent: Mutex::new(read_agent()),
                sampler: Mutex::new(stats::Sampler::new()),
                last_stats: Mutex::new(stats::Stats::default()),
                tokens_today: Mutex::new(None),
                activity_seen: Mutex::new(now_ms()),
                seen_sessions: Mutex::new(None),
                disk_alerted: Mutex::new(0),
                device_alerted: Mutex::new(None),
                agent_now: Mutex::new((menubar::Agent::Idle, 0)),
                temp: Mutex::new(None),
                card_id: std::sync::atomic::AtomicI64::new(0),
                last_sample: Mutex::new(None),
                tray_items: Mutex::new(vec![]),
                agent_log: Mutex::new(std::fs::read(agent_dir().join("app-agent-history.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()),
                update_error: Mutex::new(None),
                updating: Default::default(),
                battery_change: Mutex::new((None, None)),
                battery_moving: Default::default(),
                ring_key: Mutex::new(None),
                connectivity: Mutex::new(Default::default()),
                net_apps: Mutex::new(Default::default()),
                net_base: Mutex::new((0, 0)),
                public_ip: Mutex::new(None),
                net_wanted: Mutex::new(None),
                item_icons: Mutex::new(Default::default()),
                timeline: Mutex::new(std::fs::read(agent_dir().join("app-agent-timeline.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()),
                said: Mutex::new(Default::default()),
                away: Default::default(),
                idle_known: std::sync::atomic::AtomicBool::new(true),
                watch_tick: Default::default(),
                receipt_due: Default::default(),
                away_since: Mutex::new(None),
                phone_held: Mutex::new(vec![]),
                listener: Mutex::new(None),
                recap: Mutex::new(None),
                limits: Mutex::new(None),
                popover_hidden: Mutex::new(0),
                asks: Default::default(),
                panel: Mutex::new("all".into()),
                history: Mutex::new(Default::default()),
            });

            let open = MenuItem::with_id(app, "dashboard", "Open DeviceTally", true, None::<&str>)?;
            let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit DeviceTally", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &settings, &PredefinedMenuItem::separator(app)?, &quit])?;

            // macOS: a monochrome template icon the menu bar tints for light/dark (native look).
            // Windows/Linux: the coloured app icon, since a black one vanishes on dark taskbars.
            #[cfg(target_os = "macos")]
            let (icon, template) = (tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?, true);
            #[cfg(not(target_os = "macos"))]
            let (icon, template) = (app.default_window_icon().unwrap().clone(), false);
            TrayIconBuilder::with_id(TRAY_ID)
                .icon(icon)
                .icon_as_template(template)
                .tooltip("DeviceTally")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        toggle_popover(tray.app_handle(), "all");
                    }
                })
                .on_menu_event(on_tray_menu)
                .build(app)?;

            #[cfg(target_os = "macos")]
            if let Some(mtm) = objc2_foundation::MainThreadMarker::new() {
                notify::setup(mtm);
            }
            // First run: no server yet, so open the window to set up or sign in. A computer set
            // up as "Just this computer" never has one: there only the app's very first start
            // opens the window (it came up at every login, and would after every update that
            // installs itself).
            if cfg.server.is_empty() && read_agent().is_none() {
                if !agent_dir().join("local").exists() {
                    let _ = show_main_settings(&handle);
                } else if first_start {
                    let _ = show_main(&handle, "agents"); // set up from the terminal before the app came
                }
            }

            // Support check: DEVICETALLY_NOTIFY_SELFTEST=1 sends one test notification at start.
            if std::env::var("DEVICETALLY_NOTIFY_SELFTEST").is_ok() {
                #[cfg(target_os = "macos")]
                notify_mac(&handle, "DeviceTally test", "Notifications work (self-test)", Some("Glass"), "", "", |r| eprintln!("selftest notification: {r}"));
            }
            // Support check: DEVICETALLY_MENUBAR_SELFTEST=1 adds and removes menu-bar items 40 times
            // from other threads (as Settings does) and reports whether the app stayed responsive.
            if std::env::var("DEVICETALLY_MENUBAR_SELFTEST").is_ok() {
                let h3 = handle.clone();
                tauri::async_runtime::spawn(async move {
                    let st = h3.state::<AppState>();
                    let orig = st.config.lock().unwrap().menubar.clone();
                    let sets: [&[&str]; 4] = [&["agent", "net", "temp"], &["agent"], &["cpu", "mem", "disk", "clock"], &["net", "agent"]];
                    let jobs: Vec<_> = (0..40).map(|i| { let h = h3.clone(); let items: Vec<String> = sets[i % 4].iter().map(|x| x.to_string()).collect(); let mut c = orig.clone(); c.items = items; c.combined = i % 7 == 0;
                        tauri::async_runtime::spawn(async move { h.state::<AppState>().config.lock().unwrap().menubar = c; draw_menubar(&h); }) }).collect();
                    for j in jobs { let _ = j.await; }
                    st.config.lock().unwrap().menubar = orig;
                    draw_menubar(&h3);
                    let (tx, rx) = std::sync::mpsc::channel();
                    let _ = h3.run_on_main_thread(move || { let _ = tx.send(()); });
                    eprintln!("selftest menubar: {}", if rx.recv_timeout(Duration::from_secs(5)).is_ok() { "responsive" } else { "FROZE" });
                });
            }
            // Support check: DEVICETALLY_POPOVER_SELFTEST=1 opens, hides and closes a menu-bar panel three
            // times, then quits with one still around (closing it ended the app, 2.0 to 2.2.0).
            if std::env::var("DEVICETALLY_POPOVER_SELFTEST").is_ok() {
                let h5 = handle.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(2)).await;
                    for round in 0..4 {
                        let h = h5.clone();
                        let _ = h5.run_on_main_thread(move || {
                            if let Some(w) = popover(&h) {
                                let _ = w.show();
                            }
                        });
                        tokio::time::sleep(Duration::from_secs(2)).await;
                        let Some(w) = h5.get_webview_window("popover") else { return eprintln!("selftest popover: FAILED (no popover)") };
                        let _ = w.hide();
                        if round < 3 {
                            close_floating(&w);
                            tokio::time::sleep(Duration::from_secs(1)).await;
                            if h5.get_webview_window("popover").is_some() {
                                return eprintln!("selftest popover: FAILED (still there after close)");
                            }
                        }
                    }
                    eprintln!("selftest popover: ok, quitting with one hidden");
                    h5.exit(0);
                });
            }
            approve::listen(handle.clone());
            #[cfg(target_os = "macos")]
            watch_notch(handle.clone());
            // Support check: a sample notice a few seconds after start.
            if std::env::var("DEVICETALLY_NOTCH_DEBUG").is_ok() {
                let h = handle.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(4)).await;
                    show_card_as(&h, "devicetally finished", "A sample notice · took 12 min", "", 5);
                });
            }
            // Support check (DEVICETALLY_JUMP_SELFTEST, with DEVICETALLY_NOTCH_DEBUG): what the notch's
            // Go button does, by itself, 8 s after start.
            #[cfg(target_os = "macos")]
            if std::env::var("DEVICETALLY_JUMP_SELFTEST").is_ok() {
                let handle = handle.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(8)).await;
                    let (title, rows, _) = glance(now_ms());
                    eprintln!("jump selftest: the notch would say {title:?} / {rows}");
                    let session = serde_json::from_str::<Value>(&rows).ok().and_then(|v| v[0]["id"].as_str().map(String::from)).unwrap_or_default();
                    eprintln!("jump selftest: {:?}", focus_agent(handle.clone(), session).await);
                    tokio::time::sleep(Duration::from_secs(2)).await;
                    eprintln!("access selftest: {}", serde_json::to_string(&access::access_status(vec![]).await).unwrap_or_default());
                    for b in ["com.google.antigravity-ide", "com.google.Chrome", "com.apple.finder", "not.running.app"] {
                        eprintln!("jump selftest: {b} has a window on this screen: {:?}", app_on_screen(b));
                    }
                });
            }
            let local = !local_build_line(&handle).is_empty();
            std::thread::spawn(move || update_tracker(local));
            tauri::async_runtime::spawn(update::keep_up_to_date(handle.clone()));
            // `npm run try` (local testing): open the main window right away, so it's clear the app is up.
            if std::env::var("DEVICETALLY_OPEN_WINDOW").is_ok() {
                let _ = show_main(&handle, "agents");
            }
            // Connectivity checks every 2 s while the Network panel was looked at in the last 15 s (one
            // small connection to 1.1.1.1, like Stats). Only the panel shows them; checking all day
            // for the menu-bar item kept Wi-Fi from resting.
            let h4 = handle.clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    tokio::time::sleep(Duration::from_secs(2)).await;
                    let st = h4.state::<AppState>();
                    let looked = st.net_wanted.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_secs(15));
                    if looked {
                        let r = tokio::task::spawn_blocking(net::probe).await.ok().flatten();
                        st.connectivity.lock().unwrap().push(r);
                    }
                }
            });
            // Today's tokens every 5 minutes; the menu-bar item (network, CPU, clock…) every 2 seconds.
            let h2 = handle.clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    let m = handle.state::<AppState>().config.lock().unwrap().modules;
                    if m.usage {
                        refresh_tray(&handle).await;
                    }
                    heartbeat(&handle).await;
                    if m.storage {
                        disk_check(&handle);
                        storage_sample().await;
                    }
                    if m.devices {
                        device_check(&handle).await;
                    }
                    tokio::time::sleep(Duration::from_secs(300)).await;
                }
            });
            tauri::async_runtime::spawn(async move {
                let mut last_tick = std::time::Instant::now();
                loop {
                    let fast = h2.state::<AppState>().battery_moving.load(std::sync::atomic::Ordering::Relaxed);
                    // Every 2 s (faster only while the charger animation plays). With the display
                    // off nobody sees the menu bar: every 10 s then, which still notices an agent
                    // that finished or needs you (the phone hears of it) at a fifth of the work.
                    // Measured on 2.4.1: the same 2% of a core day and night, on a Mac whose
                    // display was off 17 hours of 25.
                    // On battery: every 5 s. Each new picture for a menu-bar item costs about 25 ms
                    // of work in AppKit (macOS 27 redraws the item's copies for the other menu
                    // bars and hands them to the menu bar's own process), and a live network, CPU
                    // or clock item has a new picture at every tick: 2% of a core at 2 s, measured
                    // on 2.4.1 and again on 2.5; under 1% at 5 s. On the charger it stays at 2 s.
                    // An agent that finishes or needs you is noticed within the same time.
                    let on_battery = {
                        let state = h2.state::<AppState>();
                        let s = state.last_stats.lock().unwrap();
                        s.battery.is_some() && !s.charging
                    };
                    // Support check: DEVICETALLY_TICK_MS sets it, to measure what a tick costs.
                    let forced = std::env::var("DEVICETALLY_TICK_MS").ok().and_then(|v| v.parse::<u64>().ok());
                    tokio::time::sleep(Duration::from_millis(if fast { FRAME_MS } else if let Some(ms) = forced { ms.max(500) } else if display_asleep() { 10_000 } else if on_battery { 5000 } else { 2000 })).await;
                    draw_menubar(&h2);
                    if last_tick.elapsed() >= Duration::from_secs(10) {
                        last_tick = std::time::Instant::now();
                        alert_tick(&h2, &activity::read(&agent_dir().join("activity")));
                        #[cfg(target_os = "macos")]
                        place_notch(&h2);
                    }
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running DeviceTally")
        .run(|app, e| {
            // A menu-bar app keeps running with no window open (the popover and cards are closed
            // when hidden). Quit and restarts ask with an exit code and still go through.
            if let tauri::RunEvent::ExitRequested { code: None, api, .. } = &e {
                api.prevent_exit();
            }
            if let tauri::RunEvent::Exit = e {
                let _ = std::fs::remove_file(agent_dir().join("away"));
                approve::forget();
                // Quitting destroys a popover that is still around.
                #[cfg(target_os = "macos")]
                for w in ["popover", "card"].iter().filter_map(|l| app.get_webview_window(l)) {
                    unfloat(&w);
                }
                #[cfg(target_os = "macos")]
                update::on_exit();
            }
            // Clicking DeviceTally in the Dock (or opening it again from Finder) opens its window.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = e {
                // The Dock icon is the way back to the window's own Space: as it was left, not on Agents.
                match app.get_webview_window("main") {
                    Some(w) => {
                        let _ = w.unminimize();
                        let _ = w.show();
                        let _ = w.set_focus();
                    }
                    None => {
                        let _ = show_main(app, "agents");
                    }
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = app;
        });
}

#[cfg(test)]
mod tests {

    #[test]
    fn tray_badge_draws_a_dot_or_a_ring_in_the_corner() {
        let (w, h) = (32u32, 32u32);
        let base = vec![10u8; (w * h * 4) as usize];
        let at = |px: &[u8], x: u32, y: u32| px[((y * w + x) * 4) as usize..((y * w + x) * 4 + 4) as usize].to_vec();
        let r = 32.0 * 0.24;
        let c = (32.0 - r * 1.25) as u32;
        let dot = super::badge(&base, w, h, [255, 69, 58], true);
        assert_eq!(at(&dot, c, c), vec![255, 69, 58, 255], "filled: colour in the middle");
        let ring = super::badge(&base, w, h, [255, 159, 10], false);
        assert_eq!(at(&ring, c, c), vec![255, 255, 255, 255], "ring: white in the middle");
        assert_eq!(at(&ring, 0, 0), vec![10, 10, 10, 10], "the rest of the icon is untouched");
    }

    #[test]
    fn device_alerts_cover_blocks_and_recent_events() {
        use super::device_alerts;
        let now = 100_000_000;
        let devices = serde_json::json!([
            { "id": "a", "name": "Dibbya", "revoked_at": null, "health": { "server_blocked": true, "hooks": "user", "events": [
                { "at": now - 1000, "kind": "hosts", "text": "Hosts file edited" },
                { "at": now - 2000, "kind": "silent", "text": "Couldn't reach the server for 1h: no internet connection" },
                { "at": now - 90_000_000, "kind": "hooks", "text": "old" } ] } },
            { "id": "b", "name": "Old", "revoked_at": 5, "health": { "server_blocked": true } },
            { "id": "c", "name": "Riya", "revoked_at": null, "health": null }
        ]);
        let keys: Vec<String> = device_alerts(&devices, now).into_iter().map(|(k, ..)| k).collect();
        assert_eq!(keys, vec!["a:blocked".to_string(), format!("a:ev:{}:hosts", now - 1000)]);
    }

    #[test]
    fn computers_behind_are_asked_once_and_ask_mode_is_left_alone() {
        use super::level_plan;
        let devices = serde_json::json!([
            { "id": "me", "revoked_at": null, "health": { "app": "2.5.0" } },   // this one, its report not yet renewed
            { "id": "old", "revoked_at": null, "health": { "app": "2.4.1" } },
            { "id": "older", "revoked_at": null, "health": { "app": "1.5.0" } },
            { "id": "asks", "revoked_at": null, "health": { "app": "2.4.1" } },
            { "id": "same", "revoked_at": null, "health": { "app": "2.6.0" } },
            { "id": "gone", "revoked_at": 5, "health": { "app": "1.0.0" } },
            { "id": "unknown", "revoked_at": null, "health": null }
        ]);
        let settings = serde_json::json!([
            { "scope": "global", "scope_id": "", "json": "{\"tools\":[\"codex\"]}" },
            { "scope": "device", "scope_id": "old", "json": "{\"app_updates\":\"auto\",\"update_now\":7,\"allowed_projects\":[\"p\"]}" },
            { "scope": "device", "scope_id": "asks", "json": "{\"app_updates\":\"ask\"}" }
        ]);
        let ids = |asks: &[(String, serde_json::Value)]| asks.iter().map(|(id, _)| id.clone()).collect::<Vec<_>>();
        let (asks, ahead) = level_plan("2.6.0", "me", &devices, &settings, 99);
        assert_eq!(ahead, None);
        assert_eq!(ids(&asks), ["old", "older"]);
        // Its own row is kept, with the request added.
        assert_eq!(asks[0].1, serde_json::json!({ "app_updates": "auto", "update_now": 99, "allowed_projects": ["p"], "update_for": "2.6.0" }));
        assert_eq!(asks[1].1, serde_json::json!({ "update_now": 99, "update_for": "2.6.0" }));
        // Asked for this version already, or for a newer one by another admin computer: not again.
        // Asked for an older one: again.
        let asked = serde_json::json!([{ "scope": "device", "scope_id": "old", "json": "{\"update_now\":99,\"update_for\":\"2.6.0\"}" }, { "scope": "device", "scope_id": "older", "json": { "update_for": "2.7.0" } }, { "scope": "device", "scope_id": "asks", "json": { "update_for": "2.5.1" } }]);
        assert_eq!(ids(&level_plan("2.6.0", "me", &devices, &asked, 100).0), ["asks"]);
        // "Ask the user" for every computer: nobody is asked, unless a computer's own row says automatic.
        let all_ask = serde_json::json!([{ "scope": "global", "scope_id": "", "json": "{\"app_updates\":\"ask\"}" }, { "scope": "device", "scope_id": "older", "json": "{\"app_updates\":\"auto\"}" }]);
        assert_eq!(ids(&level_plan("2.6.0", "me", &devices, &all_ask, 1).0), ["older"]);
        // A computer ahead of this one: nothing is asked of it, and this one learns which version to look for.
        let (asks, ahead) = level_plan("2.5.1", "me", &devices, &serde_json::json!([]), 1);
        assert_eq!(ahead.as_deref(), Some("2.6.0"));
        assert_eq!(ids(&asks), ["old", "older", "asks"]);
        assert_eq!(level_plan("not a version", "me", &devices, &settings, 1), (vec![], None));
    }

    #[test]
    fn modules_hide_their_menu_bar_items() {
        use super::{Config, Modules};
        let light = Modules { usage: false, system: false, storage: false, devices: false };
        assert!(light.shows("agent"));
        assert!(!light.shows("tokens") && !light.shows("cpu") && !light.shows("clock"));
        assert!(Modules::default().shows("tokens") && Modules::default().shows("net"));
        // Settings saved before 1.11 have no modules: everything stays on.
        let c: Config = serde_json::from_str(r#"{"server":""}"#).unwrap();
        assert_eq!(c.modules, Modules::default());
    }

    #[test]
    fn update_policy_device_beats_global() {
        let cfg = serde_json::json!({ "device_id": "d1", "settings": [
            { "scope": "global", "scope_id": "", "json": { "app_updates": "auto" } },
            { "scope": "device", "scope_id": "d2", "json": { "app_updates": "ask", "update_now": 5 } },
        ] });
        assert_eq!(super::policy_of(&cfg), Some(("auto".into(), 0)), "global applies; another device's row doesn't");
        let cfg = serde_json::json!({ "device_id": "d2", "settings": cfg["settings"] });
        assert_eq!(super::policy_of(&cfg), Some(("ask".into(), 5)), "the device's own choice and update-now");
        assert_eq!(super::policy_of(&serde_json::json!({ "device_id": "d2", "settings": [] })), Some(("auto".into(), 0)), "default: automatic");
        // An answer without settings is not the admin's word: the last one known stays.
        assert_eq!(super::policy_of(&serde_json::json!({ "error": "db_limit" })), None);
        assert_eq!(super::policy_of(&serde_json::json!({})), None);
    }

    #[test]
    fn export_file_dates() {
        assert_eq!(super::ymd(0), "1970-01-01");
        assert_eq!(super::ymd(20_729), "2026-10-03");
        assert_eq!(super::ymd(11_016), "2000-02-29");
    }

    #[test]
    fn menu_bar_numbers_are_short() {
        use super::fmt_short;
        assert_eq!(fmt_short(150_660_000.0), "151M");
        assert_eq!(fmt_short(1_726_320.0), "1.7M");
        assert_eq!(fmt_short(2_000_000.0), "2M");
        assert_eq!(fmt_short(12_400.0), "12K");
        assert_eq!(fmt_short(950.0), "950");
        assert_eq!(fmt_short(0.0), "0");
    }

}

#[cfg(test)]
mod jump_tests {
    #[test]
    fn the_window_that_has_the_session() {
        let open = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        let f = super::window_folder;
        // A session in a subfolder of the project a window shows: that window, not a new one.
        assert_eq!(f("/p/shop/api", "/p/shop", &open(&["/p/shop", "/p/blog"])), "/p/shop");
        // Its own window when there is one, even inside another window's folder.
        assert_eq!(f("/p/shop/api", "/p/shop", &open(&["/p", "/p/shop/api/"])), "/p/shop/api");
        // No window known for it (the extension isn't there): the project's folder, not the subfolder.
        assert_eq!(f("/p/shop/api", "/p/shop", &open(&["/p/shopping", "/p/blog"])), "/p/shop");
        assert_eq!(f("/p/shop", "/p/shop", &[]), "/p/shop");
        // From an older tracker (no project folder known), or a root that isn't above it: the start folder.
        assert_eq!(f("/p/shop/api", "", &[]), "/p/shop/api");
        assert_eq!(f("/p/shop/api", "/q/other", &[]), "/p/shop/api");
    }

    #[test]
    fn the_notch_lists_every_agent_with_the_ones_that_need_you_first() {
        let s = |id: &str, state: &str, project: &str, since: i64| crate::activity::Session { id: id.into(), state: state.into(), project: project.into(), since, ..Default::default() };
        let now = 100 * 3600_000;
        let none = std::collections::BTreeMap::new();
        let (title, rows, n) = super::glance_of(vec![s("a", "done", "blog", now - 60_000), s("b", "working", "shop", now - 120_000), s("c", "waiting", "api", now - 600_000), s("old", "done", "gone", now - 2 * 3600_000)], now, &none);
        let rows: serde_json::Value = serde_json::from_str(&rows).unwrap();
        assert_eq!((title.as_str(), n), ("1 working · 1 waiting for you", 3));
        assert_eq!(rows.as_array().unwrap().iter().map(|r| (r["id"].as_str().unwrap(), r["project"].as_str().unwrap())).collect::<Vec<_>>(), vec![("c", "api"), ("b", "shop"), ("a", "blog")]);
        assert_eq!(super::glance_of(vec![], now, &none), ("No agents running".to_string(), "[]".to_string(), 0));
        // More agents than the four rows: a last row says how many are not listed.
        let many = (0..6).map(|i| s(&format!("s{i}"), "working", "p", now - i * 1000)).collect();
        let (_, rows, n) = super::glance_of(many, now, &none);
        let rows: serde_json::Value = serde_json::from_str(&rows).unwrap();
        assert_eq!(n, 5);
        assert_eq!((rows[4]["state"].as_str().unwrap(), rows[4]["project"].as_str().unwrap()), ("more", "2 more"));
        // Three working and three finished: the finished ones are one row, with Clear.
        let mixed = || vec![s("w1", "working", "a", now - 1000), s("w2", "working", "b", now - 2000), s("w3", "waiting", "c", now - 3000), s("d1", "done", "d", now - 4000), s("d2", "done", "e", now - 5000), s("d3", "done", "f", now - 6000)];
        let (_, rows, n) = super::glance_of(mixed(), now, &none);
        let rows: serde_json::Value = serde_json::from_str(&rows).unwrap();
        assert_eq!(n, 4);
        assert_eq!(rows.as_array().unwrap().iter().map(|r| r["state"].as_str().unwrap()).collect::<Vec<_>>(), ["waiting", "working", "working", "done_all"]);
        assert_eq!(rows[3]["project"], "3 done");
        // Hidden rows stay off while their state is the same; one that changed comes back.
        let hidden: std::collections::BTreeMap<String, i64> = [("d1".to_string(), now - 4000), ("d2".to_string(), now - 5000), ("d3".to_string(), now - 6000), ("w1".to_string(), now - 99)].into();
        let (_, rows, n) = super::glance_of(mixed(), now, &hidden);
        let rows: serde_json::Value = serde_json::from_str(&rows).unwrap();
        assert_eq!(n, 3);
        assert_eq!(rows.as_array().unwrap().iter().map(|r| r["id"].as_str().unwrap()).collect::<Vec<_>>(), ["w3", "w1", "w2"]);
    }

    #[test]
    fn a_permission_prompt_gets_room_for_its_whole_command() {
        let h = |body: &str| super::island_height("approve:1", body);
        // Short: beside the buttons, as any notice.
        assert_eq!((super::ask_lines("npm test"), h("npm test")), (0, 60.0));
        // Longer: below the buttons, on as many lines as it wraps to (58 cells a line), four at
        // most (the page cuts it there with "…", and the rest is in the hover text).
        assert_eq!((super::ask_lines(&"x".repeat(31)), h(&"x".repeat(31))), (1, 90.0));
        assert_eq!((super::ask_lines(&"x".repeat(150)), h(&"x".repeat(150))), (3, 122.0));
        assert_eq!(super::ask_lines(&"x".repeat(300)), 4);
        // It wraps at spaces, so long words need more lines than the count of characters says:
        // 100 characters that fit two full lines take three.
        let long = "cd x && kubectl apply -f deployments/payments-service/overlays/production/kustomization.yaml --prune";
        assert_eq!((long.len(), super::ask_lines(long)), (100, 3));
        assert_eq!(super::ask_lines("npm run build && npm test -- --watch=false && echo done-with-it"), 2);
        // Counted in cells, not bytes: 15 two-cell characters are short, 16 are not.
        assert_eq!((super::ask_lines(&"é".repeat(15)), super::ask_lines(&"日".repeat(16))), (0, 1));
        // Other kinds: one notice, or a row per agent.
        assert_eq!(super::island_height("agent:s", &"x".repeat(200)), 60.0);
        assert_eq!(super::island_height("glance:3", ""), 16.0 + 34.0 * 3.0);
    }

    #[test]
    fn a_command_notice_is_not_shown_over_its_own_terminal_or_in_quiet_hours() {
        assert!(super::notice_wanted(false, "", "com.apple.Terminal"), "typed by hand: always");
        assert!(super::notice_wanted(false, "com.apple.Terminal", "com.google.Chrome"));
        assert!(!super::notice_wanted(false, "com.apple.Terminal", "com.apple.Terminal"));
        assert!(!super::notice_wanted(true, "", ""));
    }

    #[test]
    fn a_pill_is_not_a_notch() {
        // The hardware island's gap (about 59 to 70 pt of 1512) against the notches'.
        for pill in [59.0, 64.0, 70.0] {
            assert!(super::island_gap(pill, 1512.0), "{pill}");
        }
        for (notch, screen) in [(179.0, 1470.0), (190.0, 1512.0), (200.0, 1728.0), (0.0, 1470.0), (12.0, 1470.0)] {
            assert!(!super::island_gap(notch, screen), "{notch} of {screen}");
        }
        // A scaled resolution changes the points, not what it is: a notch at "Larger Text"
        // (179 of 1470 becomes about 125 of 1024) is still a notch, a pill at "More Space" still a pill.
        assert!(!super::island_gap(125.0, 1024.0));
        assert!(super::island_gap(64.0 * 1800.0 / 1512.0, 1800.0));
    }

    #[test]
    fn editors_get_the_folder_and_terminals_do_not() {
        for editor in ["com.microsoft.VSCode", "com.google.antigravity-ide", "com.todesktop.230313mzl4w4u92", "dev.zed.Zed", "com.jetbrains.intellij", "dev.kiro.desktop", "an.editor.from.next.year"] {
            assert!(super::opens_folder(editor), "{editor}");
        }
        for plain in ["com.apple.Terminal", "com.googlecode.iterm2", "com.mitchellh.ghostty", "dev.warp.Warp-Stable", "com.anthropic.claudefordesktop"] {
            assert!(!super::opens_folder(plain), "{plain}");
        }
    }
}

#[cfg(test)]
mod tracker_tests {
    use super::tracker_goes_in;

    #[test]
    fn a_release_puts_its_own_tracker_in() {
        let (same, other) = (|| true, || false);
        // An older one is replaced, a newer one stays, one that doesn't say its version is replaced.
        assert!(tracker_goes_in(Some(&[2, 6, 0]), &[2, 7, 0], same));
        assert!(!tracker_goes_in(Some(&[2, 8, 0]), &[2, 7, 0], other));
        assert!(tracker_goes_in(None, &[2, 7, 0], same));
        // The same version: on a Mac the release's signed copy replaces another build of it, once.
        assert!(!tracker_goes_in(Some(&[2, 7, 0]), &[2, 7, 0], same));
        assert_eq!(tracker_goes_in(Some(&[2, 7, 0]), &[2, 7, 0], other), cfg!(target_os = "macos"));
    }
}

#[cfg(test)]
mod tray_order_tests {
    use super::tray_reorder;

    #[test]
    fn items_that_landed_out_of_order_are_made_again_to_fit() {
        let v = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let (want, made) = (v(&["battery", "agent", "net"]), v(&["net", "agent", "battery"]));
        // In order (and not yet laid out, or two in one place): nothing to do.
        assert_eq!(tray_reorder(&want, &made, &[Some(10.0), Some(50.0), Some(90.0)]), None);
        assert_eq!(tray_reorder(&want, &made, &[Some(10.0), None, Some(90.0)]), None);
        assert_eq!(tray_reorder(&want, &made, &[Some(50.0), Some(50.0), Some(10.0)]), None);
        // The first made (net) landed on the left, the last (battery) on the right: the place of
        // the first made is the left one, so battery must be made first.
        assert_eq!(tray_reorder(&want, &made, &[Some(90.0), Some(50.0), Some(10.0)]), Some(v(&["battery", "agent", "net"])));
        // Only two swapped: the second made stands on the left, the third in the middle.
        assert_eq!(tray_reorder(&want, &made, &[Some(50.0), Some(10.0), Some(90.0)]), Some(v(&["net", "battery", "agent"])));
    }
}
