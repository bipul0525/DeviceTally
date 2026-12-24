package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/alert"
	"devicetally/agent/internal/hooks"
)

// telegramChat stands in for Telegram: it keeps what was sent and hands out queued updates once.
func telegramChat(t *testing.T, updates ...string) (sent func() []string) {
	var mu sync.Mutex
	var got []string
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		mu.Lock()
		defer mu.Unlock()
		if strings.HasSuffix(r.URL.Path, "/getUpdates") {
			fmt.Fprintf(w, `{"ok":true,"result":[%s]}`, strings.Join(updates, ","))
			updates = nil
			return
		}
		var m struct {
			Text string `json:"text"`
		}
		if json.Unmarshal(b, &m); strings.HasSuffix(r.URL.Path, "/sendMessage") {
			got = append(got, m.Text)
		}
		fmt.Fprintf(w, `{"ok":true,"result":{"message_id":%d}}`, len(got))
	}))
	t.Cleanup(s.Close)
	alert.TelegramAPI, alert.AskDir = s.URL, t.TempDir()
	return func() []string { mu.Lock(); defer mu.Unlock(); return append([]string{}, got...) }
}

func record(dir, session, event, prompt string) {
	activity.Record(activity.Dir(dir), activity.Hook{Event: event, SessionID: session, Cwd: "/home/me/api", Prompt: prompt}, time.Now().UnixMilli())
}

const stop = `{"hook_event_name":"Stop","session_id":"s1","cwd":"/home/me/api"}`

