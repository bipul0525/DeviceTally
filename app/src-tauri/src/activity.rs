//! Agent status for the menu-bar dot (Claude Code, Codex): the agent's hooks write one small file per session
//! (working / waiting / done) under ~/.devicetally/activity; this reads them and picks what to show.

use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Default, Deserialize, Serialize, Clone, Debug, PartialEq)]
pub struct Session {
    pub state: String, // working | waiting | done
    pub since: i64,    // ms
    #[serde(default)]
    pub project: String,
    #[serde(default)]
    pub tool: String, // "" = Claude Code, "codex"
    #[serde(default)]
    pub started: i64, // ms, when the current task began (0 = unknown)
    #[serde(default)]
    pub id: String, // the file name: one per session
    #[serde(default)]
    pub prompt: String, // the start of the prompt being worked on
    #[serde(default)]
    pub transcript: String, // the session's transcript ("" = unknown, e.g. Codex)
    #[serde(default)]
    pub cwd: String, // the folder the session started in ("" = unknown)
    #[serde(default)]
    pub root: String, // the folder of its project: the repository `cwd` is in ("" = from an older tracker)
    #[serde(default)]
    pub app: String, // the app it runs in (macOS bundle identifier, else TERM_PROGRAM; "" = unknown)
    #[serde(default)]
    pub ended: bool, // closed after it was done: its ✓ still shows in the menu bar, but nobody is there
    #[serde(default)]
    pub seen: bool, // taken off the lists (×, or gone to when finished) until it does something new
}

impl Session {
    pub fn tool_name(&self) -> &'static str {
        if self.tool == "codex" { "Codex" } else { "Claude Code" }
    }
}

/// A banner or sound to give: a session just finished or started waiting for you.
#[derive(Debug, PartialEq, Default)]
pub struct Alert {
    pub waiting: bool,
    pub title: String,
    pub body: String,
    pub project: String,
    pub tool: String,
    pub prompt: String,
    pub secs: i64, // how long it took (done)
    pub id: String, // the session
}

/// A finished task, for the Agents panel's history.
#[derive(Debug, PartialEq, Clone, serde::Serialize, serde::Deserialize)]
pub struct Finished {
    pub at: i64,      // ms
    pub took: i64,    // ms, 0 = unknown
    pub project: String,
    pub tool: String, // "" = Claude Code
    pub prompt: String,
    #[serde(default)]
    pub id: String, // the session, to attach its receipt
    /// What the task took, read from the transcript once it rested (None: not read, or Codex).
    #[serde(default)]
    pub receipt: Option<Receipt>,
}

/// A finished task's receipt: what it touched and what it cost.
#[derive(Debug, PartialEq, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct Receipt {
    pub tool_calls: u32,
    pub files: u32,
    pub lines_added: u32,
    pub lines_removed: u32,
    pub cost_usd: f64,
    /// Files changed and not committed in the project when it finished (None: not a git folder).
    pub uncommitted: Option<u32>,
    /// Whether tests back the "done": "passed", "stale" (passed, then more edits), "failed",
    /// "none" (no test run in the task), or "" (unknown).
    pub tests: String,
    pub edits_after: u32,
    /// The agent's last sentence, for the briefing (shown on this computer only).
    pub said: String,
}

impl Receipt {
    /// What the tests say about this "done", in a few words ("" when there is nothing to say).
    pub fn proof(&self) -> String {
        match self.tests.as_str() {
            "passed" => "tests passed".into(),
            "failed" => "tests failed".into(),
            "stale" => format!("tests ran before {} more {}", self.edits_after.max(1), if self.edits_after == 1 { "edit" } else { "edits" }),
            _ => String::new(),
        }
    }

    /// From one session of `devicetally agents --detail --git --json`.
    pub fn of(session: &serde_json::Value) -> Option<Receipt> {
        let d = session.get("detail")?.as_object()?;
        let n = |k: &str| d.get(k).and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        let git = d.get("git").and_then(|g| g.as_object()); // inside detail, as the tracker writes it
        Some(Receipt {
            tool_calls: n("tool_calls"),
            files: d.get("files").and_then(|f| f.as_array()).map_or(0, |f| f.len() as u32),
            lines_added: n("lines_added"),
            lines_removed: n("lines_removed"),
            cost_usd: d.get("cost_usd").and_then(|v| v.as_f64()).unwrap_or(0.0),
            uncommitted: git.map(|g| (g.get("changed").and_then(|v| v.as_u64()).unwrap_or(0) + g.get("untracked").and_then(|v| v.as_u64()).unwrap_or(0)) as u32),
            tests: d.get("proof").and_then(|p| p["tests"].as_str()).unwrap_or_default().to_string(),
            edits_after: d.get("proof").and_then(|p| p["edits_after"].as_u64()).unwrap_or(0) as u32,
            said: d.get("said").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
        })
    }
}

