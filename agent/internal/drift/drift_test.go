package drift

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func asJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// now is a week after the fixtures' last day.
var now = time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC)

// home copies fixtures/drift (a Claude config folder with two sessions and a subagent's file) to a
// folder of its own, the files last changed on the days they end, s-two last.
func home(t *testing.T) (claude, cache string) {
	t.Helper()
	dir := t.TempDir()
	claude = filepath.Join(dir, ".claude")
	if err := os.CopyFS(claude, os.DirFS("../../../fixtures/drift")); err != nil {
		t.Fatal(err)
	}
	for i, name := range []string{"s-one/subagents/agent-a1.jsonl", "s-one.jsonl", "s-two.jsonl"} {
		at := time.Date(2026, 12, 3, 11, i, 0, 0, time.UTC)
		if err := os.Chtimes(transcript(claude, name), at, at); err != nil {
			t.Fatal(err)
		}
	}
	return claude, filepath.Join(dir, "state", "drift-cache.json")
}

func transcript(claude, name string) string {
	return filepath.Join(claude, "projects", "-home-dev-work-repo", filepath.FromSlash(name))
}

// counting makes every transcript read count its bytes, and returns the count since the last call.
func counting(t *testing.T) func() int64 {
	var n int64
	open = func(path string) (io.ReadCloser, error) {
		f, err := os.Open(path)
		return struct {
			io.Reader
			io.Closer
		}{io.TeeReader(f, writer(func(p []byte) { n += int64(len(p)) })), f}, err
	}
	t.Cleanup(func() { open = func(path string) (io.ReadCloser, error) { return os.Open(path) } })
	return func() int64 { defer func() { n = 0 }(); return n }
}

type writer func(p []byte)

func (w writer) Write(p []byte) (int, error) { w(p); return len(p), nil }

// fixtures/drift: s-one starts on Claude Code 2.1.316 with Opus (a reply written as two lines, a
// failed Grep, a prompt typed while it worked, a declined Bash and the stop after it), is compacted
// two days later on 2.1.318 and goes on with another model after /model (an empty thinking block, a
// <synthetic> line, a stop); its subagent's file has two reads, one failed; s-two is a short session.
// Messages Claude Code generated (task notifications, the compaction summary, a local command's
// output) are not prompts.
const want = `{"days":30,"partial":false,"models":["claude-opus-5-5","claude-fable-5-2","claude-haiku-5-5"],"series":[` +
	`{"day":"2026-12-01","model":"claude-opus-5-5","sessions":1,"turns":6,"prompts":2,"tool_calls":4,"tool_errors":2,"reads":2,"edits":1,"interrupts":1,"compactions":0,"out_tokens":310,"thinking_chars":25},` +
	`{"day":"2026-12-03","model":"claude-fable-5-2","sessions":1,"turns":3,"prompts":2,"tool_calls":2,"tool_errors":0,"reads":0,"edits":1,"interrupts":1,"compactions":0,"out_tokens":300,"thinking_chars":0},` +
	`{"day":"2026-12-03","model":"claude-haiku-5-5","sessions":0,"turns":0,"prompts":0,"tool_calls":2,"tool_errors":1,"reads":2,"edits":0,"interrupts":0,"compactions":0,"out_tokens":0,"thinking_chars":0},` +
	`{"day":"2026-12-03","model":"claude-opus-5-5","sessions":1,"turns":2,"prompts":1,"tool_calls":1,"tool_errors":0,"reads":1,"edits":0,"interrupts":0,"compactions":1,"out_tokens":85,"thinking_chars":0}],` +
	`"versions":[{"version":"2.1.316","first_day":"2026-12-01"},{"version":"2.1.318","first_day":"2026-12-03"}],"summary":[]}`

