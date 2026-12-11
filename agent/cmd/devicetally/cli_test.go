package main

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"devicetally/agent/internal/activity"
)

func TestFormatsForPeople(t *testing.T) {
	for n, want := range map[int64]string{940: "940", 12_300: "12.3K", 19_400_000: "19.4M", 1_200_000_000: "1.2B"} {
		if got := tokens(n); got != want {
			t.Errorf("tokens(%d) = %s, want %s", n, got, want)
		}
	}
	for d, want := range map[time.Duration]string{40 * time.Second: "40 s", 12 * time.Minute: "12 min", 125 * time.Minute: "2 h 5 min", 72 * time.Hour: "3 days"} {
		if got := span(d); got != want {
			t.Errorf("span(%v) = %s, want %s", d, got, want)
		}
	}
	if short("fix  the\nflaky login test", 12) != "fix the fla…" {
		t.Error(short("fix  the\nflaky login test", 12))
	}
}

func TestAgentsShowsWhatMattersMostUrgentFirst(t *testing.T) {
	now := time.Now()
	at := func(ago time.Duration) int64 { return now.Add(-ago).UnixMilli() }
	s := func(id, state string, ago time.Duration) activity.Session {
		return activity.Session{ID: id, Status: activity.Status{State: state, Since: at(ago), Project: id, Prompt: "<ide_opened_file>x</ide_opened_file> fix it"}}
	}
	list := recent([]activity.Session{
		s("done", "done", time.Minute), s("working", "working", 2*time.Minute), s("waiting", "waiting", 3*time.Minute),
		s("crashed", "working", 4*time.Hour), s("old", "done", 30*time.Hour),
	}, now)
	if len(list) != 3 {
		t.Fatalf("a working session over 3 h old and a day-old one are left out: %d", len(list))
	}
	lines := agentLines(list, now, 5, false)
	if !strings.Contains(lines[0], "needs you") || !strings.Contains(lines[1], "working") || !strings.Contains(lines[2], "done") {
		t.Fatalf("waiting, then working, then done:\n%s", strings.Join(lines, "\n"))
	}
	if strings.Contains(lines[0], "ide_opened_file") || !strings.Contains(lines[0], "fix it") {
		t.Fatalf("editor markup left out of the prompt: %s", lines[0])
	}
}

// capture runs f with stdout going to a string.
func capture(t *testing.T, f func() error) (string, error) {
	t.Helper()
	r, w, _ := os.Pipe()
	old := os.Stdout
	os.Stdout = w
	err := f()
	w.Close()
	os.Stdout = old
	b, _ := io.ReadAll(r)
	return string(b), err
}

func TestCleanAsksFirstAndMovesOnlySafeCaches(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("XDG_DATA_HOME", filepath.Join(home, ".local", "share"))
	npm := filepath.Join(home, ".npm", "_cacache")
	if runtime.GOOS == "windows" {
		npm = filepath.Join(home, "AppData", "Local", "npm-cache", "_cacache")
	}
	ollama := filepath.Join(home, ".ollama", "models") // "caution": never in clean
	for _, d := range []string{npm, ollama} {
		os.MkdirAll(d, 0o700)
		os.WriteFile(filepath.Join(d, "blob"), make([]byte, 2<<20), 0o600)
	}
	// No one to answer (tests have no terminal): nothing moves without --yes.
	if _, err := capture(t, func() error { return cleanCmd(nil) }); err == nil || !strings.Contains(err.Error(), "--yes") {
		t.Fatalf("want a refusal naming --yes, got %v", err)
	}
	if _, err := os.Stat(npm); err != nil {
		t.Fatal("nothing moved without --yes")
	}
	out, err := capture(t, func() error { return cleanCmd([]string{"--yes", "--json"}) })
	if err != nil {
		t.Fatal(err)
	}
	var r struct {
		Moved []string `json:"moved"`
		Bytes uint64   `json:"bytes"`
	}
	if json.Unmarshal([]byte(out), &r) != nil || len(r.Moved) != 1 || r.Moved[0] != npm || r.Bytes < 2<<20 {
		t.Fatalf("moved only the npm cache: %s", out)
	}
	if _, err := os.Stat(npm); !os.IsNotExist(err) {
		t.Fatal("npm cache moved")
	}
	if _, err := os.Stat(ollama); err != nil {
		t.Fatal("models (caution) are never cleaned")
	}
}