/// One change of an agent's state, for the Agents timeline and "Your week".
#[derive(Debug, PartialEq, Clone, serde::Serialize, serde::Deserialize)]
pub struct Change {
    pub at: i64, // ms
    pub id: String,
    pub project: String,
    pub tool: String,
    pub state: String, // working | waiting | done | gone
}

/// The changes since `seen` (call before `alerts`, which updates it). Sessions that disappeared
/// (closed, or a stopped turn) end with "gone".
pub fn changes(seen: &Seen, sessions: &[Session], now: i64) -> Vec<Change> {
    let mut out: Vec<Change> = sessions
        .iter()
        .filter(|s| seen.get(&s.id) != Some(&(s.state.clone(), s.since)))
        .map(|s| Change { at: s.since.min(now), id: s.id.clone(), project: s.project.clone(), tool: s.tool.clone(), state: s.state.clone() })
        .collect();
    for (id, (state, _)) in seen {
        if state != "done" && state != "gone" && !sessions.iter().any(|s| &s.id == id) {
            out.push(Change { at: now, id: id.clone(), project: String::new(), tool: String::new(), state: "gone".into() });
        }
    }
    out
}

/// Each session's last (state, since), to notice changes between redraws.
pub type Seen = std::collections::HashMap<String, (String, i64)>;

/// Alerts for sessions that changed to done or waiting since `seen` (then updates it). The first call
/// (empty `seen`, `first`) only records, so starting the app doesn't replay old alerts. Done tasks
/// shorter than `min_ms` are skipped (quick back-and-forth needs no ping).
/// Every task that finished is also added to `log` (newest first), quick ones too.
pub fn alerts(seen: &mut Seen, first: bool, sessions: &[Session], now: i64, min_ms: i64, log: &mut Vec<Finished>) -> Vec<Alert> {
    let mut out = vec![];
    for s in sessions {
        let key = (s.state.clone(), s.since);
        let changed = seen.get(&s.id) != Some(&key);
        seen.insert(s.id.clone(), key);
        if first || !changed || now - s.since > 60_000 {
            continue;
        }
        let place = if s.project.is_empty() { String::new() } else { format!("{} · ", s.project) };
        match s.state.as_str() {
            "done" => {
                let took = (s.started > 0).then(|| s.since - s.started);
                log.insert(0, Finished { at: s.since, took: took.unwrap_or(0), project: s.project.clone(), tool: s.tool.clone(), prompt: s.prompt.clone(), id: s.id.clone(), receipt: None });
                if took.is_some_and(|t| t < min_ms) {
                    continue;
                }
                let took = took.map(|t| if t >= 60_000 { format!("took {} min", (t + 30_000) / 60_000) } else { format!("took {} s", t / 1000) });
                // Says which prompt is done; the project goes in the title then.
                let about = Alert { id: s.id.clone(), project: s.project.clone(), tool: s.tool.clone(), prompt: s.prompt.clone(), secs: if s.started > 0 { (s.since - s.started) / 1000 } else { 0 }, ..Default::default() };
                out.push(if s.prompt.is_empty() {
                    Alert { waiting: false, title: format!("{} finished", s.tool_name()), body: format!("{place}{}", took.unwrap_or_else(|| "task done".into())), ..about }
                } else {
                    let title = if s.project.is_empty() { format!("{} finished", s.tool_name()) } else { format!("{} finished · {}", s.tool_name(), s.project) };
                    Alert { waiting: false, title, body: format!("Done: “{}”{}", s.prompt, took.map(|t| format!(" · {t}")).unwrap_or_default()), ..about }
                });
            }
            "waiting" => out.push(Alert { waiting: true, title: format!("{} needs you", s.tool_name()), body: format!("{place}a permission or a question"), project: s.project.clone(), tool: s.tool.clone(), prompt: s.prompt.clone(), secs: 0, id: s.id.clone() }),
            _ => {}
        }
    }
    out
}

/// What the dot shows, most urgent first.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Dot {
    Waiting, // Claude needs you (permission, a question)
    Working,
    Done, // finished since you last opened the popover
}