func TestCountsByDayAndModel(t *testing.T) {
	claude, cache := home(t)
	if got := asJSON(Read([]string{claude}, cache, 30, now)); got != want {
		t.Errorf("\n got %s\nwant %s", got, want)
	}
	// Only the second day is in the last 8, and 2.1.316 was not used in them.
	r := Read([]string{claude}, cache, 8, now)
	if len(r.Series) != 3 || asJSON(r.Versions) != `[{"version":"2.1.318","first_day":"2026-12-03"}]` || asJSON(r.Models) != `["claude-fable-5-2","claude-opus-5-5","claude-haiku-5-5"]` {
		t.Errorf("8 days: %s", asJSON(r))
	}
	// Days are the person's own: 10:00 UTC is already the next day 14 hours east, and the counts
	// kept for the other zone are not used.
	r = Read([]string{claude}, cache, 30, now.In(time.FixedZone("", 14*3600)))
	if len(r.Series) != 4 || r.Series[0].Day != "2026-12-02" || r.Versions[1].FirstDay != "2026-12-04" {
		t.Errorf("14 hours east: %s", asJSON(r))
	}
}

func TestOnlyChangedTranscriptsAreReadAgain(t *testing.T) {
	claude, cache := home(t)
	read := counting(t)
	size := func(name string) int64 {
		info, err := os.Stat(transcript(claude, name))
		if err != nil {
			t.Fatal(err)
		}
		return info.Size()
	}
	all := size("s-one.jsonl") + size("s-two.jsonl") + size("s-one/subagents/agent-a1.jsonl")
	if got := asJSON(Read([]string{claude}, cache, 30, now)); got != want || read() != all {
		t.Fatalf("the first run reads every transcript (%d bytes):\n%s", all, got)
	}
	if got := asJSON(Read([]string{claude}, cache, 30, now)); got != want || read() != 0 {
		t.Fatalf("the second run reads no transcript:\n%s", got)
	}

	// A session that went on is read again, alone.
	f, _ := os.OpenFile(transcript(claude, "s-two.jsonl"), os.O_APPEND|os.O_WRONLY, 0)
	f.WriteString(`{"type":"assistant","timestamp":"2026-12-03T10:05:00.000Z","message":{"id":"msg_T3","model":"claude-opus-5-5","content":[{"type":"tool_use","name":"Glob"}],"usage":{"output_tokens":5}}}` + "\n")
	f.WriteString(`{"type":"assistant","timestamp":"2026-12-03T10:05:`) // a line still being written
	f.Close()
	r := Read([]string{claude}, cache, 30, now)
	if n := read(); n != size("s-two.jsonl") || r.Series[3].Turns != 3 || r.Series[3].Reads != 2 || r.Series[3].OutTokens != 90 {
		t.Fatalf("read %d bytes: %s", n, asJSON(r))
	}

	// A deleted transcript is forgotten.
	os.Remove(transcript(claude, "s-one/subagents/agent-a1.jsonl"))
	r = Read([]string{claude}, cache, 30, now)
	b, _ := os.ReadFile(cache)
	if read() != 0 || len(r.Series) != 3 || strings.Contains(string(b), "agent-a1") || !strings.Contains(string(b), "s-one.jsonl") {
		t.Fatalf("the subagent's file is gone: %s\n%s", asJSON(r), b)
	}

	// Counts kept by a version that counted differently are not used.
	var kept map[string]any
	json.Unmarshal(b, &kept)
	kept["v"] = cacheVersion - 1
	b, _ = json.Marshal(kept)
	os.WriteFile(cache, b, 0o600)
	if Read([]string{claude}, cache, 30, now); read() != size("s-one.jsonl")+size("s-two.jsonl") {
		t.Fatal("an older cache is read as if it were this version's")
	}
}