// A reply wakes the stopped session, and is given to it as the turn that starts ends; one that comes
// while it works waits for the end of its turn.
func TestAReplyIsTheSessionsNextTask(t *testing.T) {
	dir, claude := home(t)
	t.Setenv("CLAUDE_CODE_ENTRYPOINT", "cli")
	replyPoll, handOver = 10*time.Millisecond, 3*time.Second
	settings := filepath.Join(claude, "settings.json")
	exe := installedPath()
	os.MkdirAll(filepath.Dir(exe), 0o700)
	os.WriteFile(exe, nil, 0o700)
	hooks.Install(settings, exe)
	os.WriteFile(alert.Path(dir), []byte(`{"telegram":{"token":"T","chat":"-42"}}`), 0o600)
	record(dir, "s1", "UserPromptSubmit", "fix the login")
	record(dir, "s1", "Stop", "")

	var out bytes.Buffer
	give := func() string { out.Reset(); giveHook(strings.NewReader(stop), &out); return out.String() }
	if replyHook(strings.NewReader(stop), &out) || give() != "" {
		t.Fatal("off: nothing, at once")
	}
	capture(t, func() error { return replyCmd([]string{"on"}) })
	b, _ := os.ReadFile(settings)
	if s := string(b); strings.Count(s, "reply-hook") != 1 || strings.Count(s, "reply-give") != 1 || strings.Count(s, "approve-hook") != 1 || strings.Count(s, `"asyncRewake": true`) != 1 || !strings.Contains(s, "hook Stop") {
		t.Fatalf("both beside the others, and one for its questions:\n%s", s)
	}
	if changed, _ := hooks.InstallReply(settings, hookExe()); changed {
		t.Fatal("in place already: left as it is")
	}
	t.Setenv("CLAUDE_CODE_ENTRYPOINT", "sdk-cli")
	if replyHook(strings.NewReader(stop), &out) {
		t.Fatal("a script's one-off run is not held up")
	}
	t.Setenv("CLAUDE_CODE_ENTRYPOINT", "cli")
	if give() != "" {
		t.Fatal("nothing waits: the turn just ends")
	}

	first, woke := make(chan bool, 1), make(chan bool, 1)
	go func() { first <- replyHook(strings.NewReader(stop), io.Discard) }()
	for !fileExists(waitingFile("s1")) {
		time.Sleep(time.Millisecond)
	}
	os.WriteFile(waitingFile("s1"), []byte("the next turn's"), 0o600)
	if <-first {
		t.Fatal("only the latest turn's hook waits")
	}
	// Claude Code's part: woken, it takes a turn, and its end runs the hook that gives the task.
	var notice bytes.Buffer
	given := make(chan string, 1)
	session1 := func() {
		if replyHook(strings.NewReader(stop), &notice) {
			record(dir, "s1", "Stop", "")
			given <- give()
		}
	}
	go session1()
	if line := handIn(alert.Incoming{ID: 5, Session: "s1", Text: "now add tests", From: "Riya"}); line != "" {
		t.Fatalf("the agent has it: %q", line)
	}
	var d struct{ Decision, Reason string }
	json.Unmarshal([]byte(<-given), &d)
	if d.Decision != "block" || !strings.HasPrefix(d.Reason, "Do this next:\n\nnow add tests\n\n(From DeviceTally") || !strings.Contains(d.Reason, "written by Riya in the Telegram chat") {
		t.Fatalf("%+v", d)
	}
	if strings.Contains(notice.String(), "now add tests") {
		t.Fatal("the notice that wakes it carries no task")
	}
	if s, _ := session("s1"); s.State != "working" || s.Prompt != "now add tests" {
		t.Fatalf("%+v", s)
	}

	// While it works a reply waits, and is given when it stops.
	if line := handIn(alert.Incoming{ID: 7, Session: "s1", Text: "and commit", From: "Riya"}); !strings.Contains(line, "api is still working") {
		t.Fatal(line)
	}
	handIn(alert.Incoming{ID: 6, Session: "s1", Text: "run the linter", From: "Riya"})
	record(dir, "s1", "Stop", "")
	if got := give(); !strings.Contains(got, `run the linter\n\nand commit\n\n(From`) || len(waiting("s1")) != 0 {
		t.Fatalf("both, in the order they came, once: %q", got)
	}

	// From a terminal or the app, by the project's name: the session that stopped, not the one at work.
	record(dir, "s1", "Stop", "")
	record(dir, "s2", "UserPromptSubmit", "something else")
	go session1()
	if said, err := capture(t, func() error { return tellCmd([]string{"API", "release", "it"}) }); err != nil || said != "✓ api has it\n" {
		t.Fatal(said, err)
	}
	if got := <-given; !strings.Contains(got, `release it\n\n(From DeviceTally`) || !strings.Contains(got, "typed on this computer") {
		t.Fatalf("%q", got)
	}
	if err := tellCmd([]string{"nowhere", "x"}); err == nil || !strings.Contains(err.Error(), "no open agent") {
		t.Fatal(err)
	}

	// Turned off: a hook that waits already stops listening too.
	record(dir, "s1", "Stop", "")
	go func() { woke <- replyHook(strings.NewReader(stop), io.Discard) }()
	for !fileExists(waitingFile("s1")) {
		time.Sleep(time.Millisecond)
	}
	capture(t, func() error { return replyCmd([]string{"off"}) })
	if <-woke {
		t.Fatal("woke after it was turned off")
	}
	if b, _ := os.ReadFile(settings); strings.Contains(string(b), "reply-") || strings.Contains(string(b), "approve-hook") || !hooks.UserHasOurs(settings) {
		t.Fatalf("off takes all three out and leaves the rest:\n%s", b)
	}
}

// Where a reply can't go, the chat hears why, and nothing is left behind to surprise anyone later.
func TestAReplyThatCannotArriveSaysWhy(t *testing.T) {
	dir, _ := home(t)
	handOver = 50 * time.Millisecond
	record(dir, "asks", "UserPromptSubmit", "x")
	record(dir, "asks", "PermissionRequest", "")
	record(dir, "deaf", "UserPromptSubmit", "x")
	record(dir, "deaf", "Stop", "")
	record(dir, "shut", "UserPromptSubmit", "x")
	record(dir, "shut", "Stop", "")
	record(dir, "shut", "SessionEnd", "")
	if list := openSessions(); len(list) != 2 {
		t.Fatalf("a closed session is not one to be told: %+v", list)
	}
	for id, want := range map[string]string{"gone": "closed", "shut": "closed", "../s1": "closed", "": "isn't about an agent", "asks": "its own question first", "deaf": "Nothing was passed on", "test": "Replies work"} {
		if line := handIn(alert.Incoming{ID: 1, Session: id, Text: "go on"}); !strings.Contains(line, want) {
			t.Errorf("%q: %q", id, line)
		}
	}
	if left, _ := filepath.Glob(filepath.Join(inboxDir(), "*")); len(left) != 0 {
		t.Fatal(left)
	}
}

