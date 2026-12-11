package activity

import (
	"encoding/json"
	"fmt"
	"os"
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
		`"compactions":1,"lines_added":0,"lines_removed":0,"cost_usd":0.02,"instructions":[]}`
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
		`"instructions":["/srv/shared/CLAUDE.md","~` + string(filepath.Separator) + `work` + string(filepath.Separator) + `CLAUDE.md"]}`
	if got := asJSON(ReadDetail(transcript)); got != strings.ReplaceAll(want, `\`, `\\`) {
		t.Errorf("\n got %s\nwant %s", got, want)
	}
	// No transcript to read: empty, not null.
	if got := asJSON(ReadDetail(filepath.Join(dir, "gone.jsonl"))); !strings.Contains(got, `"tools":[],"tool_calls":0,"files":[]`) {
		t.Error(got)
	}
}
