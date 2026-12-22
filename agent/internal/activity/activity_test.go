package activity

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func read(t *testing.T, dir, session string) Status {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(dir, session+".json"))
	if err != nil {
		t.Fatal(err)
	}
	var s Status
	json.Unmarshal(b, &s)
	return s
}

func TestStatesFollowClaudeCode(t *testing.T) {
	dir := t.TempDir()
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "s1", Cwd: "/work/devicetally"}, 1000)
	if s := read(t, dir, "s1"); s.State != "working" || s.Project != "devicetally" || s.Since != 1000 {
		t.Fatalf("prompt → working, got %+v", s)
	}
	Record(dir, Hook{Event: "Notification", SessionID: "s1", Message: "Claude needs your permission to use Bash"}, 2000)
	if s := read(t, dir, "s1"); s.State != "waiting" {
		t.Fatalf("permission request → waiting, got %+v", s)
	}
	Record(dir, Hook{Event: "Stop", SessionID: "s1"}, 3000)
	if s := read(t, dir, "s1"); s.State != "done" || s.Since != 3000 || s.Project != "devicetally" || s.Started != 1000 {
		t.Fatalf("stop → done (project kept), got %+v", s)
	}
	// Claude Code's "still waiting for your input" reminder after a finished task isn't a new question.
	Record(dir, Hook{Event: "Notification", SessionID: "s1", Message: "Claude is waiting for your input"}, 4000)
	if s := read(t, dir, "s1"); s.State != "done" {
		t.Fatalf("idle reminder keeps done, got %+v", s)
	}
	// Other events and bad session ids write nothing.
	Record(dir, Hook{Event: "SessionStart", SessionID: "s2"}, 5000)
	Record(dir, Hook{Event: "Stop", SessionID: "../escape"}, 5000)
	if entries, _ := os.ReadDir(dir); len(entries) != 1 {
		t.Fatalf("only s1 should exist, got %d files", len(entries))
	}
}

func TestKeepsThePromptStartForTheFinishedNotification(t *testing.T) {
	dir := t.TempDir()
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "s2", Prompt: "  fix the\nmenu bar   freeze "}, 1000)
	Record(dir, Hook{Event: "Stop", SessionID: "s2"}, 2000)
	if s := read(t, dir, "s2"); s.Prompt != "fix the menu bar freeze" {
		t.Fatalf("prompt kept through Stop, one line, got %q", s.Prompt)
	}
	long := "ü" + fmt.Sprintf("%0200d", 0)
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "s2", Prompt: long}, 3000)
	if p := []rune(read(t, dir, "s2").Prompt); len(p) != 80 || p[79] != '…' {
		t.Fatalf("long prompt cut to 80 characters, got %d", len(p))
	}
}

// The VS Code extension sends PermissionRequest (no Notification) for a permission prompt; newer
// Claude Code labels its notifications; closing a session mid-task leaves nothing "working".
func TestPermissionPromptsAndClosedSessions(t *testing.T) {
	dir := t.TempDir()
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "v", Transcript: "/c/projects/p/v.jsonl"}, 1000)
	Record(dir, Hook{Event: "PermissionRequest", SessionID: "v"}, 2000)
	if s := read(t, dir, "v"); s.State != "waiting" || s.Transcript != "/c/projects/p/v.jsonl" {
		t.Fatalf("permission request → waiting (transcript kept), got %+v", s)
	}
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "v"}, 3000)
	Record(dir, Hook{Event: "Notification", SessionID: "v", Kind: "idle_prompt", Message: "Claude needs your attention"}, 4000)
	if s := read(t, dir, "v"); s.State != "working" {
		t.Fatalf("an idle reminder isn't a question, got %+v", s)
	}
	Record(dir, Hook{Event: "Notification", SessionID: "v", Kind: "permission_prompt", Message: "Claude needs your permission"}, 5000)
	if s := read(t, dir, "v"); s.State != "waiting" {
		t.Fatalf("permission_prompt → waiting, got %+v", s)
	}
	Record(dir, Hook{Event: "SessionEnd", SessionID: "v"}, 6000)
	if _, err := os.Stat(filepath.Join(dir, "v.json")); !os.IsNotExist(err) {
		t.Fatal("a session closed mid-task is removed")
	}
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "d"}, 1000)
	Record(dir, Hook{Event: "Stop", SessionID: "d"}, 2000)
	Record(dir, Hook{Event: "SessionEnd", SessionID: "d"}, 3000)
	if s := read(t, dir, "d"); s.State != "done" || s.Since != 2000 {
		t.Fatalf("a finished session keeps its ✓ after closing, got %+v", s)
	}
}

