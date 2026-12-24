//! Approve here: answer Claude Code's permission prompts from a card, without going to the
//! terminal or the editor. The tracker's one blocking hook (`devicetally approve-hook`, on only
//! when the person turned this on) connects to the running app on this computer, and the app shows
//! a card with Allow and Deny. The card goes when the hook does: answered in the terminal first,
//! or no answer in two minutes, and then the terminal asks as usual.
//!
//! The same door takes `devicetally notify` (2.5): a title and a line for a notice about anything.

use crate::{agent_dir, show_card_with, AppState, Extra};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use tauri::{AppHandle, Manager};

/// One prompt waiting for an answer, and the hook's connection to answer on.
pub struct Ask {
    id: i64,
    title: String,
    body: String,
    /// The agent session that asks, for the card's "Go".
    session: String,
    conn: TcpStream,
}

/// Listens on this computer only. `app.json` tells the hook the port and a token made for this run
/// (readable by this user only), so another program can't put up cards.
pub fn listen(app: AppHandle) {
    let Ok(listener) = TcpListener::bind(("127.0.0.1", 0)) else { return };
    let Ok(port) = listener.local_addr().map(|a| a.port()) else { return };
    let mut raw = [0u8; 16];
    if getrandom::fill(&mut raw).is_err() {
        return;
    }
    let token: String = raw.iter().map(|b| format!("{b:02x}")).collect();
    let path = agent_dir().join("app.json");
    let _ = std::fs::create_dir_all(agent_dir());
    let tmp = path.with_extension("tmp");
    // "notify": this app takes `devicetally notify` (from 2.5). An app from before that takes any
    // line for a permission prompt, so the tracker looks for this first.
    if std::fs::write(&tmp, serde_json::json!({ "port": port, "token": token, "notify": true }).to_string()).is_err() {
        return;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
    }
    if std::fs::rename(&tmp, &path).is_err() {
        return;
    }
    std::thread::spawn(move || {
        for conn in listener.incoming().flatten() {
            let (app, token) = (app.clone(), token.clone());
            std::thread::spawn(move || serve(app, conn, &token));
        }
    });
}

/// The app is quitting: no port to ask.
pub fn forget() {
    let _ = std::fs::remove_file(agent_dir().join("app.json"));
}

fn serve(app: AppHandle, conn: TcpStream, token: &str) {
    let _ = conn.set_read_timeout(Some(std::time::Duration::from_secs(2)));
    let mut line = String::new();
    let Ok(mut reader) = conn.try_clone().map(|c| BufReader::new(c.take(64 * 1024))) else { return };
    if reader.read_line(&mut line).is_err() {
        return;
    }
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) else { return };
    if v["token"].as_str() != Some(token) {
        return;
    }
    // `devicetally notify`: a notice for anything (a build that finished, a script's own line),
    // shown where the others show. One line back says whether it was.
    if v["notify"].is_object() {
        let field = |k: &str, max: usize| v["notify"][k].as_str().unwrap_or_default().chars().take(max).collect::<String>();
        let shown = crate::notify_from_cli(&app, &field("title", 120), &field("body", 200), &field("what", 12), &field("front", 200));
        let mut conn = conn;
        let _ = writeln!(conn, "{}", serde_json::json!({ "shown": shown }));
        return;
    }
    let text = |k: &str| v[k].as_str().unwrap_or_default().chars().take(300).collect::<String>();
    let id = crate::now_ms() * 1000 + rand_tail();
    let ask = Ask { id, title: format!("{} wants to use {}", if text("project").is_empty() { "Claude".into() } else { text("project") }, text("tool")), body: text("detail"), session: text("session"), conn };
    let Ok(mut wait) = ask.conn.try_clone() else { return };
    app.state::<AppState>().asks.lock().unwrap().push(ask);
    show(&app);
    // Support check: DEVICETALLY_APPROVE_SELFTEST=allow|deny|terminal presses the card's button itself.
    if let Ok(answer) = std::env::var("DEVICETALLY_APPROVE_SELFTEST") {
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(1));
            card_answer(app, id, answer);
        });
    }
    // Until the hook goes (answered in the terminal, or it gave up): then the card goes too.
    let _ = wait.set_read_timeout(None);
    let mut end = [0u8; 1];
    let _ = wait.read(&mut end);
    let gone = {
        let state = app.state::<AppState>();
        let mut asks = state.asks.lock().unwrap();
        let before = asks.len();
        asks.retain(|a| a.id != id);
        asks.len() != before
    };
    if gone {
        show(&app);
    }
}

fn rand_tail() -> i64 {
    let mut b = [0u8; 2];
    let _ = getrandom::fill(&mut b);
    i64::from(u16::from_le_bytes(b) % 1000)
}

/// The card for the prompt that has waited longest, with how many other prompts and notices wait
/// behind it. With no prompt left: the newest notice that waited, or no card.
pub fn show(app: &AppHandle) {
    let first = {
        let state = app.state::<AppState>();
        let asks = state.asks.lock().unwrap();
        asks.first().map(|a| (a.id, a.title.clone(), a.body.clone(), a.session.clone(), asks.len() - 1))
    };
    match first {
        // Stays while the hook waits (it holds a request for half a day, and takes the card away
        // itself when it is answered elsewhere, time is up, or you left and the phone took over).
        Some((id, title, body, session, others)) => show_card_with(app, &title, &body, &format!("approve:{id}"), Extra { what: String::new(), more: others + crate::held(), session }, 43_300),
        None => {
            if !crate::show_held(app) {
                crate::close_card(app);
            }
        }
    }
}

/// Whether a prompt is waiting (its card stays; other cards wait for the next time).
pub fn waiting(app: &AppHandle) -> bool {
    !app.state::<AppState>().asks.lock().unwrap().is_empty()
}

/// The card's buttons: "allow", "deny", or "terminal" (no answer: the terminal asks as usual).
#[tauri::command]
pub fn card_answer(app: AppHandle, id: i64, answer: String) {
    let ask = {
        let state = app.state::<AppState>();
        let mut asks = state.asks.lock().unwrap();
        let at = asks.iter().position(|a| a.id == id);
        at.map(|i| asks.remove(i))
    };
    if let Some(mut ask) = ask {
        let _ = writeln!(ask.conn, "{}", serde_json::json!({ "answer": answer }));
        let _ = ask.conn.shutdown(std::net::Shutdown::Both);
    }
    show(&app);
}
