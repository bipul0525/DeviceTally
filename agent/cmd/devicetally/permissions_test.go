package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/audit"
)

// The PermissionRequest hook logs the rule (nothing else) and keeps where the session lives;
// `permissions` adds the prompts up, and allow / remove change the settings and the audit log.
func TestPermissionsFromHookToSettings(t *testing.T) {
	stateDir, claude := home(t)
	t.Setenv("__CFBundleIdentifier", "com.apple.Terminal")
	t.Setenv("TERM_PROGRAM", "Apple_Terminal")
	project := t.TempDir()
	cwd, _ := json.Marshal(project)
	runHook := func(input string) {
		r, w, _ := os.Pipe()
		old := os.Stdin
		os.Stdin = r
		w.WriteString(input)
		w.Close()
		hook()
		os.Stdin = old
	}
	runHook(`{"hook_event_name":"UserPromptSubmit","session_id":"s1","cwd":` + string(cwd) + `,"prompt":"fix it"}`)
	for range 3 {
		runHook(`{"hook_event_name":"PermissionRequest","session_id":"s1","cwd":` + string(cwd) + `,"tool_name":"Bash","tool_input":{"command":"npm test -- --token=abc123"}}`)
	}
	runHook(`{"hook_event_name":"PermissionRequest","session_id":"s1","cwd":` + string(cwd) + `,"tool_name":"Bash","tool_input":{"command":"git push"}}`)
	b, _ := os.ReadFile(filepath.Join(stateDir, "permissions.jsonl"))
	if strings.Count(string(b), "\n") != 4 || strings.Contains(string(b), "abc123") || !strings.Contains(string(b), `"rule":"Bash(npm test *)"`) {
		t.Fatalf("log: %s", b)
	}
	s := activity.List(activity.Dir(stateDir))
	want := "com.apple.Terminal"
	if runtime.GOOS != "darwin" {
		want = "Apple_Terminal"
	}
	if len(s) != 1 || s[0].Cwd != project || s[0].App != want {
		t.Fatalf("%+v", s)
	}
	name := filepath.Base(project)
	out, err := capture(t, func() error { return permissionsCmd([]string{"--json"}) })
	if err != nil || !strings.Contains(out, `"asked":4,`) || !strings.Contains(out, `"would_save":3}`) || !strings.Contains(out, `{"rule":"Bash(npm test *)","tool":"Bash","count":3,"projects":["`+name+`"]`) {
		t.Fatalf("%v %s", err, out)
	}
	out, _ = capture(t, func() error { return permissionsCmd(nil) })
	if !strings.HasPrefix(out, "Asked 4 times in 7 days; 1 rule would remove 3 of them\n") || !strings.Contains(out, "risky: keep asking") || !strings.Contains(out, "permissions allow 'Bash(npm test *)'") {
		t.Fatalf("%s", out)
	}
	// Risky rules need --force; bad input is refused.
	if _, err := capture(t, func() error { return permissionsCmd([]string{"allow", "Bash(git push *)"}) }); err == nil || !strings.Contains(err.Error(), "--force") {
		t.Fatalf("risky rule allowed: %v", err)
	}
	for _, bad := range [][]string{{"allow"}, {"allow", "Bash(npm"}, {"allow", "a", "b"}, {"--days", "0"}, {"remove", "Edit", "--force"}} {
		if _, err := capture(t, func() error { return permissionsCmd(bad) }); err == nil {
			t.Errorf("%v accepted", bad)
		}
	}
	out, err = capture(t, func() error { return permissionsCmd([]string{"allow", "Bash(npm test:*)"}) })
	settings := filepath.Join(claude, "settings.json")
	if err != nil || out != "Allowed Bash(npm test:*): added to permissions.allow in "+settings+" (backup next to it).\n" {
		t.Fatalf("%v %q", err, out)
	}
	if out, _ = capture(t, func() error { return permissionsCmd([]string{"--json", "--days", "1"}) }); !strings.Contains(out, `"risky":false,"allowed":true,"allowed_in":""}`) || !strings.Contains(out, `"would_save":0}`) {
		t.Fatalf("allowed now: %s", out)
	}
	if out, _ = capture(t, func() error { return permissionsCmd([]string{"allow", "Bash(npm test *)"}) }); !strings.Contains(out, "already allowed") {
		t.Fatalf("%s", out)
	}
	_, err = capture(t, func() error {
		return permissionsCmd([]string{"allow", "Bash(git push *)", "--project", project, "--force"})
	})
	if b, _ := os.ReadFile(filepath.Join(project, ".claude", "settings.local.json")); err != nil || !strings.Contains(string(b), `"Bash(git push *)"`) {
		t.Fatalf("%v %s", err, b)
	}
	// Where each rule is allowed, so the app's Undo changes the right file.
	out, _ = capture(t, func() error { return permissionsCmd([]string{"--json"}) })
	dirJSON, _ := json.Marshal(project)
	if !strings.Contains(out, `"rule":"Bash(git push *)","tool":"Bash","count":1,"projects":["`+name+`"],`) || !strings.Contains(out, `"risky":true,"allowed":true,"allowed_in":`+string(dirJSON)+`}`) ||
		!strings.Contains(out, `"risky":false,"allowed":true,"allowed_in":""}`) {
		t.Fatalf("allowed_in: %s", out)
	}
	capture(t, func() error { return permissionsCmd([]string{"remove", "Bash(npm test *)"}) })
	if m := read(t, settings); fmt.Sprint(m) != "map[]" {
		t.Fatalf("removed: %v", m)
	}
	// Nothing to remove: an error, so the app's Undo knows it didn't happen.
	if _, err := capture(t, func() error { return permissionsCmd([]string{"remove", "Bash(npm test *)"}) }); err == nil || !strings.Contains(err.Error(), "isn't in") {
		t.Fatalf("removing what isn't there: %v", err)
	}
	list, _ := audit.Read(stateDir)
	var got []string
	for _, e := range list {
		got = append(got, e.Action+" "+string(e.Detail))
	}
	if w := `permission_allow {"rule":"Bash(npm test:*)","scope":"user"} permission_allow {"rule":"Bash(git push *)","scope":"` + name + `"} permission_remove {"rule":"Bash(npm test *)","scope":"user"}`; strings.Join(got, " ") != w {
		t.Fatalf("audit: %v", got)
	}
}

