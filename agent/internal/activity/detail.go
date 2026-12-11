package activity

import (
	"bufio"
	"bytes"
	"encoding/json"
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
	Title      string   `json:"aiTitle"`           // ai-title
	Cost       *float64 `json:"totalCostUSD"`      // cost-state
	Added      int64    `json:"totalLinesAdded"`   // cost-state
	Removed    int64    `json:"totalLinesRemoved"` // cost-state
	Attachment struct {
		Type  string `json:"type"`
		Files []struct {
			Path string `json:"path"`
		} `json:"files"`
	} `json:"attachment"`
}

type block struct {
	Type  string `json:"type"`
	Text  string `json:"text"`
	Name  string `json:"name"`
	Input struct {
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
	} `json:"input"`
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
func (r *row) prompt() bool {
	if r.Type != "user" || r.Sidechain || r.Meta || r.Summary || (r.Origin.Kind != "" && r.Origin.Kind != "human") {
		return false
	}
	var text []string
	for _, b := range blocks(r.Message.Content) {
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
}

// add counts one assistant line's tool calls; lines come newest first, so the first of anything
// seen is the latest. main: the session's own line (its last tool and todo list), not a subagent's.
func (t *tally) add(r *row, main bool) {
	list := blocks(r.Message.Content)
	for i := len(list) - 1; i >= 0; i-- {
		b := list[i]
		if b.Type != "tool_use" {
			continue
		}
		in := b.Input
		file := in.FilePath + in.NotebookPath
		t.d.ToolCalls++
		t.tools[b.Name]++
		if main && t.d.Last.Tool == "" {
			t.d.Last = Last{Tool: b.Name, At: ms(r.Timestamp)}
			switch {
			case b.Name == "Bash" && in.Description != "":
				t.d.Last.What = in.Description
			case b.Name == "Bash":
				t.d.Last.What = short(in.Command, 60)
			case file != "":
				t.d.Last.What = base(file)
			}
		}
		switch b.Name {
		case "Edit", "Write", "MultiEdit", "NotebookEdit":
			if file != "" {
				t.files[within(t.cwd, file)]++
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
	}
}

// ReadDetail reads the end of a session's transcript (8 MB at most) and, for what its subagents did
// since the task began, their own transcripts next to it.
func ReadDetail(transcript string) *Detail {
	d := &Detail{Tools: []Count{}, Files: []FileEdit{}, Skills: []string{}, Subagents: []Subagent{}, MCP: []Server{}, Instructions: []string{}}
	t := &tally{d: d, cwd: Cwd(transcript), tools: map[string]int{}, files: map[string]int{}, mcp: map[string]int{}, agents: map[string]*Subagent{}}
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
			task = !r.prompt()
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
		if info, err := os.Stat(f); err != nil || since == "" || info.ModTime().Before(began) {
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
			if r.Type == "assistant" {
				t.add(&r, false)
			}
			return true
		})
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

// within is path relative to dir when inside it, else its last part.
func within(dir, path string) string {
	if rest, ok := strings.CutPrefix(path, dir); ok && dir != "" && rest != "" && strings.ContainsRune(`/\`, rune(rest[0])) {
		return rest[1:]
	}
	return base(path)
}