impl Dot {
    pub fn rgb(self) -> [u8; 3] {
        match self { Dot::Waiting => [0xff, 0x45, 0x3a], Dot::Working => [0xff, 0x9f, 0x0a], Dot::Done => [0x30, 0xd1, 0x58] }
    }
}

pub fn read(dir: &Path) -> Vec<Session> {
    let Ok(entries) = std::fs::read_dir(dir) else { return vec![] };
    entries
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().is_some_and(|x| x == "json"))
        .filter_map(|e| {
            let mut s: Session = serde_json::from_slice(&std::fs::read(e.path()).ok()?).ok()?;
            s.id = e.path().file_stem()?.to_string_lossy().into_owned();
            settle(s)
        })
        .collect::<Vec<_>>()
        .pipe(tell_apart)
}

/// Two projects whose folders have the same name (client-a/web and client-b/web) would show as
/// one: each then carries the folder it is in ("client-a/web"). Sessions of one project keep its
/// plain name.
fn tell_apart(mut list: Vec<Session>) -> Vec<Session> {
    let place = |s: &Session| if s.root.is_empty() { s.cwd.clone() } else { s.root.clone() };
    let mut places: std::collections::BTreeMap<String, std::collections::BTreeSet<String>> = Default::default();
    for s in list.iter().filter(|s| !s.project.is_empty() && !place(s).is_empty()) {
        places.entry(s.project.clone()).or_default().insert(place(s));
    }
    for s in list.iter_mut() {
        if places.get(&s.project).is_some_and(|p| p.len() > 1) {
            if let Some(parent) = Path::new(&place(s)).parent().and_then(|p| p.file_name()) {
                s.project = format!("{}/{}", parent.to_string_lossy(), s.project);
            }
        }
    }
    list
}

trait Pipe: Sized {
    fn pipe<T>(self, f: impl FnOnce(Self) -> T) -> T {
        f(self)
    }
}
impl<T> Pipe for T {}

/// Claude Code runs no hook when a turn is stopped (Esc, the stop button, declining a permission in
/// the VS Code extension) or when a permission prompt is answered. The transcript tells: a stopped
/// turn is left out (else it showed "working" for hours, the ring turning all along), and a prompt
/// answered is working again. Read only once the transcript changed after the last hook.
fn settle(mut s: Session) -> Option<Session> {
    if s.transcript.is_empty() || !(s.state == "working" || s.state == "waiting") {
        return Some(s);
    }
    let Ok(meta) = std::fs::metadata(&s.transcript) else { return Some(s) };
    let modified = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as i64);
    if modified <= s.since + 1000 {
        return Some(s);
    }
    if stopped(Path::new(&s.transcript), meta.len()) {
        return None;
    }
    if s.state == "waiting" {
        s.state = "working".into();
    }
    Some(s)
}

/// Whether the transcript's last message is Claude Code's "[Request interrupted by user…]".
/// Bookkeeping lines (last-prompt, cost-state) written after it are skipped.
fn stopped(path: &Path, len: u64) -> bool {
    use std::io::{Read, Seek, SeekFrom};
    const TAIL: u64 = 64 * 1024;
    let Ok(mut f) = std::fs::File::open(path) else { return false };
    let mut buf = vec![];
    if f.seek(SeekFrom::Start(len.saturating_sub(TAIL))).is_err() || f.take(TAIL).read_to_end(&mut buf).is_err() {
        return false;
    }
    String::from_utf8_lossy(&buf)
        .lines()
        .rev()
        .filter_map(|l| serde_json::from_str::<serde_json::Value>(l).ok())
        .find(|v| matches!(v["type"].as_str(), Some("user" | "assistant")))
        .is_some_and(|v| v["type"] == "user" && v["message"]["content"].to_string().contains("[Request interrupted by user"))
}

/// The menu-bar Agent status: the most urgent state and how many sessions are in it.
pub fn agent(sessions: &[Session], now: i64, seen: i64) -> (crate::menubar::Agent, u8) {
    use crate::menubar::Agent;
    let hour = 3_600_000;
    let count = |f: &dyn Fn(&Session) -> bool| sessions.iter().filter(|s| f(s)).count().min(99) as u8;
    let waiting = count(&|s| s.state == "waiting" && now - s.since < 24 * hour);
    let working = count(&|s| s.state == "working" && now - s.since < 3 * hour);
    let done = count(&|s| s.state == "done" && s.since > seen && now - s.since < 24 * hour);
    if waiting > 0 { (Agent::Waiting, waiting) } else if working > 0 { (Agent::Working, working) } else if done > 0 { (Agent::Done, done) } else { (Agent::Idle, 0) }
}

