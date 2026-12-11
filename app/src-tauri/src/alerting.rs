//! Alerts you shape (docs/dev/DESIGN.md, 2.0 → Alerts): per project and per event, a set of
//! channels (banner, sound, phone), quiet hours, a repeat while an agent waits for you, a long-task
//! alert, a plan-limit alert, and "phone only when I'm away".

use crate::activity::Session;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

/// Where one event goes. Empty: nowhere.
#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Route {
    pub banner: bool,
    pub sound: bool,
    pub phone: bool,
}

/// One project's alerts ("" = every other project).
#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Rule {
    pub done: Route,
    pub waiting: Route,
    pub long: Route,
    pub limit: Route,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(default)]
pub struct Studio {
    /// Per project; "" is every other project. Empty: the one-switch alerts from before 2.0.
    pub rules: BTreeMap<String, Rule>,
    pub quiet_on: bool,
    pub quiet_from: String, // "22:00"
    pub quiet_to: String,   // "08:00"
    /// Phone alerts only while you're away (no input for 5 minutes or the screen locked).
    pub phone_when_away: bool,
    /// Say "needs you" again every N minutes while it waits (0: once).
    pub repeat_min: u32,
    /// "Still working" once a task has run this long (minutes, 0: never).
    pub long_min: u32,
    /// Plan-limit alert at this share of the 5-hour or weekly window (percent, 0: never).
    pub limit_pct: u32,
}

impl Default for Studio {
    fn default() -> Self {
        Studio { rules: BTreeMap::new(), quiet_on: false, quiet_from: "22:00".into(), quiet_to: "08:00".into(), phone_when_away: true, repeat_min: 0, long_min: 0, limit_pct: 80 }
    }
}

/// An event to route.
#[derive(Debug, PartialEq, Clone)]
pub struct Event {
    pub kind: &'static str, // done | needs_you | long | limit
    pub project: String,
    pub tool: String,
    pub prompt: String,
    pub secs: i64, // took (done), waiting (needs_you), running (long)
    pub title: String,
    pub body: String,
}

impl Studio {
    /// The rule for a project: its own, else "every other project", else the switches from before 2.0.
    pub fn rule(&self, project: &str, legacy: &crate::menubar::Alerts) -> Rule {
        if let Some(r) = self.rules.get(project).or_else(|| self.rules.get("")) {
            return r.clone();
        }
        Rule {
            done: Route { banner: legacy.done_banner, sound: legacy.done_sound_on, phone: false },
            waiting: Route { banner: legacy.wait_banner, sound: legacy.wait_sound_on, phone: false },
            long: Route::default(),
            limit: Route { banner: true, sound: false, phone: false },
        }
    }

    pub fn route(&self, e: &Event, legacy: &crate::menubar::Alerts) -> Route {
        let r = self.rule(&e.project, legacy);
        match e.kind {
            "done" => r.done,
            "needs_you" => r.waiting,
            "long" => r.long,
            _ => r.limit,
        }
    }

    /// Whether `minute` (minutes since midnight, local) falls in quiet hours (which may cross midnight).
    pub fn quiet(&self, minute: u32) -> bool {
        let p = |s: &str| s.split_once(':').and_then(|(h, m)| Some(h.parse::<u32>().ok()? * 60 + m.parse::<u32>().ok()?));
        let (Some(a), Some(b)) = (p(&self.quiet_from), p(&self.quiet_to)) else { return false };
        self.quiet_on && if a <= b { a <= minute && minute < b } else { minute >= a || minute < b }
    }
}

/// What has been said already, so repeats and long-task alerts come once each.
#[derive(Default)]
pub struct Said {
    pub nagged: HashMap<String, (i64, i64)>, // session → (the wait's start, last "needs you"), ms
    pub long: HashSet<(String, i64)>,       // (session, task start)
    pub limit: HashMap<&'static str, i64>,  // window → its reset time already alerted
}

