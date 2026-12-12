package activity

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func asJSON(v any) string {
	var b strings.Builder
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	e.Encode(v)
	return strings.TrimSpace(b.String())
}

// fixtures/transcripts/detail.jsonl: an earlier task, then the current one with a skill, todos,
// edits, a subagent (its lines in the same file), an MCP tool, a compaction, and messages Claude Code
// generated in between (a task notification, a hand-back, a compaction summary, a reminder, the
// interruption), none of which starts a new task.
func TestDetailCountsTheCurrentTask(t *testing.T) {
	want := `{"model":"claude-sonnet-5-5","context_tokens":43012,` +
		`"tools":[{"name":"Bash","count":2},{"name":"Edit","count":2},{"name":"TodoWrite","count":2},{"name":"Write","count":2},` +
		`{"name":"Agent","count":1},{"name":"Grep","count":1},{"name":"NotebookEdit","count":1},{"name":"Read","count":1},` +
		`{"name":"Skill","count":1},{"name":"Task","count":1},{"name":"mcp__github__search_issues","count":1}],"tool_calls":15,` +
		`"files":[{"path":"agent/cli.go","edits":2},{"path":"agent/context.go","edits":1},{"path":"nb/report.ipynb","edits":1},{"path":"notes.txt","edits":1}],` +
		`"skills":["dataviz"],"subagents":[{"type":"Explore","description":"Check the tests","count":2}],"mcp":[{"server":"github","count":1}],` +
		`"todos":{"done":2,"doing":1,"todo":0,"current":"Writing the tests"},` +
		`"last":{"tool":"Bash","what":"for f in agent/internal/*/; do go vet ./$f... && echo vette…","at":1796122945000},` +
		`"compactions":1,"lines_added":0,"lines_removed":0,"cost_usd":0.02,"instructions":[],` +
		// The tests ran (and passed) before the five edits; nothing was said after the prompt.
		`"proof":{"tests":"stale","command":"go test ./...","edits_after":5,"test_files_edited":0},"conflicts":[]}`
	for _, size := range []int64{1 << 20, 97} { // 97: every line spans several reads
		chunk = size
		if got := asJSON(ReadDetail("../../../fixtures/transcripts/detail.jsonl")); got != want {
			t.Errorf("read %d bytes at a time:\n got %s\nwant %s", size, got, want)
		}
	}
	chunk = 1 << 20
	if cwd := Cwd("../../../fixtures/transcripts/detail.jsonl"); cwd != "/home/dev/work/repo" {
		t.Errorf("cwd %q", cwd)
	}
}

// line is one transcript line at a number of seconds into the session.
func line(sec int, kind string, rest string) string {
	at := time.Date(2026, 12, 1, 9, 0, sec, 0, time.UTC).Format("2006-01-02T15:04:05.000Z")
	return fmt.Sprintf(`{"type":%q,"timestamp":%q,"cwd":"/home/dev/work/repo",%s}`, kind, at, rest) + "\n"
}

func use(name, input string) string {
	return `"message":{"model":"claude-sonnet-5-5","content":[{"type":"tool_use","name":"` + name + `","input":` + input + `}],"usage":{"input_tokens":5,"cache_read_input_tokens":100}}`
}