// context and agents --detail read this computer only; with nothing there they still answer.
func TestContextAndAgentDetail(t *testing.T) {
	home := t.TempDir()
	for k, v := range map[string]string{"HOME": home, "USERPROFILE": home, "DEVICETALLY_HOME": filepath.Join(home, ".devicetally"), "CLAUDE_CONFIG_DIR": "", "CODEX_HOME": ""} {
		t.Setenv(k, v)
	}
	out, err := capture(t, func() error { return contextCmd([]string{"--json"}) })
	if err != nil || !strings.HasPrefix(out, `{"scopes":[{"scope":"user","name":"You (every project)"`) || !strings.Contains(out, `"codex":{"dir":"","memory":[],"mcp":[],"prompts":[],"skills":[]}`) {
		t.Fatalf("empty home: %v %s", err, out)
	}
	// A session whose transcript is the fixture, in a project with a CLAUDE.md and a skill.
	project := filepath.Join(home, "work", "repo")
	fixture, err := os.ReadFile("../../../fixtures/transcripts/detail.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	cwd, _ := json.Marshal(project)
	transcript := filepath.Join(home, ".claude", "projects", "-work-repo", "s-detail.jsonl")
	status, _ := json.Marshal(activity.Status{State: "done", Since: time.Now().UnixMilli(), Project: "repo", Prompt: "add the context command", Transcript: transcript})
	for path, content := range map[string]string{
		transcript: strings.ReplaceAll(string(fixture), `"/home/dev/work/repo"`, string(cwd)),
		filepath.Join(home, ".devicetally", "activity", "s-detail.json"):   string(status),
		filepath.Join(home, ".devicetally", "activity", "codex-1.json"):    `{"state":"done","since":1,"tool":"codex"}`,
		filepath.Join(project, "CLAUDE.md"):                                strings.Repeat("x", 4000),
		filepath.Join(project, ".claude", "skills", "release", "SKILL.md"): "---\nname: release\ndescription: Cut a release\n---\n",
	} {
		os.MkdirAll(filepath.Dir(path), 0o700)
		os.WriteFile(path, []byte(content), 0o600)
	}
	out, err = capture(t, func() error { return agentsCmd([]string{"--detail", "--json"}) })
	var sessions []struct {
		ID     string
		Detail *activity.Detail
	}
	if err != nil || json.Unmarshal([]byte(out), &sessions) != nil || len(sessions) != 1 || sessions[0].ID != "s-detail" || sessions[0].Detail == nil || sessions[0].Detail.ToolCalls != 15 {
		t.Fatalf("agents --detail --json: %v %s", err, out)
	}
	out, _ = capture(t, func() error { return agentsCmd([]string{"--detail"}) })
	if want := "Bash 2 · Edit 2 · TodoWrite 2 · 4 files · skills: dataviz · 2 subagents · MCP: github · todo 2/3 · context about 43.0K"; !strings.Contains(out, want) {
		t.Fatalf("agents --detail:\n%s\nwant a line: %s", out, want)
	}
	if out, _ = capture(t, func() error { return agentsCmd([]string{"--json"}) }); strings.Contains(out, `"detail":`) {
		t.Fatalf("no detail unless asked: %s", out)
	}
	out, err = capture(t, func() error { return contextCmd(nil) })
	for _, want := range []string{"You (every project)", "repo  about 1.0K tokens in every session", "CLAUDE.md", "about 1.0K tokens", "release", "Cut a release"} {
		if err != nil || !strings.Contains(out, want) {
			t.Fatalf("context: %v, no %q in:\n%s", err, want, out)
		}
	}
}