/// Repeats of "needs you" and long-task alerts, from the sessions at `now`.
pub fn timed(st: &Studio, said: &mut Said, sessions: &[Session], now: i64) -> Vec<Event> {
    let mut out = vec![];
    // Sessions that are gone are forgotten.
    said.nagged.retain(|id, _| sessions.iter().any(|s| &s.id == id));
    said.long.retain(|(id, _)| sessions.iter().any(|s| &s.id == id));
    for s in sessions {
        let place = if s.project.is_empty() { s.tool_name().to_string() } else { s.project.clone() };
        if s.state == "waiting" && st.repeat_min > 0 {
            // A new wait (answered and asked again between two looks) starts over.
            let (_, last) = *said.nagged.entry(s.id.clone()).and_modify(|e| if e.0 != s.since { *e = (s.since, s.since) }).or_insert((s.since, s.since));
            if now - last >= st.repeat_min as i64 * 60_000 && now - s.since < 6 * 3_600_000 {
                said.nagged.insert(s.id.clone(), (s.since, now));
                let mins = (now - s.since) / 60_000;
                out.push(Event { kind: "needs_you", project: s.project.clone(), tool: s.tool.clone(), prompt: s.prompt.clone(), secs: (now - s.since) / 1000, title: format!("{} still needs you", s.tool_name()), body: format!("{place} · waiting {mins} min") });
            }
        } else {
            said.nagged.remove(&s.id);
        }
        if s.state == "working" && st.long_min > 0 && s.started > 0 && now - s.started >= st.long_min as i64 * 60_000 && now - s.since < 3 * 3_600_000 && said.long.insert((s.id.clone(), s.started)) {
            let mins = (now - s.started) / 60_000;
            out.push(Event { kind: "long", project: s.project.clone(), tool: s.tool.clone(), prompt: s.prompt.clone(), secs: (now - s.started) / 1000, title: format!("{} has worked {mins} min", s.tool_name()), body: if s.prompt.is_empty() { place } else { format!("{place} · “{}”", s.prompt) } });
        }
    }
    out
}

/// Plan limits written by `devicetally statusline` (Claude Code's own numbers).
#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Window {
    pub used: f64,
    pub resets_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
pub struct Limits {
    #[serde(default)]
    pub at: i64,
    pub five_hour: Option<Window>,
    pub seven_day: Option<Window>,
}

pub fn limits(dir: &std::path::Path) -> Option<Limits> {
    serde_json::from_slice(&std::fs::read(dir.join("limits.json")).ok()?).ok()
}

/// A limit alert when a window passes the threshold, once per window (until it resets).
pub fn limit_events(st: &Studio, said: &mut Said, l: &Limits, now: i64) -> Vec<Event> {
    let mut out = vec![];
    if st.limit_pct == 0 {
        return out;
    }
    for (name, label, w) in [("five_hour", "5-hour", &l.five_hour), ("seven_day", "weekly", &l.seven_day)] {
        let Some(w) = w else { continue };
        if w.resets_at > now && w.used >= st.limit_pct as f64 && said.limit.get(name) != Some(&w.resets_at) {
            said.limit.insert(name, w.resets_at);
            let left = (w.resets_at - now) / 60_000;
            let when = if left >= 120 { format!("{} h", left / 60) } else { format!("{left} min") };
            out.push(Event { kind: "limit", project: String::new(), tool: String::new(), prompt: String::new(), secs: 0, title: format!("Plan limit {:.0}%", w.used), body: format!("{label} window · resets in {when}") });
        }
    }
    out
}

/// What happened while you were away from the computer: tasks that finished and agents now
/// waiting for you. None for a short absence or when nothing happened.
#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct Recap {
    pub from: i64,
    pub to: i64,
    pub done: Vec<crate::activity::Finished>,
    pub waiting: Vec<String>,
    pub working: Vec<String>,
}