// Same cases as the app's a_stopped_turn_isnt_working_and_an_answered_prompt_is, on the same fixture.
func TestListLeavesOutStoppedTurns(t *testing.T) {
	dir := t.TempDir()
	stoppedT := filepath.Join(dir, "stopped.jsonl")
	b, err := os.ReadFile("../../../fixtures/transcripts/interrupted.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	os.WriteFile(stoppedT, b, 0o600)
	answered := filepath.Join(dir, "answered.jsonl")
	os.WriteFile(answered, []byte(`{"type":"assistant","message":{"content":[{"type":"text","text":"ok"}]}}`+"\n"), 0o600)
	later := time.Now().UnixMilli() + 60_000
	write := func(id, state, transcript string, since int64) {
		b, _ := json.Marshal(Status{State: state, Since: since, Transcript: transcript})
		os.WriteFile(filepath.Join(dir, id+".json"), b, 0o600)
	}
	write("stopped-working", "working", stoppedT, 0)
	write("stopped-waiting", "waiting", stoppedT, 0)
	write("answered", "waiting", answered, 1)
	write("long-tool-call", "working", stoppedT, later) // not written since the last hook: unchanged
	write("done", "done", stoppedT, 2)
	write("codex", "done", "", 3)
	got := map[string]string{}
	for _, s := range List(dir) {
		got[s.ID] = s.State
	}
	want := map[string]string{"answered": "working", "long-tool-call": "working", "done": "done", "codex": "done"}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

// hookFixture is a hook's input as Claude Code sends it, from fixtures/hooks.
func hookFixture(t *testing.T, name string) Hook {
	t.Helper()
	b, err := os.ReadFile("../../../fixtures/hooks/" + name)
	if err != nil {
		t.Fatal(err)
	}
	var h Hook
	if err := json.Unmarshal(b, &h); err != nil {
		t.Fatal(err)
	}
	return h
}

// Claude Code runs UserPromptSubmit for messages it generates too (a subagent reporting back, a
// background task's notification): those continue the task, they aren't the person's prompt.
func TestGeneratedMessagesAreNotThePrompt(t *testing.T) {
	dir := t.TempDir()
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "s-hooks", Prompt: "<ide_opened_file>The user opened the file /home/dev/work/repo/internal/a/very/long/path/to/a/file/named/login_test.go in the IDE.</ide_opened_file> fix the login test"}, 1000)
	if s := read(t, dir, "s-hooks"); s.Prompt != "fix the login test" {
		t.Fatalf("editor markup is left out before the cut, got %q", s.Prompt)
	}
	Record(dir, Hook{Event: "Stop", SessionID: "s-hooks"}, 2000)
	Record(dir, hookFixture(t, "prompt-handback.json"), 3000)
	if s := read(t, dir, "s-hooks"); s.State != "working" || s.Since != 3000 || s.Started != 1000 || s.Prompt != "fix the login test" {
		t.Fatalf("a hand-back continues the task (working, same prompt and start), got %+v", s)
	}
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "s-hooks", Prompt: "<task-notification>\n<task-id>b1</task-id>\n</task-notification>"}, 3500)
	if s := read(t, dir, "s-hooks"); s.Started != 1000 || s.Prompt != "fix the login test" {
		t.Fatalf("a task notification continues the task, got %+v", s)
	}
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "s-hooks", Prompt: "<command-name>/review</command-name>\n<command-message>review</command-message>\n<command-args>agent/</command-args>"}, 4000)
	if s := read(t, dir, "s-hooks"); s.Started != 4000 || s.Prompt != "/review agent/" {
		t.Fatalf("a slash command shows as typed, got %+v", s)
	}
	// Nothing before it to keep: the generated message starts the clock, with no prompt.
	Record(dir, hookFixture(t, "prompt-handback.json"), 5000)
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "fresh", Prompt: "<task-notification>\n<task-id>b1</task-id>\n</task-notification>"}, 5000)
	if s := read(t, dir, "fresh"); s.State != "working" || s.Started != 5000 || s.Prompt != "" {
		t.Fatalf("got %+v", s)
	}
}