func TestDetailOfALongSession(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	dir := t.TempDir()
	transcript := filepath.Join(dir, "s.jsonl")
	instructions := func(path string) string {
		b, _ := json.Marshal(path)
		return `"attachment":{"type":"instructions","files":[{"path":` + string(b) + `,"type":"Project","content":"SECRET RULES"}]}`
	}
	big := line(3, "user", `"toolUseResult":{},"message":{"content":[{"type":"tool_result","content":"`+strings.Repeat("x", 3<<20)+`"}]}`)
	os.WriteFile(transcript, []byte(
		line(0, "user", `"message":{"content":"start"}`)+
			line(1, "attachment", instructions(filepath.Join(home, "work", "CLAUDE.md")))+
			line(2, "assistant", use("Bash", `{"command":"ls"}`))+
			big+big+big+ // 9 MB: the prompt above is out of reach
			`{"type":"ai-title","aiTitle":"Old title"}`+"\n"+
			`{"type":"cost-state","totalCostUSD":1.5,"totalLinesAdded":7,"totalLinesRemoved":2}`+"\n"+ // stale: work went on after it
			line(4, "attachment", instructions("/srv/shared/CLAUDE.md"))+
			line(5, "user", `"message":{"content":"<ide_selection>x</ide_selection> now the tests"},"origin":{"kind":"human"}`)+
			`{"type":"ai-title","aiTitle":"Add the tests"}`+"\n"+
			line(6, "assistant", use("Read", `{"file_path":"/home/dev/work/repo/a_test.go"}`))+
			line(7, "assistant", `"message":{"model":"<synthetic>","content":[{"type":"text","text":"API Error"}],"usage":{"input_tokens":0}}`)+
			`{"type":"assistant","timestamp":"2026-12-01T09:00:08.000Z","message":{"content":[{"type":"tool_use","name":"Ed`), // still being written
		0o600)
	// Subagents' own transcripts: what they did since the prompt counts, what they did before doesn't.
	sub := filepath.Join(dir, "s", "subagents")
	os.MkdirAll(sub, 0o700)
	os.WriteFile(filepath.Join(sub, "agent-a1.jsonl"), []byte(
		line(2, "assistant", `"isSidechain":true,`+use("Edit", `{"file_path":"/home/dev/work/repo/old.go"}`))+
			line(6, "user", `"isSidechain":true,"message":{"content":"look into it"}`)+
			line(7, "assistant", `"isSidechain":true,`+use("Edit", `{"file_path":"/home/dev/work/repo/b.go"}`))+
			line(8, "assistant", `"isSidechain":true,`+use("mcp__plugin_tools_db__query", `{}`))),
		0o600)
	want := `{"title":"Add the tests","model":"claude-sonnet-5-5","context_tokens":105,` +
		`"tools":[{"name":"Edit","count":1},{"name":"Read","count":1},{"name":"mcp__plugin_tools_db__query","count":1}],"tool_calls":3,` +
		`"files":[{"path":"b.go","edits":1}],"skills":[],"subagents":[],"mcp":[{"server":"plugin_tools_db","count":1}],` +
		`"last":{"tool":"Read","what":"a_test.go","at":1796115606000},"compactions":0,` +
		`"instructions":["/srv/shared/CLAUDE.md","~` + string(filepath.Separator) + `work` + string(filepath.Separator) + `CLAUDE.md"],` +
		`"said":"API Error","proof":{"tests":"none","command":"","edits_after":0,"test_files_edited":0},"conflicts":[]}`
	if got := asJSON(ReadDetail(transcript)); got != strings.ReplaceAll(want, `\`, `\\`) {
		t.Errorf("\n got %s\nwant %s", got, want)
	}
	// No transcript to read: empty, not null.
	if got := asJSON(ReadDetail(filepath.Join(dir, "gone.jsonl"))); !strings.Contains(got, `"tools":[],"tool_calls":0,"files":[]`) || !strings.Contains(got, `"proof":{"tests":"none",`) || !strings.HasSuffix(got, `"conflicts":[]}`) {
		t.Error(got)
	}
}

// fixtures/transcripts/stuck-failure.jsonl: `npm test` fails four times in a row (a fifth is still
// running), after edits to src/db.ts and a test file. stuck-loop.jsonl: the same Read six times
// among other calls with no edit since; tests passed before (a later run in the background says
// nothing). stuck-not.jsonl: six equal reads with an edit in between, then four failures of four
// different calls. detail.jsonl: tests passed, then five edits.
func TestStuckProofAndLastWordsFromTheTranscript(t *testing.T) {
	for _, c := range []struct{ fixture, stuck, proof, said string }{
		{"stuck-failure", `{"reason":"same_failure","since":1796115699000,"what":"Bash · npm test","count":4}`,
			`{"tests":"failed","command":"npm test","edits_after":0,"test_files_edited":1}`,
			"The login test still fails with the same error: expected 200, got 401 I'll run it once more."},
		{"stuck-loop", `{"reason":"loop","since":1796117465000,"what":"Read · config.ts","count":6}`,
			`{"tests":"passed","command":"uv run pytest -q","edits_after":0,"test_files_edited":0}`,
			"Let me read the config again."}, // not what it thought after
		{"stuck-not", `null`, `{"tests":"failed","command":"go test ./...","edits_after":0,"test_files_edited":0}`, ""},
		{"detail", `null`, `{"tests":"stale","command":"go test ./...","edits_after":5,"test_files_edited":0}`, ""},
	} {
		d := ReadDetail("../../../fixtures/transcripts/" + c.fixture + ".jsonl")
		if got := asJSON(d.Stuck); got != c.stuck {
			t.Errorf("%s: stuck %s, want %s", c.fixture, got, c.stuck)
		}
		if got := asJSON(d.Proof); got != c.proof {
			t.Errorf("%s: proof %s, want %s", c.fixture, got, c.proof)
		}
		if d.Said != c.said {
			t.Errorf("%s: said %q, want %q", c.fixture, d.Said, c.said)
		}
	}
	// Last words are cut to 160 characters; a subagent's (older Claude Code: in the same file) aren't the session's.
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "s.jsonl"), []byte(
		line(0, "user", `"message":{"content":"go"}`)+
			line(1, "assistant", `"message":{"content":[{"type":"text","text":"`+strings.Repeat("word ", 50)+`"},{"type":"tool_use","name":"Read","input":{"file_path":"/x/y.go"}}]}`)+
			line(2, "assistant", `"isSidechain":true,"message":{"content":[{"type":"text","text":"the subagent speaking"}]}`)),
		0o600)
	if said := []rune(ReadDetail(filepath.Join(dir, "s.jsonl")).Said); len(said) != 160 || string(said[:10]) != "word word " || said[159] != '…' {
		t.Errorf("said %q", string(said))
	}
}

// session copies a fixture into dir as a session's transcript, last written `quiet` before now.
func session(t *testing.T, dir, id, fixture, project, state string, now time.Time, quiet time.Duration) Session {
	t.Helper()
	b, err := os.ReadFile("../../../fixtures/transcripts/" + fixture + ".jsonl")
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, id+".jsonl")
	os.WriteFile(path, b, 0o600)
	os.Chtimes(path, now.Add(-quiet), now.Add(-quiet))
	return Session{ID: id, Status: Status{State: state, Since: now.Add(-quiet).UnixMilli(), Project: project, Transcript: path}}
}

func TestStuckOnlyWhileWorkingAndSilentByTheClock(t *testing.T) {
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	silent := func(quiet time.Duration) string {
		return fmt.Sprintf(`{"reason":"silent","since":%d,"what":"Bash · Build and test","count":0}`, now.Add(-quiet).UnixMilli())
	}
	for _, c := range []struct {
		name, fixture, state string
		quiet                time.Duration // since the transcript was written
		hook, subagent       time.Duration // since the last hook, since a subagent wrote (0: as quiet, none)
		want                 string
	}{
		{"failing and working", "stuck-failure", "working", time.Minute, 0, 0, `{"reason":"same_failure","since":1796115699000,"what":"Bash · npm test","count":4}`},
		{"failing, long quiet too: the failure says more", "stuck-failure", "working", time.Hour, 0, 0, `{"reason":"same_failure","since":1796115699000,"what":"Bash · npm test","count":4}`},
		{"failing but waiting for an answer", "stuck-failure", "waiting", time.Minute, 0, 0, `null`},
		{"failing but done", "stuck-failure", "done", time.Minute, 0, 0, `null`},
		{"looping and working", "stuck-loop", "working", time.Minute, 0, 0, `{"reason":"loop","since":1796117465000,"what":"Read · config.ts","count":6}`},
		{"working, written a moment ago", "stuck-not", "working", 9 * time.Minute, 0, 0, `null`},
		{"working, quiet for 10 minutes", "stuck-not", "working", 10 * time.Minute, 0, 0, silent(10 * time.Minute)},
		{"working, quiet for an hour", "stuck-not", "working", time.Hour, 0, 0, silent(time.Hour)},
		{"quiet while waiting for you", "stuck-not", "waiting", time.Hour, 0, 0, `null`},
		{"quiet and done", "stuck-not", "done", time.Hour, 0, 0, `null`},
		{"quiet, but a prompt was just sent", "stuck-not", "working", time.Hour, time.Minute, 0, `null`},
		{"quiet, but a subagent is writing", "stuck-not", "working", time.Hour, 0, time.Minute, `null`},
	} {
		dir := t.TempDir()
		s := session(t, dir, "s", c.fixture, "p", c.state, now, c.quiet)
		if c.hook > 0 {
			s.Since = now.Add(-c.hook).UnixMilli()
		}
		if c.subagent > 0 {
			sub := filepath.Join(dir, "s", "subagents", "agent-a1.jsonl")
			os.MkdirAll(filepath.Dir(sub), 0o700)
			os.WriteFile(sub, nil, 0o600)
			os.Chtimes(sub, now.Add(-c.subagent), now.Add(-c.subagent))
		}
		if got := asJSON(Details([]Session{s}, now)[0].Stuck); got != c.want {
			t.Errorf("%s: %s, want %s", c.name, got, c.want)
		}
	}
	// Quiet while a tool call is still running (a long build or test run): not stuck. Once its
	// result is written and nothing follows, it is.
	dir := t.TempDir()
	build := line(0, "user", `"message":{"content":"build it"}`) +
		line(1, "assistant", `"message":{"model":"claude-sonnet-5-5","content":[{"type":"text","text":"Building."},{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"make release","description":"Build"}}]}`)
	for _, c := range []struct{ name, transcript, want string }{
		{"a call still running", build, `null`},
		{"its result written", build + line(2, "user", `"message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"ok"}]},"toolUseResult":{"stdout":"ok"}`),
			fmt.Sprintf(`{"reason":"silent","since":%d,"what":"Bash · Build","count":0}`, now.Add(-time.Hour).UnixMilli())},
	} {
		s := Session{ID: "b", Status: Status{State: "working", Since: now.Add(-time.Hour).UnixMilli(), Transcript: filepath.Join(dir, "b.jsonl")}}
		os.WriteFile(s.Transcript, []byte(c.transcript), 0o600)
		os.Chtimes(s.Transcript, now.Add(-time.Hour), now.Add(-time.Hour))
		if got := asJSON(Details([]Session{s}, now)[0].Stuck); got != c.want {
			t.Errorf("%s: %s, want %s", c.name, got, c.want)
		}
	}
	// No transcript (Codex), or one that is gone: nothing to say.
	gone := Session{ID: "g", Status: Status{State: "working", Since: 1, Transcript: filepath.Join(t.TempDir(), "gone.jsonl")}}
	if d := Details([]Session{{ID: "codex-1", Status: Status{State: "working"}}, gone}, now); d[0] != nil || d[1] == nil || d[1].Stuck != nil {
		t.Errorf("%+v", d)
	}
}