/// The dot for these sessions at `now`, given when the popover was last opened (`seen`).
/// Stale states fade: working over 3 h (a crashed session), waiting or done over a day.
pub fn dot(sessions: &[Session], now: i64, seen: i64) -> Option<Dot> {
    let age = |s: &Session| now - s.since;
    let hour = 3_600_000;
    if sessions.iter().any(|s| s.state == "waiting" && age(s) < 24 * hour) {
        return Some(Dot::Waiting);
    }
    if sessions.iter().any(|s| s.state == "working" && age(s) < 3 * hour) {
        return Some(Dot::Working);
    }
    if sessions.iter().any(|s| s.state == "done" && s.since > seen && age(s) < 24 * hour) {
        return Some(Dot::Done);
    }
    None
}

#[cfg(test)]
mod tests {
    #[test]
    fn projects_with_the_same_folder_name_are_told_apart() {
        let s = |id: &str, project: &str, root: &str, cwd: &str| super::Session { id: id.into(), project: project.into(), root: root.into(), cwd: cwd.into(), ..Default::default() };
        let out = super::tell_apart(vec![
            s("a", "web", "/work/client-a/web", "/work/client-a/web/app"),
            s("b", "web", "/work/client-b/web", "/work/client-b/web"),
            s("c", "web", "/work/client-a/web", "/work/client-a/web"), // the same project twice: the same name
            s("d", "api", "/work/api", "/work/api"),
            s("e", "notes", "", "/home/me/notes"), // from an older tracker: its start folder
            s("f", "notes", "", "/home/me/notes"),
        ]);
        assert_eq!(out.iter().map(|s| s.project.as_str()).collect::<Vec<_>>(), vec!["client-a/web", "client-b/web", "client-a/web", "api", "notes", "notes"]);
    }

    use super::*;

    fn s(state: &str, since: i64) -> Session {
        Session { state: state.into(), since, project: "p".into(), tool: String::new(), started: 0, id: "s".into(), prompt: String::new(), transcript: String::new(), cwd: String::new(), root: String::new(), ..Default::default() }
    }

    #[test]
    fn most_urgent_state_wins_and_done_clears_when_seen() {
        let now = 10 * 3_600_000;
        assert_eq!(dot(&[s("done", now - 1000), s("working", now - 5000)], now, 0), Some(Dot::Working));
        assert_eq!(dot(&[s("working", now - 5000), s("waiting", now - 9000)], now, 0), Some(Dot::Waiting));
        assert_eq!(dot(&[s("done", now - 1000)], now, 0), Some(Dot::Done));
        assert_eq!(dot(&[s("done", now - 1000)], now, now - 500), None, "opening the popover clears done");
        assert_eq!(dot(&[s("working", now - 4 * 3_600_000)], now, 0), None, "a crashed session doesn't stay orange");
        assert_eq!(dot(&[], now, 0), None);
    }

    #[test]
    fn receipt_from_the_trackers_detail() {
        let s = serde_json::json!({"id": "a", "detail": {"git": {"changed": 2, "untracked": 1}, "tool_calls": 40, "files": [{"path": "a.ts", "edits": 3}], "lines_added": 30, "lines_removed": 4, "cost_usd": 1.5,
            "proof": {"tests": "stale", "command": "npm test", "edits_after": 3}, "said": "All done."}});
        let r = Receipt::of(&s).unwrap();
        assert_eq!((r.files, r.uncommitted, r.proof().as_str(), r.said.as_str()), (1, Some(3), "tests ran before 3 more edits", "All done."));
        assert_eq!(Receipt { tests: "passed".into(), ..Default::default() }.proof(), "tests passed");
        assert_eq!(Receipt::default().proof(), "");
        assert!(Receipt::of(&serde_json::json!({"id": "b"})).is_none(), "Codex: no detail");
    }

    #[test]
    fn changes_are_new_states_and_closed_sessions() {
        let now = 100_000_000;
        let s = |id: &str, state: &str, since: i64| Session { state: state.into(), since, project: "p".into(), tool: String::new(), started: 0, id: id.into(), prompt: String::new(), transcript: String::new(), cwd: String::new(), root: String::new(), ..Default::default() };
        let mut seen = Seen::new();
        seen.insert("a".into(), ("working".into(), now - 5000));
        seen.insert("b".into(), ("working".into(), now - 9000));
        let c = changes(&seen, &[s("a", "waiting", now - 1000)], now);
        assert_eq!(c.iter().map(|c| (c.id.as_str(), c.state.as_str())).collect::<Vec<_>>(), vec![("a", "waiting"), ("b", "gone")]);
        assert!(changes(&seen, &[s("a", "working", now - 5000), s("b", "working", now - 9000)], now).is_empty());
    }

