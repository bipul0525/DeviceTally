package activity

import (
	"bufio"
	"bytes"
	"encoding/json"
	"hash/fnv"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Detail is what a Claude Code session did in its current task (everything after the last prompt
// the person typed), read from its transcript. Shown on this computer only.
type Detail struct {
	Title         string     `json:"title,omitempty"` // the session's name, as Claude Code titled it
	Model         string     `json:"model"`
	ContextTokens int64      `json:"context_tokens"` // what the last reply read: input + cache
	Tools         []Count    `json:"tools"`          // most used first
	ToolCalls     int        `json:"tool_calls"`
	Files         []FileEdit `json:"files"` // most edited first, 12 at most
	Skills        []string   `json:"skills"`
	Subagents     []Subagent `json:"subagents"`
	MCP           []Server   `json:"mcp"`
	Todos         *Todos     `json:"todos,omitempty"` // the latest TodoWrite list
	Last          Last       `json:"last"`
	Compactions   int        `json:"compactions"`
	// From the totals Claude Code writes when a session rests; left out once it worked on after them.
	LinesAdded   *int64   `json:"lines_added,omitempty"`
	LinesRemoved *int64   `json:"lines_removed,omitempty"`
	CostUSD      *float64 `json:"cost_usd,omitempty"`
	Instructions []string `json:"instructions"` // instruction files the session loaded (paths only)
	// The last thing it wrote to the person in the task (never its thinking or a tool's input), cut
	// to 160 characters.
	Said      string     `json:"said,omitempty"`
	Proof     Proof      `json:"proof"`
	Stuck     *Stuck     `json:"stuck,omitempty"` // only for a session that is working (Details)
	Conflicts []Conflict `json:"conflicts"`       // filled across sessions (Details)
	Git       *Git       `json:"git,omitempty"`   // only when asked for (agents --detail --git)

	paths   map[string]string // the files edited in the task: absolute path -> as shown in Files
	written time.Time         // when the transcript, or one of its subagents', was last written
	running bool              // its newest tool call has no result yet (a long build or test run)
}

// Proof is what backs a "done": whether tests ran in the task, how the last run ended, and what
// was edited after it.
type Proof struct {
	Tests           string `json:"tests"`             // passed | stale (passed, then files were edited) | failed | none
	Command         string `json:"command"`           // the test command of the last run, cut to 60 characters
	EditsAfter      int    `json:"edits_after"`       // file edits made after the last run
	TestFilesEdited int    `json:"test_files_edited"` // edited files that look like tests: were the tests themselves changed?
}

// Stuck is why a working session looks like it isn't getting anywhere.
type Stuck struct {
	// same_failure: its newest tool results are the same call failing, Count (3 or more) times in a row.
	// loop: the same call was made Count (5 or more) times among its newest 30, with no file edited since.
	// silent: nothing was written to its transcripts for 10 minutes or more.
	Reason string `json:"reason"`
	Since  int64  `json:"since"` // ms: the first of those calls; for silent, the last write
	What   string `json:"what"`  // "<tool> · <what>", as in Last
	Count  int    `json:"count"`
}

// Conflict is a file this session edited in its task that another live session edited in its own.
type Conflict struct {
	Path   string `json:"path"`    // as in Files
	With   string `json:"with"`    // the other session's project; its title when that says no more
	WithID string `json:"with_id"` // the other session's id
}

type Count struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

type FileEdit struct {
	Path  string `json:"path"` // relative to the session's folder when inside it, else the file's name
	Edits int    `json:"edits"`
}

type Subagent struct {
	Type        string `json:"type"`
	Description string `json:"description"` // of the latest one started
	Count       int    `json:"count"`
}

type Server struct {
	Server string `json:"server"`
	Count  int    `json:"count"`
}

type Todos struct {
	Done    int    `json:"done"`
	Doing   int    `json:"doing"`
	Todo    int    `json:"todo"`
	Current string `json:"current"`
}

type Last struct {
	Tool string `json:"tool"`
	What string `json:"what"`
	At   int64  `json:"at"` // ms
}

// row is the part of a transcript line used here.
type row struct {
	Type      string `json:"type"`
	Subtype   string `json:"subtype"`
	Sidechain bool   `json:"isSidechain"`
	Meta      bool   `json:"isMeta"`
	Summary   bool   `json:"isCompactSummary"`
	Timestamp string `json:"timestamp"`
	Origin    struct {
		Kind string `json:"kind"` // human, task-notification, peer ("" before Claude Code 2.1.3xx)
	} `json:"origin"`
	Message struct {
		Model   string          `json:"model"`
		Content json.RawMessage `json:"content"`
		Usage   *struct {
			Input         int64 `json:"input_tokens"`
			CacheRead     int64 `json:"cache_read_input_tokens"`
			CacheCreation int64 `json:"cache_creation_input_tokens"`
		} `json:"usage"`
	} `json:"message"`
	Title      string     `json:"aiTitle"`           // ai-title
	Cost       *float64   `json:"totalCostUSD"`      // cost-state
	Added      int64      `json:"totalLinesAdded"`   // cost-state
	Removed    int64      `json:"totalLinesRemoved"` // cost-state
	Result     toolResult `json:"toolUseResult"`     // on a tool result's line
	Attachment struct {
		Type  string `json:"type"`
		Files []struct {
			Path string `json:"path"`
		} `json:"files"`
	} `json:"attachment"`
}

// toolResult is a line's toolUseResult: the tool's own fields, or just the error's text when it failed.
type toolResult struct {
	background bool // the command went on in the background: how it ended isn't in this result
}

func (t *toolResult) UnmarshalJSON(b []byte) error {
	// A real key: inside a command's output the quotes would be escaped.
	t.background = bytes.HasPrefix(b, []byte("{")) && bytes.Contains(b, []byte(`"backgroundTaskId":"`))
	return nil
}

type block struct {
	Type      string `json:"type"`
	Text      string `json:"text"`
	Name      string `json:"name"`
	ID        string `json:"id"`          // tool_use
	ToolUseID string `json:"tool_use_id"` // tool_result: the call it answers
	IsError   bool   `json:"is_error"`    // tool_result: the call failed (a command's exit code, a refused edit, a denied permission)
	Input     input  `json:"input"`
}

type input struct {
	Description  string `json:"description"`
	Command      string `json:"command"`
	FilePath     string `json:"file_path"`
	NotebookPath string `json:"notebook_path"`
	Skill        string `json:"skill"`
	SubagentType string `json:"subagent_type"`
	Todos        []struct {
		Content    string `json:"content"`
		Status     string `json:"status"`
		ActiveForm string `json:"activeForm"`
	} `json:"todos"`
	hash uint64 // of the input as written: the same call made again has the same one
}

func (in *input) UnmarshalJSON(b []byte) error {
	type fields input
	json.Unmarshal(b, (*fields)(in))
	in.hash = hash(b)
	return nil
}

func hash(b []byte) uint64 {
	h := fnv.New64a()
	h.Write(b)
	return h.Sum64()
}

// blocks reads a message's content: text on its own, or a list of blocks.
func blocks(content json.RawMessage) []block {
	var s string
	if json.Unmarshal(content, &s) == nil {
		return []block{{Type: "text", Text: s}}
	}
	var list []block
	json.Unmarshal(content, &list)
	return list
}

// prompt reports whether a user line is a prompt the person typed: not a tool's result, not a
// subagent's line, and not a message Claude Code generated.
func (r *row) prompt(content []block) bool {
	if r.Type != "user" || r.Sidechain || r.Meta || r.Summary || (r.Origin.Kind != "" && r.Origin.Kind != "human") {
		return false
	}
	var text []string
	for _, b := range content {
		if b.Type == "tool_result" {
			return false
		}
		if b.Type == "text" {
			text = append(text, b.Text)
		}
	}
	_, typed := Typed(strings.Join(text, "\n"))
	return typed
}

// maxRead is how much of a transcript's end is read: a 100 MB transcript costs the same as a small one.
const maxRead = 8 << 20

// chunk is how much is read at a time; a variable so a test can make lines span several reads.
var chunk = int64(1 << 20)

// backward calls each with every whole line of a file, last first, until each returns false or
// limit bytes were read. True: the start of the file was reached.
func backward(path string, limit int64, each func(line []byte) bool) bool {
	f, err := os.Open(path)
	if err != nil {
		return true
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return true
	}
	pos := info.Size()
	stop := max(pos-limit, 0)
	var rest []byte // the end of a line that starts in an earlier read
	for pos > stop {
		n := min(chunk, pos-stop)
		pos -= n
		buf := make([]byte, n, int(n)+len(rest))
		if _, err := f.ReadAt(buf, pos); err != nil {
			return true
		}
		lines := bytes.Split(append(buf, rest...), []byte("\n"))
		first := 1 // lines[0] has no start yet
		if pos == 0 {
			first = 0
		}
		for i := len(lines) - 1; i >= first; i-- {
			if len(lines[i]) > 0 && !each(lines[i]) {
				return false
			}
		}
		rest = lines[0]
	}
	return pos == 0
}

// Version is the Claude Code that writes a transcript now ("" = not known).
func Version(transcript string) (v string) {
	backward(transcript, 1<<20, func(line []byte) bool {
		var r struct {
			Version string `json:"version"`
		}
		json.Unmarshal(line, &r)
		v = r.Version
		return v == ""
	})
	return v
}

// LastMessage is what the agent wrote to the person at the end of its last turn, whole ("" = none).
func LastMessage(transcript string) (text string) {
	backward(transcript, 4<<20, func(line []byte) bool {
		var r row
		if json.Unmarshal(line, &r) != nil || r.Sidechain {
			return true
		}
		content := blocks(r.Message.Content)
		switch r.Type {
		case "assistant":
			var parts []string
			for _, b := range content {
				if b.Type == "text" && strings.TrimSpace(b.Text) != "" {
					parts = append(parts, strings.TrimSpace(b.Text))
				}
			}
			text = strings.Join(parts, "\n\n")
			return text == ""
		case "user":
			return !r.prompt(content) // the turn's start: it ended without a word
		}
		return true
	})
	return text
}

// head calls each with the lines in the first limit bytes of a file, until each returns false.
func head(path string, limit int64, each func(line []byte) bool) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	r := bufio.NewReader(io.LimitReader(f, limit))
	for {
		line, err := r.ReadBytes('\n')
		if (len(line) > 0 && !each(line)) || err != nil {
			return
		}
	}
}

// Cwd is the folder a session was started in: the first working directory its transcript records.
func Cwd(transcript string) (cwd string) {
	head(transcript, 4<<20, func(line []byte) bool {
		var r struct {
			Cwd string `json:"cwd"`
		}
		json.Unmarshal(line, &r)
		cwd = r.Cwd
		return cwd == ""
	})
	return cwd
}

// tally counts a task's tool calls.
type tally struct {
	d      *Detail
	cwd    string
	tools  map[string]int
	files  map[string]int
	mcp    map[string]int
	agents map[string]*Subagent
	skills []string // newest first

	results map[string]outcome // how each call ended, by its id (a result is read before its call)
	edits   []int64            // when each file edit was made (ms)
	test    testRun            // the latest test run that ended
	// The session's own newest results: the same call failing, again and again.
	fail    Stuck
	failKey call
	failing bool // that run goes on (no other result met yet)
	// Its newest 30 calls, back to the last file edit: the same call made again and again.
	recent int
	edit   bool
	repeat map[call]*Stuck
}

// outcome is how a tool call ended.
type outcome int8

const (
	passed outcome = iota + 1
	failed
	unknown // a command that went on in the background
)

// call identifies a tool call: its name and its input (for Bash, the command alone).
type call struct {
	name  string
	input uint64
}

type testRun struct {
	at      int64
	failed  bool
	command string
}

// what says what a tool call is about in a few words: a command's description or start, a file's name.
func what(b *block) string {
	file := b.Input.FilePath + b.Input.NotebookPath
	switch {
	case b.Name == "Bash" && b.Input.Description != "":
		return b.Input.Description
	case b.Name == "Bash":
		return short(b.Input.Command, 60)
	case file != "":
		return base(file)
	}
	return ""
}

// label is "<tool> · <what>", or the tool alone.
func label(tool, what string) string {
	if what == "" {
		return tool
	}
	return tool + " · " + what
}

// result keeps how the calls answered on a user line ended.
func (t *tally) result(r *row, content []block) {
	for _, b := range content {
		if b.Type != "tool_result" {
			continue
		}
		switch {
		case b.IsError:
			t.results[b.ToolUseID] = failed
		case r.Result.background:
			t.results[b.ToolUseID] = unknown
		default:
			t.results[b.ToolUseID] = passed
		}
	}
}

// progress looks at one of the session's own calls for the signs that it isn't getting anywhere.
func (t *tally) progress(b *block, at int64, edit bool) {
	key := call{b.Name, b.Input.hash}
	if b.Name == "Bash" {
		key.input = hash([]byte(b.Input.Command))
	}
	if how, ended := t.results[b.ID]; ended && t.failing { // a call still running says nothing yet
		if how == failed && (t.fail.Count == 0 || key == t.failKey) {
			if t.fail.Count == 0 {
				t.failKey, t.fail.What = key, label(b.Name, what(b))
			}
			t.fail.Count++
			t.fail.Since = at
		} else {
			t.failing = false
		}
	}
	if t.recent == 30 || t.edit {
		return
	}
	t.recent++
	if t.edit = edit; edit {
		return
	}
	if t.repeat[key] == nil {
		t.repeat[key] = &Stuck{Reason: "loop", What: label(b.Name, what(b))}
	}
	t.repeat[key].Count++
	t.repeat[key].Since = at
}

// add counts one assistant line's tool calls; lines come newest first, so the first of anything
// seen is the latest. main: the session's own line (its last tool and todo list), not a subagent's.
func (t *tally) add(r *row, main bool) {
	list := blocks(r.Message.Content)
	at := ms(r.Timestamp)
	for i := len(list) - 1; i >= 0; i-- {
		b := list[i]
		if b.Type == "text" && main && t.d.Said == "" {
			t.d.Said = short(b.Text, 160)
		}
		if b.Type != "tool_use" {
			continue
		}
		in := b.Input
		file := in.FilePath + in.NotebookPath
		t.d.ToolCalls++
		t.tools[b.Name]++
		if main && t.d.Last.Tool == "" {
			t.d.Last = Last{Tool: b.Name, What: what(&b), At: at}
			_, answered := t.results[b.ID] // results come after their call, so are read before it
			t.d.running = !answered
		}
		edit := false
		switch b.Name {
		case "Bash":
			// A test run counts once it ended; the latest one is the proof.
			if how := t.results[b.ID]; (how == passed || how == failed) && at > t.test.at {
				if cmd := testCommand(in.Command); cmd != "" {
					t.test = testRun{at, how == failed, cmd}
				}
			}
		case "Edit", "Write", "MultiEdit", "NotebookEdit":
			edit = true
			t.edits = append(t.edits, at)
			if file != "" {
				t.files[within(t.cwd, file)]++
				t.d.paths[absolute(t.cwd, file)] = within(t.cwd, file)
			}
		case "Skill":
			t.skills = append(t.skills, in.Skill)
		case "Agent", "Task": // Task before Claude Code 2.1.63
			kind := in.SubagentType
			if kind == "" {
				kind = "general-purpose"
			}
			if t.agents[kind] == nil {
				t.agents[kind] = &Subagent{Type: kind, Description: in.Description}
			}
			t.agents[kind].Count++
		case "TodoWrite":
			if t.d.Todos == nil && main {
				t.d.Todos = &Todos{}
				for _, todo := range in.Todos {
					switch todo.Status {
					case "completed":
						t.d.Todos.Done++
					case "in_progress":
						t.d.Todos.Doing++
						t.d.Todos.Current = todo.ActiveForm
						if todo.ActiveForm == "" {
							t.d.Todos.Current = todo.Content
						}
					default:
						t.d.Todos.Todo++
					}
				}
			}
		}
		if server, ok := strings.CutPrefix(b.Name, "mcp__"); ok { // mcp__<server>__<tool>
			server, _, _ = strings.Cut(server, "__")
			t.mcp[server]++
		}
		if main {
			t.progress(&b, at, edit)
		}
	}
}

// ReadDetail reads the end of a session's transcript (8 MB at most) and, for what its subagents did
// since the task began, their own transcripts next to it.
func ReadDetail(transcript string) *Detail {
	d := &Detail{Tools: []Count{}, Files: []FileEdit{}, Skills: []string{}, Subagents: []Subagent{}, MCP: []Server{}, Instructions: []string{},
		Proof: Proof{Tests: "none"}, Conflicts: []Conflict{}, paths: map[string]string{}}
	t := &tally{d: d, cwd: Cwd(transcript), tools: map[string]int{}, files: map[string]int{}, mcp: map[string]int{}, agents: map[string]*Subagent{},
		results: map[string]outcome{}, failing: true, repeat: map[call]*Stuck{}}
	if info, err := os.Stat(transcript); err == nil {
		d.written = info.ModTime()
	}
	home, _ := os.UserHomeDir()
	loaded := map[string]bool{}
	session := func(r *row) { // what holds for the whole session, wherever it is written
		if r.Type == "ai-title" && d.Title == "" {
			d.Title = r.Title
		}
		if r.Type == "attachment" && r.Attachment.Type == "instructions" {
			for _, f := range r.Attachment.Files {
				if rest, ok := strings.CutPrefix(f.Path, home+string(filepath.Separator)); ok && home != "" {
					f.Path = "~" + string(filepath.Separator) + rest
				}
				loaded[f.Path] = true
			}
		}
	}
	task, replied, context := true, false, false
	since := "" // when the task began: the oldest line counted
	whole := backward(transcript, maxRead, func(line []byte) bool {
		if !task && !bytes.Contains(line, []byte("ai-title")) && !bytes.Contains(line, []byte("instructions")) {
			return true // before the task: only the title and the instruction files are still wanted
		}
		var r row
		if json.Unmarshal(line, &r) != nil {
			return true
		}
		session(&r)
		if !task {
			return true
		}
		if r.Timestamp != "" {
			since = r.Timestamp
		}
		switch r.Type {
		case "cost-state":
			if !replied && r.Cost != nil && d.CostUSD == nil {
				d.CostUSD, d.LinesAdded, d.LinesRemoved = r.Cost, &r.Added, &r.Removed
			}
		case "system":
			if r.Subtype == "compact_boundary" {
				d.Compactions++
			}
		case "assistant":
			replied = true
			if !r.Sidechain && r.Message.Model != "" && r.Message.Model != "<synthetic>" {
				if d.Model == "" {
					d.Model = r.Message.Model
				}
				if u := r.Message.Usage; u != nil && !context {
					d.ContextTokens, context = u.Input+u.CacheRead+u.CacheCreation, true
				}
			}
			t.add(&r, !r.Sidechain)
		case "user":
			content := blocks(r.Message.Content)
			t.result(&r, content)
			task = !r.prompt(content)
		}
		return true
	})
	if !whole { // a long session: its first instruction files are at the start
		head(transcript, 1<<20, func(line []byte) bool {
			var r row
			if bytes.Contains(line, []byte("instructions")) && json.Unmarshal(line, &r) == nil {
				session(&r)
			}
			return true
		})
	}
	// Subagents write their own transcripts (<session>/subagents/agent-*.jsonl; older Claude Code
	// wrote their lines into the session's, marked isSidechain): what they did since the task began counts.
	began, _ := time.Parse(time.RFC3339, since)
	files, _ := filepath.Glob(filepath.Join(strings.TrimSuffix(transcript, ".jsonl"), "subagents", "agent-*.jsonl"))
	for _, f := range files {
		info, err := os.Stat(f)
		if err == nil && info.ModTime().After(d.written) {
			d.written = info.ModTime()
		}
		if err != nil || since == "" || info.ModTime().Before(began) {
			continue
		}
		backward(f, maxRead, func(line []byte) bool {
			var r row
			if json.Unmarshal(line, &r) != nil || r.Timestamp == "" {
				return true
			}
			if r.Timestamp < since {
				return false
			}
			switch r.Type {
			case "assistant":
				t.add(&r, false)
			case "user":
				t.result(&r, blocks(r.Message.Content))
			}
			return true
		})
	}
	// Signs that it isn't getting anywhere, the first that holds.
	if t.fail.Count >= 3 {
		t.fail.Reason = "same_failure"
		d.Stuck = &t.fail
	} else {
		for _, c := range t.repeat {
			if c.Count >= 5 && (d.Stuck == nil || c.Count > d.Stuck.Count || (c.Count == d.Stuck.Count && c.What < d.Stuck.What)) {
				d.Stuck = c
			}
		}
	}
	if t.test.command != "" {
		d.Proof.Command = t.test.command
		for _, at := range t.edits {
			if at > t.test.at {
				d.Proof.EditsAfter++
			}
		}
		switch {
		case t.test.failed:
			d.Proof.Tests = "failed"
		case d.Proof.EditsAfter > 0:
			d.Proof.Tests = "stale"
		default:
			d.Proof.Tests = "passed"
		}
	}
	for path := range d.paths {
		if testFile(path) {
			d.Proof.TestFilesEdited++
		}
	}
	for name, n := range t.tools {
		d.Tools = append(d.Tools, Count{name, n})
	}
	sort.Slice(d.Tools, func(i, j int) bool {
		return d.Tools[i].Count > d.Tools[j].Count || (d.Tools[i].Count == d.Tools[j].Count && d.Tools[i].Name < d.Tools[j].Name)
	})
	for path, n := range t.files {
		d.Files = append(d.Files, FileEdit{path, n})
	}
	sort.Slice(d.Files, func(i, j int) bool {
		return d.Files[i].Edits > d.Files[j].Edits || (d.Files[i].Edits == d.Files[j].Edits && d.Files[i].Path < d.Files[j].Path)
	})
	if len(d.Files) > 12 {
		d.Files = d.Files[:12]
	}
	for i := len(t.skills) - 1; i >= 0; i-- { // in the order first used
		if s := t.skills[i]; s != "" && !contains(d.Skills, s) {
			d.Skills = append(d.Skills, s)
		}
	}
	for _, a := range t.agents {
		d.Subagents = append(d.Subagents, *a)
	}
	sort.Slice(d.Subagents, func(i, j int) bool {
		return d.Subagents[i].Count > d.Subagents[j].Count || (d.Subagents[i].Count == d.Subagents[j].Count && d.Subagents[i].Type < d.Subagents[j].Type)
	})
	for server, n := range t.mcp {
		d.MCP = append(d.MCP, Server{server, n})
	}
	sort.Slice(d.MCP, func(i, j int) bool {
		return d.MCP[i].Count > d.MCP[j].Count || (d.MCP[i].Count == d.MCP[j].Count && d.MCP[i].Server < d.MCP[j].Server)
	})
	for path := range loaded {
		d.Instructions = append(d.Instructions, path)
	}
	sort.Strings(d.Instructions)
	return d
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

func ms(timestamp string) int64 {
	t, err := time.Parse(time.RFC3339, timestamp)
	if err != nil {
		return 0
	}
	return t.UnixMilli()
}

// base is a path's last part, whichever way its slashes go (the transcript's, not this system's).
func base(path string) string {
	return path[strings.LastIndexAny(path, `/\`)+1:]
}

// absolute is a file's path as the transcript gives it (the file tools give whole paths), set
// against the session's folder when it isn't whole.
func absolute(cwd, path string) string {
	if cwd == "" || filepath.IsAbs(path) || strings.HasPrefix(path, "/") {
		return filepath.Clean(path)
	}
	return filepath.Join(cwd, path)
}

// silentAfter: a working session whose transcripts nothing was written to for this long looks stuck.
const silentAfter = 10 * time.Minute

// Details reads what each session did in its current task (nil for one without a transcript) and
// adds what only shows next to the session's state, the clock and the other sessions: Stuck, for a
// session that is working, and Conflicts, between two sessions that are both working or waiting: the files both edit
// (5 at most).
func Details(list []Session, now time.Time) []*Detail {
	out := make([]*Detail, len(list))
	for i, s := range list {
		if s.Transcript == "" {
			continue
		}
		d := ReadDetail(s.Transcript)
		out[i] = d
		if s.State != "working" {
			d.Stuck = nil
			continue
		}
		// Quiet since the last write and the last hook (a prompt just sent has written nothing yet),
		// with no tool call still running: a long build or test run writes nothing until it ends.
		last := max(d.written.UnixMilli(), s.Since)
		if d.Stuck == nil && !d.running && !d.written.IsZero() && now.UnixMilli()-last >= silentAfter.Milliseconds() {
			d.Stuck = &Stuck{Reason: "silent", Since: last, What: label(d.Last.Tool, d.Last.What)}
		}
	}
	for i, d := range out {
		for j, other := range out {
			live := func(s Session) bool { return s.State == "working" || s.State == "waiting" }
			if d == nil || other == nil || !live(list[i]) || !live(list[j]) || list[j].ID == list[i].ID { // both still at it
				continue
			}
			with := list[j].Project
			if (with == "" || with == list[i].Project) && other.Title != "" {
				with = other.Title // the same project twice: the title tells them apart
			}
			for path, shown := range d.paths {
				if _, both := other.paths[path]; both {
					d.Conflicts = append(d.Conflicts, Conflict{shown, with, list[j].ID})
				}
			}
		}
		if d != nil {
			c := d.Conflicts
			sort.Slice(c, func(a, b int) bool {
				return c[a].Path < c[b].Path || (c[a].Path == c[b].Path && c[a].WithID < c[b].WithID)
			})
			d.Conflicts = c[:min(len(c), 5)]
		}
	}
	return out
}

// within is path relative to dir when inside it, else its last part.
func within(dir, path string) string {
	if rest, ok := strings.CutPrefix(path, dir); ok && dir != "" && rest != "" && strings.ContainsRune(`/\`, rune(rest[0])) {
		return rest[1:]
	}
	return base(path)
}