// stuck-failure.jsonl (started in web-app) and stuck-loop.jsonl (started in web-app/api) both edit
// web-app/src/db.ts.
func TestConflictsAreFilesAnotherLiveSessionEditsToo(t *testing.T) {
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	for _, c := range []struct{ name, webProject, apiState, web, api string }{
		{"both live", "web-app", "waiting", `[{"path":"src/db.ts","with":"api","with_id":"s-api"}]`, `[{"path":"db.ts","with":"web-app","with_id":"s-web"}]`},
		{"one is done: neither has a conflict", "web-app", "done", `[]`, `[]`},
		{"the same project twice: told apart by title", "api", "working", `[{"path":"src/db.ts","with":"Find the config bug","with_id":"s-api"}]`, `[{"path":"db.ts","with":"Fix the login test","with_id":"s-web"}]`},
	} {
		dir := t.TempDir()
		list := []Session{
			session(t, dir, "s-web", "stuck-failure", c.webProject, "working", now, time.Minute),
			session(t, dir, "s-api", "stuck-loop", "api", c.apiState, now, time.Minute),
			session(t, dir, "s-tool", "stuck-not", "tool", "working", now, time.Minute), // edits other files
			{ID: "codex-1", Status: Status{State: "working"}},
		}
		d := Details(list, now)
		if got := asJSON(d[0].Conflicts); got != c.web {
			t.Errorf("%s: web %s, want %s", c.name, got, c.web)
		}
		if got := asJSON(d[1].Conflicts); got != c.api {
			t.Errorf("%s: api %s, want %s", c.name, got, c.api)
		}
		if len(d[2].Conflicts) != 0 || d[3] != nil {
			t.Errorf("%s: %+v %+v", c.name, d[2].Conflicts, d[3])
		}
	}
	// Five at most, by path.
	dir := t.TempDir()
	var edits string
	for i := range 7 {
		edits += line(1+i, "assistant", use("Edit", fmt.Sprintf(`{"file_path":"/home/dev/work/repo/f%d.go"}`, i)))
	}
	for _, id := range []string{"a", "b"} {
		os.WriteFile(filepath.Join(dir, id+".jsonl"), []byte(line(0, "user", `"message":{"content":"go"}`)+edits), 0o600)
	}
	list := []Session{
		{ID: "a", Status: Status{State: "working", Since: now.UnixMilli(), Project: "repo", Transcript: filepath.Join(dir, "a.jsonl")}},
		{ID: "b", Status: Status{State: "working", Since: now.UnixMilli(), Project: "repo", Transcript: filepath.Join(dir, "b.jsonl")}},
	}
	if c := Details(list, now)[0].Conflicts; len(c) != 5 || c[0] != (Conflict{"f0.go", "repo", "b"}) || c[4].Path != "f4.go" {
		t.Errorf("%+v", c)
	}
}