    #[test]
    fn alerts_once_per_change_and_skip_quick_tasks() {
        let now = 100_000_000;
        let sess = |id: &str, state: &str, started: i64| Session { state: state.into(), since: now, project: "devicetally".into(), tool: String::new(), started, id: id.into(), prompt: String::new(), transcript: String::new(), cwd: String::new(), root: String::new(), ..Default::default() };
        let mut seen = Seen::new();
        let mut log = vec![];
        // Starting the app: old states are recorded, not announced.
        assert!(alerts(&mut seen, true, &[sess("a", "done", now - 300_000)], now, 20_000, &mut log).is_empty());
        // A new long task finishing is announced once.
        let long = [sess("b", "done", now - 150_000)];
        let a = alerts(&mut seen, false, &long, now, 20_000, &mut log);
        assert_eq!(a.iter().map(|a| (a.waiting, a.title.as_str(), a.body.as_str())).collect::<Vec<_>>(), vec![(false, "Claude Code finished", "devicetally · took 3 min")]);
        assert!(alerts(&mut seen, false, &long, now, 20_000, &mut log).is_empty(), "not again on the next redraw");
        // With the prompt known, the notification says which one is done.
        let named = [Session { prompt: "fix the menu bar freeze".into(), ..sess("p", "done", now - 150_000) }];
        let a = alerts(&mut seen, false, &named, now, 20_000, &mut log);
        assert_eq!((a[0].title.as_str(), a[0].body.as_str(), a[0].secs), ("Claude Code finished · devicetally", "Done: “fix the menu bar freeze” · took 3 min", 150));
        // A quick one isn't.
        assert!(alerts(&mut seen, false, &[sess("c", "done", now - 5_000)], now, 20_000, &mut log).is_empty());
        // Needing you is always announced.
        let w = alerts(&mut seen, false, &[sess("d", "waiting", now - 5_000)], now, 20_000, &mut log);
        assert!(w[0].waiting && w[0].title == "Claude Code needs you");
    }

    #[test]
    fn reads_the_agents_files() {
        let dir = std::env::temp_dir().join(format!("dt-activity-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.json"), r#"{"state":"done","since":5,"project":"devicetally"}"#).unwrap();
        std::fs::write(dir.join("b.json.tmp"), "partial").unwrap();
        std::fs::write(dir.join("c.json"), "not json").unwrap();
        assert_eq!(read(&dir), vec![Session { state: "done".into(), since: 5, project: "devicetally".into(), tool: String::new(), started: 0, id: "a".into(), prompt: String::new(), transcript: String::new(), cwd: String::new(), root: String::new(), ..Default::default() }]);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn a_stopped_turn_isnt_working_and_an_answered_prompt_is() {
        let dir = std::env::temp_dir().join(format!("dt-settle-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let stopped = dir.join("stopped.jsonl");
        std::fs::copy(concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/transcripts/interrupted.jsonl"), &stopped).unwrap();
        let answered = dir.join("answered.jsonl");
        std::fs::write(&answered, "{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"ok\"}]}}\n").unwrap();
        let at = |state: &str, t: &Path, since: i64| Session { transcript: t.to_string_lossy().into(), ..s(state, since) };
        // Stopped in the VS Code extension (no Stop hook): left out, working or waiting.
        assert_eq!(settle(at("working", &stopped, 0)), None);
        assert_eq!(settle(at("waiting", &stopped, 0)), None);
        // The transcript moved on after the permission prompt: answered, working again.
        assert_eq!(settle(at("waiting", &answered, 0)).unwrap().state, "working");
        // Not written since the last hook (a long tool call): unchanged, nothing read.
        let later = now_ms() + 60_000;
        assert_eq!(settle(at("working", &stopped, later)).unwrap().state, "working");
        assert_eq!(settle(at("waiting", &answered, later)).unwrap().state, "waiting");
        // Done sessions and ones without a transcript are left as they are.
        assert_eq!(settle(at("done", &stopped, 0)).unwrap().state, "done");
        assert_eq!(settle(s("working", 0)).unwrap().state, "working");
        std::fs::remove_dir_all(dir).ok();
    }

    fn now_ms() -> i64 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64
    }
}