// The message about a finished agent says enough to decide what is next, without secrets, and is
// the only one: its open question is not told twice.
func TestTheMessageToReplyTo(t *testing.T) {
	dir, _ := home(t)
	sent := telegramChat(t)
	os.WriteFile(alert.Path(dir), []byte(`{"telegram":{"token":"T","chat":"-42"},"reply":true}`), 0o600)
	transcript := filepath.Join(dir, "t.jsonl")
	line := func(v any) string { b, _ := json.Marshal(v); return string(b) + "\n" }
	os.WriteFile(transcript, []byte(
		line(map[string]any{"type": "user", "version": "2.1.358", "message": map[string]any{"role": "user", "content": "fix the login"}})+
			line(map[string]any{"type": "assistant", "version": "2.1.358", "message": map[string]any{"role": "assistant", "model": "m", "content": []any{map[string]any{"type": "text", "text": "Looking."}}}})+
			line(map[string]any{"type": "assistant", "version": "2.1.358", "message": map[string]any{"role": "assistant", "model": "m", "content": []any{map[string]any{"type": "text", "text": "## Fixed\n\n**Two** files changed, see [the log](https://x.y/log).\n\n| File | Lines |\n|---|---|\n| `a.go` | 3 |\n\nAPI_TOKEN=abcdef1234567890"}}}})), 0o600)
	activity.Record(activity.Dir(dir), activity.Hook{Event: "UserPromptSubmit", SessionID: "s1", Cwd: "/home/me/api", Prompt: "fix the login", Transcript: transcript}, 1)
	record(dir, "s1", "Stop", "")
	args := []string{"send", "--project", "api", "--session", "s1", "--computer", "mac", "--took-s", "420", "--event"}
	if _, err := capture(t, func() error { return alertCmd(append(args, "done")) }); err != nil {
		t.Fatal(err)
	}
	want := "✓ api · done in 7 min\nfix the login\n\nFixed\n\nTwo files changed, see the log (https://x.y/log).\n\n• File · Lines\n• a.go · 3\n\nAPI_TOKEN=[REDACTED]\n\nmac\nReply to tell it what to do next."
	if got := sent(); len(got) != 1 || got[0] != want {
		t.Fatalf("%q", got)
	}
	if v := activity.Version(transcript); v != "2.1.358" || !wakes(transcript) || !olderThan("2.1.99", "2.1.287") || olderThan("2.2", "2.1.287") {
		t.Fatal(v)
	}
	record(dir, "s1", "PermissionRequest", "")
	done := askedOnPhone("s1")
	capture(t, func() error { return alertCmd(append(args, "needs_you")) })
	if len(sent()) != 1 {
		t.Fatalf("its question is on the phone already: %q", sent())
	}
	done()
	capture(t, func() error { return alertCmd(append(args, "needs_you")) })
	if len(sent()) != 2 {
		t.Fatalf("%q", sent())
	}
}

