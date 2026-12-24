// Package activity keeps what each Claude Code session is doing right now (working, waiting for
// you, done), one small file per session, for the app's menu-bar status dot. Written from the hook
// path, so it is local only and takes well under a millisecond.
package activity

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"devicetally/agent/internal/filter"
)

// Hook is the part of a Claude Code hook's input used here.
type Hook struct {
	Event      string `json:"hook_event_name"`
	SessionID  string `json:"session_id"`
	Cwd        string `json:"cwd"`
	Message    string `json:"message"`
	Kind       string `json:"notification_type"` // Notification: permission_prompt, idle_prompt, … ("" before Claude Code 2.1)
	Prompt     string `json:"prompt"`
	Transcript string `json:"transcript_path"`
	// Stop: what still runs in the background when the turn ends (type: shell, subagent, monitor, …).
	Background []struct {
		Type string `json:"type"`
	} `json:"background_tasks"`
	Tool string `json:"-"` // "" = Claude Code
	App  string `json:"-"` // the app the session runs in, as the hook's environment names it ("" = not known)
}

// Status is one session's file: <dir>/<session>.json.
type Status struct {
	State   string `json:"state"` // working | waiting | done
	Since   int64  `json:"since"` // ms
	Project string `json:"project"`
	Cwd     string `json:"cwd,omitempty"`     // the folder the session started in
	Root    string `json:"root,omitempty"`    // the folder of its project (the repository `cwd` is in): what `project` names
	App     string `json:"app,omitempty"`     // the app it runs in, to bring its window forward: com.apple.Terminal, com.microsoft.VSCode (macOS); elsewhere TERM_PROGRAM
	Tool    string `json:"tool,omitempty"`    // "" = Claude Code, "codex"
	Started int64  `json:"started,omitempty"` // ms, when the current task began (the prompt)
	Prompt  string `json:"prompt,omitempty"`  // the start of that prompt, for the "finished" notification (stays on this computer)
	// The session's transcript: the app reads its end to notice a stopped turn (no hook runs for
	// that) and an answered permission prompt.
	Transcript string `json:"transcript,omitempty"`
	Ended      bool   `json:"ended,omitempty"` // closed after it was done: its ✓ still shows, but nobody is there
}

var safeID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,100}$`)

// Dir is where the session files live, under the agent's state folder.
func Dir(stateDir string) string { return filepath.Join(stateDir, "activity") }

// Record updates the session's file for a hook event at time now (ms). It returns the session's
// status as it stands after the event.
func Record(dir string, h Hook, now int64) (next Status) {
	if !safeID.MatchString(h.SessionID) {
		return
	}
	path := filepath.Join(dir, h.SessionID+".json")
	var prev Status
	if b, err := os.ReadFile(path); err == nil {
		json.Unmarshal(b, &prev)
	}
	next = prev
	next.Ended = false
	switch h.Event {
	case "UserPromptSubmit":
		next.State = "working"
		// Claude Code also runs this hook for messages it generates (a subagent reporting back, a
		// background task's notification): the task goes on, with the prompt and start it had.
		if text, typed := Typed(h.Prompt); typed || strings.TrimSpace(h.Prompt) == "" || prev.Started == 0 {
			next.Started = now
			next.Prompt = short(filter.Redact(text), 80) // whole first: half a key is not recognised as one
		}
	case "Stop":
		next.State = "done"
		// The turn ended, but agents it started still run and will wake it when they report back:
		// not done yet. A background shell or monitor (a dev server) may never end, so it doesn't count.
		for _, t := range h.Background {
			if t.Type == "subagent" || t.Type == "workflow" || t.Type == "teammate" {
				next.State = "working"
			}
		}
	case "PermissionRequest":
		// Runs for every permission prompt, also in the VS Code extension (which sends no Notification).
		next.State = "waiting"
	case "Notification":
		if h.Kind != "" && h.Kind != "permission_prompt" && h.Kind != "elicitation_dialog" {
			return // idle reminders, sign-in notices: not a question for you
		}
		// Older Claude Code (no notification_type): after a finished task it reminds you it is waiting.
		if prev.State == "done" && strings.Contains(strings.ToLower(h.Message), "waiting for your input") {
			return
		}
		next.State = "waiting"
	case "SessionEnd":
		// Closed (tab, window, /clear, exit) in the middle of a task: nothing is working any more.
		// A finished task stays, so its ✓ still shows until seen.
		if prev.State != "done" {
			os.Remove(path)
			return
		}
		next.Ended = true
		save(path, next)
		return
	default:
		return
	}
	next.Since = now
	next.Tool = h.Tool
	// The project is named once, from where the session started: the folder its transcript
	// records first (the hook's own folder is where the agent is now, which after a `cd` is a
	// subfolder, and this record can be made anew in the middle of a session). Its name is the
	// repository that folder is in, so a session started in <repo>/app is still <repo>.
	if prev.Project == "" || prev.Cwd == "" {
		start := h.Cwd
		if c := Cwd(next.Transcript); c != "" {
			start = c
		} else if c := Cwd(h.Transcript); c != "" {
			start = c
		}
		if start != "" && prev.Cwd == "" {
			next.Cwd = start
		}
		if start != "" && prev.Project == "" {
			next.Root = filter.ProjectRoot(start)
			next.Project = filepath.Base(next.Root)
		}
	}
	if h.App != "" {
		next.App = h.App
	}
	if h.Transcript != "" {
		next.Transcript = h.Transcript
	}
	save(path, next)
	return next
}

func save(path string, next Status) {
	b, _ := json.Marshal(next)
	os.MkdirAll(filepath.Dir(path), 0o700)
	// A file of this process's own, then renamed over the record: two hooks of one session can
	// run at once (a Stop and a Notification), and one shared ".tmp" let their writes mix into a
	// record that could not be read, which was then made anew without its prompt and start.
	tmp := path + "." + strconv.Itoa(os.Getpid()) + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		if os.Rename(tmp, path) != nil {
			os.Remove(tmp)
		}
	} else {
		os.Remove(tmp)
	}
}

// short is s on one line (whitespace collapsed), cut to n characters with "…".
func short(s string, n int) string {
	r := []rune(strings.Join(strings.Fields(s), " "))
	if len(r) > n {
		return strings.TrimSpace(string(r[:n-1])) + "…"
	}
	return string(r)
}

// Prune removes session files not touched for two days.
func Prune(dir string, nowMs int64) {
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		if info, err := e.Info(); err == nil && nowMs-info.ModTime().UnixMilli() > 2*24*3600*1000 {
			os.Remove(filepath.Join(dir, e.Name()))
		}
	}
}