func TestTypedTellsThePersonsPromptFromGeneratedOnes(t *testing.T) {
	b, err := os.ReadFile("../../../fixtures/prompts.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Prompt, Text string
		Typed        bool
	}
	if err := json.Unmarshal(b, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		if text, typed := Typed(c.Prompt); text != c.Text || typed != c.Typed {
			t.Errorf("%q: got %q %v, want %q %v", c.Prompt, text, typed, c.Text, c.Typed)
		}
	}
}

// A turn that ends while its background subagents still run isn't done: Claude Code is woken when
// they report back. A background shell (a dev server) may never end, so it doesn't count.
func TestStopWithAgentsStillRunningKeepsWorking(t *testing.T) {
	dir := t.TempDir()
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "s-hooks", Prompt: "find the hook code"}, 1000)
	Record(dir, hookFixture(t, "stop-background.json"), 2000)
	if s := read(t, dir, "s-hooks"); s.State != "working" || s.Started != 1000 || s.Prompt != "find the hook code" || s.Project != "repo" {
		t.Fatalf("subagents still running → working, got %+v", s)
	}
	Record(dir, hookFixture(t, "prompt-handback.json"), 3000)
	Record(dir, hookFixture(t, "stop-shell.json"), 4000)
	if s := read(t, dir, "s-hooks"); s.State != "done" || s.Since != 4000 || s.Started != 1000 {
		t.Fatalf("only a background shell left → done, got %+v", s)
	}
}

func TestProjectStaysWhereTheSessionStarted(t *testing.T) {
	dir := t.TempDir()
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "s1", Cwd: "/work/shop", Prompt: "build"}, 1000)
	Record(dir, Hook{Event: "Stop", SessionID: "s1", Cwd: "/work/shop/app"}, 2000) // after a `cd app`
	if got := read(t, dir, "s1").Project; got != "shop" {
		t.Fatalf("project = %q, want shop (a cd into a subfolder is not another project)", got)
	}
}

// Where a session lives, so the app can bring its window forward: the folder it started in and the
// app its hooks run in. Both are in what `agents --json` prints (the file as it is).
func TestKeepsTheStartFolderAndTheAppItRunsIn(t *testing.T) {
	dir := t.TempDir()
	got := Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "s1", Cwd: "/work/shop", App: "com.microsoft.VSCode"}, 1000)
	if got.Cwd != "/work/shop" || got.App != "com.microsoft.VSCode" || got.State != "working" {
		t.Fatalf("Record returns what it wrote: %+v", got)
	}
	Record(dir, Hook{Event: "PermissionRequest", SessionID: "s1", Cwd: "/work/shop/app"}, 2000) // after a `cd app`, no app known
	if s := read(t, dir, "s1"); s.Cwd != "/work/shop" || s.App != "com.microsoft.VSCode" || s.Project != "shop" {
		t.Fatalf("the first folder and the last known app stay: %+v", s)
	}
	Record(dir, Hook{Event: "Stop", SessionID: "s1", App: "com.mitchellh.ghostty"}, 3000) // resumed in another terminal
	b, _ := os.ReadFile(filepath.Join(dir, "s1.json"))
	if want := `{"state":"done","since":3000,"project":"shop","cwd":"/work/shop","root":"/work/shop","app":"com.mitchellh.ghostty","started":1000}`; string(b) != want {
		t.Fatalf("got %s\nwant %s", b, want)
	}
	if s := List(dir); len(s) != 1 || s[0].Cwd != "/work/shop" || s[0].App != "com.mitchellh.ghostty" {
		t.Fatalf("%+v", s)
	}
	// Neither known (Codex's notify, an older hook): left out, not empty strings.
	Record(dir, Hook{Event: "Stop", SessionID: "codex-1", Tool: "codex"}, 1000)
	if b, _ := os.ReadFile(filepath.Join(dir, "codex-1.json")); string(b) != `{"state":"done","since":1000,"project":"","tool":"codex"}` {
		t.Fatalf("%s", b)
	}
	// An event that changes nothing returns the session as it stands.
	if got := Record(dir, Hook{Event: "Notification", SessionID: "s1", Kind: "idle_prompt"}, 4000); got.State != "done" || got.Since != 3000 {
		t.Fatalf("%+v", got)
	}
}