func TestALongFirstRunIsFinishedByTheNext(t *testing.T) {
	claude, cache := home(t)
	read := counting(t)
	budget = 1
	t.Cleanup(func() { budget = 600 << 20 })
	// The newest transcript first: s-two, then s-one, then its subagent's.
	r := Read([]string{claude}, cache, 30, now)
	if !r.Partial || len(r.Series) != 1 || r.Series[0].OutTokens != 85 {
		t.Fatalf("first run: %s", asJSON(r))
	}
	if r = Read([]string{claude}, cache, 30, now); !r.Partial || len(r.Series) != 3 {
		t.Fatalf("second run: %s", asJSON(r))
	}
	if got := asJSON(Read([]string{claude}, cache, 30, now)); got != want {
		t.Fatalf("third run: %s", got)
	}
	read()
	if r = Read([]string{claude}, cache, 30, now); r.Partial || read() != 0 {
		t.Fatal("nothing is left to read")
	}
}

// session writes a transcript with, on each of the days (so many days ago, at noon), a prompt and
// n replies that each call Read and write 100 tokens; the first `failed` calls fail.
func session(t *testing.T, claude, name string, n, failed int, ago ...int) {
	t.Helper()
	var b strings.Builder
	for _, d := range ago {
		at := now.AddDate(0, 0, -d).Format("2006-01-02T15:04:05.000Z")
		fmt.Fprintf(&b, `{"type":"user","timestamp":%q,"version":"2.1.318","message":{"content":"go on"}}`+"\n", at)
		for i := 0; i < n; i++ {
			fmt.Fprintf(&b, `{"type":"assistant","timestamp":%q,"message":{"id":"msg_%s_%d_%d","model":"claude-opus-5-5","content":[{"type":"tool_use","name":"Read"}],"usage":{"output_tokens":100}}}`+"\n", at, name, d, i)
			fmt.Fprintf(&b, `{"type":"user","timestamp":%q,"message":{"content":[{"type":"tool_result","is_error":%t,"content":"ok"}]}}`+"\n", at, i < failed)
		}
	}
	p := filepath.Join(claude, "projects", "p", name+".jsonl")
	os.MkdirAll(filepath.Dir(p), 0o700)
	if err := os.WriteFile(p, []byte(b.String()), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestSummaryComparesTheLastWeekWithTheTwoBefore(t *testing.T) {
	claude := filepath.Join(t.TempDir(), ".claude")
	cache := filepath.Join(t.TempDir(), "drift-cache.json")
	// The last 7 days are today and the 6 before; the 14 before them end 20 days ago.
	session(t, claude, "recent", 10, 2, 0, 6)  // 20 replies, 4 failed calls
	session(t, claude, "before", 10, 1, 7, 20) // 20 replies, 2 failed
	session(t, claude, "older", 10, 10, 21)    // outside both
	// A line longer than one read (3 MB), and a result before the first reply, which names its model.
	at := now.Format(time.RFC3339)
	os.WriteFile(filepath.Join(claude, "projects", "p", "long.jsonl"), []byte(
		`{"type":"user","timestamp":"`+at+`","message":{"content":[{"type":"tool_result","is_error":true,"content":"`+strings.Repeat("x", 3<<20)+`"}]}}`+"\n"+
			`{"type":"assistant","timestamp":"`+at+`","message":{"id":"msg_long","model":"claude-opus-5-5","content":[{"type":"tool_use","name":"Edit"}],"usage":{"output_tokens":310}}}`+"\n"), 0o600)
	// recent: 21 replies, 21 calls, 5 failed, 20 reads, 1 edit, 2 prompts, 2,310 tokens. before: 20, 20, 2, 20, 0, 2, 2,000.
	want := `[{"metric":"tool_error_rate","recent":23.81,"before":10,"unit":"%"},` +
		`{"metric":"interrupts_per_100_prompts","recent":0,"before":0,"unit":""},` +
		`{"metric":"out_tokens_per_turn","recent":110,"before":100,"unit":"tokens"},` +
		`{"metric":"tool_calls_per_prompt","recent":10.5,"before":10,"unit":""}]` // no edits before: no reads per edit
	r := Read([]string{claude}, cache, 30, now)
	if got := asJSON(r.Summary); got != want {
		t.Errorf("\n got %s\nwant %s", got, want)
	}
	if len(r.Series) != 5 || r.Series[0].Day != "2026-11-19" {
		t.Errorf("30 days: %s", asJSON(r.Series))
	}
	// Fewer days drawn: the comparison stays.
	r = Read([]string{claude}, cache, 7, now)
	if got := asJSON(r.Summary); got != want || len(r.Series) != 2 || r.Days != 7 {
		t.Errorf("7 days: %s", asJSON(r))
	}
	// Under 20 replies on a side says too little to compare.
	session(t, claude, "before", 10, 1, 7)
	session(t, claude, "more", 9, 0, 20)
	if r = Read([]string{claude}, cache, 30, now); len(r.Summary) != 0 {
		t.Errorf("19 replies before: %s", asJSON(r.Summary))
	}
}

// A version already in use when the days shown begin is no change: it shows from their first day.
// Counts kept for a transcript that ended before the longest window (90 days) are dropped.
func TestVersionsAndKeptCountsFollowTheWindow(t *testing.T) {
	claude := filepath.Join(t.TempDir(), ".claude")
	cache := filepath.Join(t.TempDir(), "drift-cache.json")
	var b strings.Builder
	for _, v := range []struct {
		ago     int
		version string
	}{{10, "2.1.316"}, {3, "2.1.316"}, {2, "2.1.318"}} {
		at := now.AddDate(0, 0, -v.ago).Format("2006-01-02T15:04:05.000Z")
		fmt.Fprintf(&b, `{"type":"user","timestamp":%q,"version":%q,"message":{"content":"go on"}}`+"\n", at, v.version)
		fmt.Fprintf(&b, `{"type":"assistant","timestamp":%q,"version":%q,"message":{"id":"msg_%d","model":"claude-opus-5-5","content":[],"usage":{"output_tokens":1}}}`+"\n", at, v.version, v.ago)
	}
	p := filepath.Join(claude, "projects", "p", "s.jsonl")
	os.MkdirAll(filepath.Dir(p), 0o700)
	os.WriteFile(p, []byte(b.String()), 0o600)
	os.Chtimes(p, now, now)
	if got := asJSON(Read([]string{claude}, cache, 7, now).Versions); got != `[{"version":"2.1.316","first_day":"`+Day(now, 6)+`"},{"version":"2.1.318","first_day":"`+Day(now, 2)+`"}]` {
		t.Errorf("7 days: %s", got)
	}
	if got := asJSON(Read([]string{claude}, cache, 30, now).Versions); got != `[{"version":"2.1.316","first_day":"`+Day(now, 10)+`"},{"version":"2.1.318","first_day":"`+Day(now, 2)+`"}]` {
		t.Errorf("30 days: %s", got)
	}
	if kept, _ := os.ReadFile(cache); !strings.Contains(string(kept), "s.jsonl") {
		t.Fatalf("kept: %s", kept)
	}
	later := now.AddDate(0, 0, 91)
	if r := Read([]string{claude}, cache, 90, later); len(r.Series) != 0 || len(r.Versions) != 0 {
		t.Errorf("91 days on: %s", asJSON(r))
	}
	if kept, _ := os.ReadFile(cache); strings.Contains(string(kept), "s.jsonl") {
		t.Errorf("a transcript older than 90 days is still kept: %s", kept)
	}
}

func TestNoTranscripts(t *testing.T) {
	dir := t.TempDir()
	cache := filepath.Join(dir, "state", "drift-cache.json")
	if got := asJSON(Read([]string{filepath.Join(dir, ".claude")}, cache, 30, now)); got != `{"days":30,"partial":false,"models":[],"series":[],"versions":[],"summary":[]}` {
		t.Error(got)
	}
	if _, err := os.Stat(filepath.Dir(cache)); err == nil {
		t.Error("nothing to keep, so nothing is written")
	}
}