func TestTestRunsAndTestFiles(t *testing.T) {
	for line, want := range map[string]string{
		"npm test":                              "npm test",
		"npm run test -- --watch=false":         "npm run test -- --watch=false",
		"pnpm run test:unit":                    "pnpm run test:unit",
		"yarn test && yarn build":               "yarn test",
		"bun test":                              "bun test",
		"npx vitest run":                        "npx vitest run",
		"pnpm vitest":                           "pnpm vitest",
		"yarn jest src/a.test.ts":               "yarn jest src/a.test.ts",
		"pnpm exec playwright test":             "pnpm exec playwright test",
		"npx mocha":                             "npx mocha",
		"node_modules/.bin/jest":                "node_modules/.bin/jest",
		"vitest":                                "vitest",
		"pytest -q tests/":                      "pytest -q tests/",
		"python -m pytest":                      "python -m pytest",
		"python3 -m unittest discover":          "python3 -m unittest discover",
		"uv run pytest":                         "uv run pytest",
		"poetry run pytest -x":                  "poetry run pytest -x",
		"tox -e py312":                          "tox -e py312",
		"cd agent && go test ./... | tail -5":   "go test ./...",
		"CI=1 timeout 300 cargo test --all":     "cargo test --all",
		"cargo nextest run":                     "cargo nextest run",
		"mvn -q verify":                         "mvn -q verify",
		"./mvnw test":                           "./mvnw test",
		"./gradlew check --info":                "./gradlew check --info",
		"gradle test":                           "gradle test",
		"bundle exec rspec":                     "bundle exec rspec",
		"bin/rails test":                        "bin/rails test",
		"vendor/bin/phpunit":                    "vendor/bin/phpunit",
		"dotnet test":                           "dotnet test",
		"swift test":                            "swift test",
		"xcodebuild -scheme App test":           "xcodebuild -scheme App test",
		"deno test":                             "deno test",
		"ctest --output-on-failure":             "ctest --output-on-failure",
		"make -j4 check":                        "make -j4 check",
		"make test":                             "make test",
		"go test " + strings.Repeat("./a ", 20): "go test ./a ./a ./a ./a ./a ./a ./a ./a ./a ./a ./a ./a ./a…",
		// Not test runs.
		"npm install":                    "",
		"npm run build":                  "",
		"npm install --save-dev jest":    "",
		"yarn add vitest":                "",
		"go build ./... && go vet ./...": "",
		"go vet ./test":                  "",
		"cargo build --tests":            "",
		"make":                           "",
		"python script.py":               "",
		`git commit -m "make test pass"`: "",
		`echo "npm test"`:                "",
		"cat test.log | grep jest":       "",
		"npx tsc --noEmit":               "",
		"":                               "",
	} {
		if got := testCommand(line); got != want {
			t.Errorf("%q: got %q, want %q", line, got, want)
		}
	}
	for path, want := range map[string]bool{
		"/w/app/src/login.test.ts": true, "/w/app/src/login.spec.js": true, "/w/app/pkg/a_test.go": true, "/w/app/test_models.py": true,
		"/w/app/tests/helpers.py": true, "/w/app/test/setup.rb": true, "/w/app/src/__tests__/a.tsx": true, "/w/app/spec/models/user.rb": true,
		`C:\w\app\tests\a.cs`: true,
		"/w/app/src/login.ts": false, "/w/app/latest/a.go": false, "/w/app/contest.py": false, "/w/app/test_data.json": false, "/w/app/testing.go": false,
	} {
		if testFile(path) != want {
			t.Errorf("testFile(%q) != %v", path, want)
		}
	}
}