pub fn recap(from: i64, to: i64, log: &[crate::activity::Finished], sessions: &[Session]) -> Option<Recap> {
    if to - from < 10 * 60_000 {
        return None;
    }
    let name = |s: &Session| if s.project.is_empty() { s.tool_name().to_string() } else { s.project.clone() };
    let done: Vec<_> = log.iter().filter(|f| f.at >= from && f.at <= to).cloned().collect();
    let waiting: Vec<_> = sessions.iter().filter(|s| s.state == "waiting" && s.since >= from).map(name).collect();
    let working: Vec<_> = sessions.iter().filter(|s| s.state == "working" && to - s.since < 3 * 3_600_000).map(name).collect();
    (!done.is_empty() || !waiting.is_empty()).then_some(Recap { from, to, done, waiting, working })
}

/// Seconds since the last keyboard or mouse input, where the system says.
pub fn idle_secs() -> Option<u64> {
    #[cfg(target_os = "macos")]
    {
        #[link(name = "CoreGraphics", kind = "framework")]
        extern "C" {
            fn CGEventSourceSecondsSinceLastEventType(state: i32, event: u32) -> f64;
        }
        // Combined session state, any input event.
        let s = unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) };
        return s.is_finite().then_some(s as u64);
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::SystemInformation::GetTickCount;
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
        let mut li = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        if unsafe { GetLastInputInfo(&mut li) } == 0 {
            return None;
        }
        return Some((unsafe { GetTickCount() }.wrapping_sub(li.dwTime) / 1000) as u64);
    }
    #[cfg(all(not(target_os = "macos"), not(windows)))]
    {
        // X11 (xprintidle), else GNOME's idle monitor (Wayland too).
        let run = |cmd: &str, args: &[&str]| std::process::Command::new(cmd).args(args).output().ok().filter(|o| o.status.success()).map(|o| String::from_utf8_lossy(&o.stdout).into_owned());
        if let Some(ms) = run("xprintidle", &[]).and_then(|s| s.trim().parse::<u64>().ok()) {
            return Some(ms / 1000);
        }
        let out = run("gdbus", &["call", "--session", "--dest", "org.gnome.Mutter.IdleMonitor", "--object-path", "/org/gnome/Mutter/IdleMonitor/Core", "--method", "org.gnome.Mutter.IdleMonitor.GetIdletime"])?;
        let digits: String = out.chars().skip_while(|c| !c.is_ascii_digit()).take_while(|c| c.is_ascii_digit()).collect();
        digits.parse::<u64>().ok().map(|ms| ms / 1000)
    }
}

/// Away: no input for 5 minutes (a locked screen gets none either).
pub const AWAY_SECS: u64 = 300;

#[cfg(test)]
mod tests {
    use super::*;

    fn sess(id: &str, state: &str, since: i64, started: i64) -> Session {
        Session { state: state.into(), since, project: "web".into(), tool: String::new(), started, id: id.into(), prompt: "fix it".into(), transcript: String::new() }
    }

    #[test]
    fn rules_fall_back_to_every_other_project_then_the_old_switches() {
        let legacy = crate::menubar::Alerts::default();
        let mut st = Studio::default();
        assert!(st.rule("web", &legacy).done.banner, "before 2.0: the old switches");
        st.rules.insert("".into(), Rule { done: Route { phone: true, ..Default::default() }, ..Default::default() });
        st.rules.insert("api".into(), Rule::default());
        assert!(st.rule("web", &legacy).done.phone);
        assert_eq!(st.rule("api", &legacy).done, Route::default(), "a project's own rule wins, even when it's all off");
    }

    #[test]
    fn quiet_hours_cross_midnight() {
        let st = Studio { quiet_on: true, ..Default::default() };
        assert!(st.quiet(23 * 60) && st.quiet(7 * 60 + 59));
        assert!(!st.quiet(8 * 60) && !st.quiet(12 * 60));
        assert!(!Studio::default().quiet(23 * 60), "off by default");
        let day = Studio { quiet_on: true, quiet_from: "12:00".into(), quiet_to: "13:00".into(), ..Default::default() };
        assert!(day.quiet(12 * 60 + 30) && !day.quiet(13 * 60));
    }