// agents --detail: proof, and the yellow lines for a stuck session and a shared file.
func TestAgentDetailWarnings(t *testing.T) {
	stateDir, _ := home(t)
	now := time.Now()
	for _, s := range []struct{ id, fixture, project string }{{"s-web", "stuck-failure", "web-app"}, {"s-api", "stuck-loop", "api"}} {
		b, _ := os.ReadFile("../../../fixtures/transcripts/" + s.fixture + ".jsonl")
		transcript := filepath.Join(t.TempDir(), s.id+".jsonl")
		os.WriteFile(transcript, b, 0o600)
		status, _ := json.Marshal(activity.Status{State: "working", Since: now.UnixMilli(), Project: s.project, Transcript: transcript})
		os.MkdirAll(activity.Dir(stateDir), 0o700)
		os.WriteFile(filepath.Join(activity.Dir(stateDir), s.id+".json"), status, 0o600)
	}
	out, err := capture(t, func() error { return agentsCmd([]string{"--detail"}) })
	for _, want := range []string{"tests failed: npm test", "! looks stuck: Bash · npm test failed 4 times in a row", "! also being edited by api: src/db.ts",
		"tests passed", "! looks stuck: Read · config.ts 6 times, nothing edited since", "! also being edited by web-app: db.ts"} {
		if err != nil || !strings.Contains(out, want) {
			t.Fatalf("no %q in:\n%s", want, out)
		}
	}
	out, _ = capture(t, func() error { return agentsCmd([]string{"--detail", "--json"}) })
	if !strings.Contains(out, `"stuck":{"reason":"same_failure"`) || !strings.Contains(out, `"conflicts":[{"path":"src/db.ts","with":"api","with_id":"s-api"}]`) || strings.Contains(out, `"git":`) {
		t.Fatalf("%s", out)
	}
}