// The name on a notice must be the project the person knows, whatever folder the agent is in when
// its record is made: the repository's folder, also for a session started in a subfolder, for one
// whose record is made anew after a `cd`, and for an agent worktree.
func TestProjectIsNamedAfterItsRepository(t *testing.T) {
	work := t.TempDir()
	repo := filepath.Join(work, "shop")
	os.MkdirAll(filepath.Join(repo, ".git"), 0o700)
	os.MkdirAll(filepath.Join(repo, "app", "src"), 0o700)
	os.MkdirAll(filepath.Join(repo, ".claude", "worktrees", "agent-a1b2"), 0o700)
	os.MkdirAll(filepath.Join(work, "notes"), 0o700) // not a repository
	dir := t.TempDir()

	// Started in a subfolder of the repository.
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "sub", Cwd: filepath.Join(repo, "app")}, 1000)
	if s := read(t, dir, "sub"); s.Project != "shop" || s.Root != repo || s.Cwd != filepath.Join(repo, "app") {
		t.Fatalf("started in shop/app: %+v", s)
	}
	// An agent's worktree belongs to its repository.
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "wt", Cwd: filepath.Join(repo, ".claude", "worktrees", "agent-a1b2")}, 1000)
	if s := read(t, dir, "wt"); s.Project != "shop" {
		t.Fatalf("worktree: %+v", s)
	}
	// A git worktree made elsewhere names its repository in its .git file.
	other := filepath.Join(work, "shop-fix")
	os.MkdirAll(other, 0o700)
	os.WriteFile(filepath.Join(other, ".git"), []byte("gitdir: "+filepath.ToSlash(repo)+"/.git/worktrees/shop-fix\n"), 0o600)
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "gwt", Cwd: other}, 1000)
	if s := read(t, dir, "gwt"); s.Project != "shop" {
		t.Fatalf("git worktree: %+v", s)
	}
	// No repository: the folder itself.
	Record(dir, Hook{Event: "UserPromptSubmit", SessionID: "plain", Cwd: filepath.Join(work, "notes")}, 1000)
	if s := read(t, dir, "plain"); s.Project != "notes" {
		t.Fatalf("no repository: %+v", s)
	}
	// The record is made anew in the middle of a session (it was cleared), while the agent sits in
	// a deep subfolder: the transcript still says where the session started.
	tr := filepath.Join(work, "t.jsonl")
	os.WriteFile(tr, []byte(`{"type":"summary"}`+"\n"+`{"type":"user","cwd":"`+filepath.ToSlash(repo)+`"}`+"\n"), 0o600)
	Record(dir, Hook{Event: "Stop", SessionID: "anew", Cwd: filepath.Join(repo, "app", "src"), Transcript: tr}, 5000)
	if s := read(t, dir, "anew"); s.Project != "shop" || filepath.ToSlash(s.Cwd) != filepath.ToSlash(repo) {
		t.Fatalf("made anew after a cd: %+v", s)
	}
}