    #[test]
    fn repeats_while_waiting_and_long_tasks_once() {
        let st = Studio { repeat_min: 3, long_min: 10, ..Default::default() };
        let mut said = Said::default();
        let t0 = 1_000_000_000;
        let w = [sess("a", "waiting", t0, t0 - 60_000)];
        assert!(timed(&st, &mut said, &w, t0 + 60_000).is_empty());
        let e = timed(&st, &mut said, &w, t0 + 180_000);
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].kind, "needs_you");
        assert!(timed(&st, &mut said, &w, t0 + 200_000).is_empty(), "not again before 3 more minutes");
        assert_eq!(timed(&st, &mut said, &w, t0 + 360_000).len(), 1);
        // Answered and asked again between two looks: the new wait starts its own count.
        let again = [sess("a", "waiting", t0 + 400_000, t0 - 60_000)];
        assert!(timed(&st, &mut said, &again, t0 + 420_000).is_empty());

        let k = [sess("b", "working", t0, t0)];
        assert!(timed(&st, &mut said, &k, t0 + 9 * 60_000).is_empty());
        assert_eq!(timed(&st, &mut said, &k, t0 + 10 * 60_000)[0].kind, "long");
        assert!(timed(&st, &mut said, &k, t0 + 20 * 60_000).is_empty(), "once per task");
    }

    #[test]
    fn recap_of_an_absence() {
        let t0 = 1_000_000_000;
        let done = crate::activity::Finished { at: t0 + 20 * 60_000, took: 600_000, project: "web".into(), tool: String::new(), prompt: "fix it".into() };
        let before = crate::activity::Finished { at: t0 - 60_000, ..done.clone() };
        let live = [sess("a", "waiting", t0 + 25 * 60_000, t0), sess("b", "working", t0 + 5 * 60_000, t0)];
        let r = recap(t0, t0 + 40 * 60_000, &[done.clone(), before], &live).unwrap();
        assert_eq!((r.done, r.waiting, r.working), (vec![done.clone()], vec!["web".to_string()], vec!["web".to_string()]));
        assert!(recap(t0, t0 + 5 * 60_000, &[done], &live).is_none(), "a short break needs no recap");
        assert!(recap(t0, t0 + 40 * 60_000, &[], &[sess("b", "working", t0, t0)]).is_none(), "nothing finished, nobody waiting");
    }

    #[test]
    fn limits_without_a_reset_time_still_read() {
        let dir = std::env::temp_dir().join(format!("dt-limits-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("limits.json"), r#"{"at":1,"five_hour":{"used":40},"seven_day":{"used":10,"resets_at":5}}"#).unwrap();
        let l = limits(&dir).expect("one window without resets_at mustn't hide both");
        assert_eq!(l.five_hour.unwrap().used, 40.0);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn limit_alert_once_per_window() {
        let st = Studio::default();
        let mut said = Said::default();
        let now = 1_000_000_000;
        let l = Limits { at: now, five_hour: Some(Window { used: 82.0, resets_at: now + 90 * 60_000 }), seven_day: Some(Window { used: 40.0, resets_at: now + 86_400_000 }) };
        let e = limit_events(&st, &mut said, &l, now);
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].title, "Plan limit 82%");
        assert!(e[0].body.contains("90 min"));
        assert!(limit_events(&st, &mut said, &l, now + 60_000).is_empty());
        let next = Limits { five_hour: Some(Window { used: 85.0, resets_at: now + 6 * 3_600_000 }), ..l };
        assert_eq!(limit_events(&st, &mut said, &next, now + 2 * 3_600_000).len(), 1, "a new window alerts again");
    }
}
