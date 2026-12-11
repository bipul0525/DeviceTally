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
	lines := agentLines(list, now, 5)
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

func TestPromptKeepsThePersonsOwnWords(t *testing.T) {
	for in, want := range map[string]string{
		"<ide_opened_file>The user opened a.go</ide_opened_file> fix the test": " fix the test",
		`<agent-message from="a1"> [Subagent hand-back] The text…`:             "",
		"make Map<string, Item> sorted":                                        "make Map<string, Item> sorted",
		"why is a<b && c>d false":                                              "why is a<b && c>d false",
	} {
		if got := withoutMarkup(in); got != want {
			t.Errorf("%q: got %q, want %q", in, got, want)
		}
	}
}