// An agent's questions are answered from the chat, the way the tool takes answers.
func TestQuestionsAreAnsweredFromTheChat(t *testing.T) {
	dir, _ := home(t)
	awayPoll = 10 * time.Millisecond
	reply := func(id, to int, text string) string {
		return fmt.Sprintf(`{"update_id":%d,"message":{"message_id":%d,"text":%q,"chat":{"id":-42},"from":{"first_name":"Riya"},"reply_to_message":{"message_id":%d}}}`, id, 90+id, text, to)
	}
	sent := telegramChat(t, reply(1, 1, "2"))
	os.WriteFile(alert.Path(dir), []byte(`{"telegram":{"token":"T","chat":"-42"},"approve":true}`), 0o600)
	in := `{"hook_event_name":"PermissionRequest","session_id":"s1","tool_name":"AskUserQuestion","cwd":"/home/me/api","tool_input":{"questions":[{"question":"Which colour?","header":"Colour","options":[{"label":"Red","description":"warm"},{"label":"Blue"}],"multiSelect":false}]}}`
	time.AfterFunc(50*time.Millisecond, func() { os.WriteFile(filepath.Join(dir, "away"), nil, 0o600) }) // you leave while it is asked
	var out bytes.Buffer
	approveHook(strings.NewReader(in), &out)
	var got struct {
		Out struct {
			Decision struct {
				Behavior string `json:"behavior"`
				Input    struct {
					Questions []map[string]any  `json:"questions"`
					Answers   map[string]string `json:"answers"`
				} `json:"updatedInput"`
			} `json:"decision"`
		} `json:"hookSpecificOutput"`
	}
	json.Unmarshal(out.Bytes(), &got)
	first := sent()[0]
	if d := got.Out.Decision; d.Behavior != "allow" || len(d.Input.Questions) != 1 || d.Input.Answers["Which colour?"] != "Blue" {
		t.Fatalf("%q", out.String())
	}
	// Two options that look the same without their secrets are still two.
	telegramChat(t, reply(1, 1, "2"))
	d := askQuestions(context.Background(), alert.Telegram{Token: "T", Chat: "-42"}, "api", "mac", json.RawMessage(`{"questions":[{"question":"Which?","options":[{"label":"TOKEN=short-lived"},{"label":"TOKEN=permanent"}]}]}`))
	if a := d["updatedInput"].(map[string]any)["answers"].(map[string]string)["Which?"]; a != "TOKEN=permanent" {
		t.Fatal(a)
	}
	if s := first; !strings.Contains(s, "? api asks\nWhich colour?\n\n1. Red: warm\n2. Blue\n") {
		t.Fatalf("%q", s)
	}
}

// No hook runs when a permission is answered or a turn is stopped: the transcript tells.
func TestTheStateIsTheOneNow(t *testing.T) {
	dir, _ := home(t)
	transcript := filepath.Join(dir, "t.jsonl")
	say := func(kind, text string) {
		b, _ := json.Marshal(map[string]any{"type": kind, "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": text}}}})
		os.WriteFile(transcript, append(b, '\n'), 0o600)
		later := time.Now().Add(time.Minute)
		os.Chtimes(transcript, later, later)
	}
	at := func(event string) {
		activity.Record(activity.Dir(dir), activity.Hook{Event: event, SessionID: "s1", Cwd: "/home/me/api", Prompt: "x", Transcript: transcript}, time.Now().UnixMilli())
	}
	at("UserPromptSubmit")
	at("PermissionRequest")
	if s, _ := session("s1"); s.State != "waiting" {
		t.Fatal(s.State)
	}
	say("assistant", "Running it.")
	if s, _ := session("s1"); s.State != "working" {
		t.Fatal("answered, so it works again:", s.State)
	}
	done := asks("s1") // another tool finished meanwhile: its question is still open
	if s, _ := session("s1"); s.State != "waiting" {
		t.Fatal(s.State)
	}
	done()
	say("user", "[Request interrupted by user]")
	if s, ok := session("s1"); !ok || s.State != "done" {
		t.Fatal("stopped, so it waits for you:", s.State)
	}
}

// A secret longer than what is shown is recognised before the text is cut.
func TestSecretsAreRedactedBeforeTheCut(t *testing.T) {
	dir, _ := home(t)
	transcript := filepath.Join(dir, "t.jsonl")
	b, _ := json.Marshal(map[string]any{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": "-----BEGIN PRIVATE KEY-----\n" + strings.Repeat("MIIabc123\n", 300) + "-----END PRIVATE KEY-----"}}}})
	os.WriteFile(transcript, append(b, '\n'), 0o600)
	if text := agentText(alert.Message{Computer: "mac"}, activity.Status{State: "done", Project: "api", Transcript: transcript}); strings.Contains(text, "MIIabc") || !strings.Contains(text, "[REDACTED]") {
		t.Fatalf("%q", text)
	}
}

func TestPlainText(t *testing.T) {
	if got := plain("one two three four", 10); got != "one two …" {
		t.Fatalf("%q", got)
	}
	if got := plain("```sh\nnpm test\n```\n[a](b.go) and `x`", 100); got != "npm test\na and x" {
		t.Fatalf("%q", got)
	}
}