func TestGitStatus(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git isn't installed")
	}
	dir := t.TempDir()
	if GitStatus(dir) != nil || GitStatus("") != nil || GitStatus(filepath.Join(dir, "gone")) != nil {
		t.Fatal("not a work tree: nothing")
	}
	git := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-c", "user.name=Dev", "-c", "user.email=dev@example.com", "-c", "commit.gpgsign=false"}, args...)...)
		cmd.Dir = dir
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v %s", args, err, out)
		}
	}
	git("init", "-q", "-b", "work")
	os.WriteFile(filepath.Join(dir, "a.txt"), []byte("a"), 0o600)
	if got := asJSON(GitStatus(dir)); got != `{"branch":"work","changed":0,"untracked":1}` {
		t.Fatalf("before the first commit: %s", got)
	}
	git("add", "a.txt")
	git("commit", "-q", "-m", "first")
	os.WriteFile(filepath.Join(dir, "a.txt"), []byte("b"), 0o600)
	os.WriteFile(filepath.Join(dir, "b.txt"), []byte("b"), 0o600)
	os.WriteFile(filepath.Join(dir, "c.txt"), []byte("c"), 0o600)
	git("add", "c.txt")
	sub := filepath.Join(dir, "sub")
	os.Mkdir(sub, 0o700)
	if got := asJSON(GitStatus(sub)); got != `{"branch":"work","changed":2,"untracked":1}` { // from a folder inside it too
		t.Fatalf("%s", got)
	}
	git("checkout", "-q", "--detach")
	if got := GitStatus(dir); got == nil || got.Branch != "HEAD" {
		t.Fatalf("no branch checked out: %+v", got)
	}
}
