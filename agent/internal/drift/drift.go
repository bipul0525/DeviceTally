// Package drift counts how Claude Code sessions on this computer went, per day and model: tool
// calls and how many failed, files read against files edited, replies the person stopped,
// compactions, output per reply. The app draws them as small trend charts with a mark where the
// Claude Code version changed. They are signals from your own sessions, not proof that a model
// changed. Read from the transcripts here; nothing of it is uploaded.
package drift

import (
	"bufio"
	"encoding/json"
	"io"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/state"
)

// Row is one day of one model. Subagents add only their tool calls (and those that failed, read or
// edited) to the day and model they ran on; everything else counts the session's own lines.
type Row struct {
	Day         string `json:"day"`
	Model       string `json:"model"`
	Sessions    int64  `json:"sessions"`
	Turns       int64  `json:"turns"`   // replies (one per message id)
	Prompts     int64  `json:"prompts"` // typed by the person, also while Claude was working
	ToolCalls   int64  `json:"tool_calls"`
	ToolErrors  int64  `json:"tool_errors"` // results marked is_error: failed, refused or declined
	Reads       int64  `json:"reads"`
	Edits       int64  `json:"edits"`
	Interrupts  int64  `json:"interrupts"`
	Compactions int64  `json:"compactions"`
	OutTokens   int64  `json:"out_tokens"`
	// Text in thinking blocks. Claude Code 2.1.3xx mostly writes them empty (a signature only), so
	// this is close to 0 there whatever the model thought.
	ThinkingChars int64 `json:"thinking_chars"`
}

func (c *Row) add(o *Row) {
	c.Sessions += o.Sessions
	c.Turns += o.Turns
	c.Prompts += o.Prompts
	c.ToolCalls += o.ToolCalls
	c.ToolErrors += o.ToolErrors
	c.Reads += o.Reads
	c.Edits += o.Edits
	c.Interrupts += o.Interrupts
	c.Compactions += o.Compactions
	c.OutTokens += o.OutTokens
	c.ThinkingChars += o.ThinkingChars
}

type Version struct {
	Version  string `json:"version"`
	FirstDay string `json:"first_day"`
}

// Metric compares the last 7 days with the 14 days before them, all models together.
type Metric struct {
	Metric string  `json:"metric"`
	Recent float64 `json:"recent"`
	Before float64 `json:"before"`
	Unit   string  `json:"unit"`
}

type Report struct {
	Days     int       `json:"days"`
	Partial  bool      `json:"partial"`  // some transcripts are left for the next run
	Models   []string  `json:"models"`   // by replies, most first
	Series   []Row     `json:"series"`   // by day, then model
	Versions []Version `json:"versions"` // each Claude Code version's first day in these days, oldest first
	Summary  []Metric  `json:"summary"`
}

// Metrics are the ratios compared, in the order shown.
var Metrics = []Metric{
	{Metric: "tool_error_rate", Unit: "%"}, {Metric: "reads_per_edit"}, {Metric: "interrupts_per_100_prompts"},
	{Metric: "out_tokens_per_turn", Unit: "tokens"}, {Metric: "tool_calls_per_prompt"},
}

// Value is a metric over some counts, to two decimals; false when there is nothing to divide by.
func Value(metric string, c Row) (float64, bool) {
	var num, den int64
	scale := 1.0
	switch metric {
	case "tool_error_rate":
		num, den, scale = c.ToolErrors, c.ToolCalls, 100
	case "reads_per_edit":
		num, den = c.Reads, c.Edits
	case "interrupts_per_100_prompts":
		num, den, scale = c.Interrupts, c.Prompts, 100
	case "out_tokens_per_turn":
		num, den = c.OutTokens, c.Turns
	case "tool_calls_per_prompt":
		num, den = c.ToolCalls, c.Prompts
	}
	if den == 0 {
		return 0, false
	}
	return math.Round(float64(num)*scale/float64(den)*100) / 100, true
}

// Total adds up the rows of the days from..to, all models together.
func Total(rows []Row, from, to string) (sum Row) {
	for i := range rows {
		if rows[i].Day >= from && rows[i].Day <= to {
			sum.add(&rows[i])
		}
	}
	return sum
}

// Day is the calendar day `ago` days before now, where now is.
func Day(now time.Time, ago int) string { return now.AddDate(0, 0, -ago).Format("2006-01-02") }

const (
	cacheVersion = 1  // raise when what is counted changes: every transcript is read again
	minTurns     = 20 // replies each side of a comparison needs
	maxDays      = 90 // the longest window shown: counts of transcripts that ended before it are dropped
	compareDays  = 21 // the comparison's 7 + 14 days, read whatever is asked for
)

var (
	// budget is how many bytes of changed transcripts one run reads; the rest wait for the next.
	budget = int64(600 << 20)
	// open is a variable so a test can count what is read.
	open = func(path string) (io.ReadCloser, error) { return os.Open(path) }

	reads = map[string]bool{"Read": true, "Grep": true, "Glob": true, "LS": true, "NotebookRead": true}
	edits = map[string]bool{"Edit": true, "Write": true, "MultiEdit": true, "NotebookEdit": true}
)

// file is one transcript's counts, kept while its size and time stay the same.
type file struct {
	Size     int64               `json:"size"`
	Mod      int64               `json:"mod"`
	Cells    []Row               `json:"cells"`    // every day and model in it
	Versions map[string][]string `json:"versions"` // day -> Claude Code versions that wrote it
}

type cache struct {
	V     int              `json:"v"`
	Zone  int              `json:"zone"` // seconds east of UTC the days were cut at
	Files map[string]*file `json:"files"`
}

// Read counts the transcripts changed in the last `days` days (today included) under the Claude
// config folders, newest first. A transcript's counts are kept in cachePath until it changes, so
// only new work is read again. Days are calendar days where now is.
func Read(dirs []string, cachePath string, days int, now time.Time) *Report {
	_, zone := now.Zone()
	c := cache{}
	if b, err := os.ReadFile(cachePath); err == nil {
		json.Unmarshal(b, &c)
	}
	if c.V != cacheVersion || c.Zone != zone || c.Files == nil {
		c = cache{V: cacheVersion, Zone: zone, Files: map[string]*file{}}
	}
	type found struct {
		path      string
		size, mod int64
	}
	var list []found
	seen := map[string]bool{}
	for _, d := range dirs {
		filepath.WalkDir(filepath.Join(d, "projects"), func(p string, e os.DirEntry, err error) error {
			if err != nil || e.IsDir() || !strings.HasSuffix(p, ".jsonl") {
				return nil
			}
			if info, err := e.Info(); err == nil {
				seen[p] = true
				list = append(list, found{p, info.Size(), info.ModTime().UnixMilli()})
			}
			return nil
		})
	}
	sort.Slice(list, func(i, j int) bool {
		return list[i].mod > list[j].mod || (list[i].mod == list[j].mod && list[i].path < list[j].path)
	})
	changed := false
	y0, m0, d0 := now.Date()
	oldest := time.Date(y0, m0, d0-maxDays+1, 0, 0, 0, 0, now.Location()).UnixMilli()
	for p, e := range c.Files {
		if !seen[p] || e.Mod < oldest {
			delete(c.Files, p) // deleted, or ended before the longest window: never shown again
			changed = true
		}
	}

	r := &Report{Days: days, Models: []string{}, Series: []Row{}, Versions: []Version{}, Summary: []Metric{}}
	today, from := Day(now, 0), Day(now, days-1)
	y, m, d := now.Date()
	since := time.Date(y, m, d-max(days, compareDays)+1, 0, 0, 0, 0, now.Location()).UnixMilli()
	type key struct{ day, model string }
	sum := map[key]*Row{}
	first := map[string]string{} // version -> its first day, also before the days shown
	used := map[string]bool{}    // versions used in the days shown
	var spent int64
	for _, f := range list {
		if f.mod < since {
			continue
		}
		e := c.Files[f.path]
		if e == nil || e.Size != f.size || e.Mod != f.mod {
			if spent >= budget {
				r.Partial = true
				continue
			}
			spent += f.size
			sub := strings.Contains(f.path, string(filepath.Separator)+"subagents"+string(filepath.Separator))
			if e = scan(f.path, sub, now.Location()); e == nil {
				continue
			}
			e.Size, e.Mod = f.size, f.mod
			c.Files[f.path] = e
			changed = true
		}
		for i := range e.Cells {
			k := key{e.Cells[i].Day, e.Cells[i].Model}
			if sum[k] == nil {
				sum[k] = &Row{Day: k.day, Model: k.model}
			}
			sum[k].add(&e.Cells[i])
		}
		for day, versions := range e.Versions {
			for _, v := range versions {
				if day <= today && (first[v] == "" || day < first[v]) {
					first[v] = day
				}
				used[v] = used[v] || (day >= from && day <= today)
			}
		}
	}
	if changed {
		state.WriteJSON(cachePath, c)
	}

	all := make([]Row, 0, len(sum))
	for _, row := range sum {
		all = append(all, *row)
	}
	sort.Slice(all, func(i, j int) bool {
		return all[i].Day < all[j].Day || (all[i].Day == all[j].Day && all[i].Model < all[j].Model)
	})
	turns := map[string]int64{}
	for _, row := range all {
		if row.Day >= from && row.Day <= today {
			r.Series = append(r.Series, row)
			if _, ok := turns[row.Model]; !ok {
				r.Models = append(r.Models, row.Model)
			}
			turns[row.Model] += row.Turns
		}
	}
	sort.Slice(r.Models, func(i, j int) bool {
		a, b := r.Models[i], r.Models[j]
		return turns[a] > turns[b] || (turns[a] == turns[b] && a < b)
	})
	for v, day := range first {
		if used[v] { // one already in use when the days begin shows from their first day: not a change
			r.Versions = append(r.Versions, Version{v, max(day, from)})
		}
	}
	sort.Slice(r.Versions, func(i, j int) bool {
		a, b := r.Versions[i], r.Versions[j]
		return a.FirstDay < b.FirstDay || (a.FirstDay == b.FirstDay && a.Version < b.Version)
	})
	recent, before := Total(all, Day(now, 6), today), Total(all, Day(now, compareDays-1), Day(now, 7))
	if recent.Turns >= minTurns && before.Turns >= minTurns {
		for _, m := range Metrics {
			var ok1, ok2 bool
			m.Recent, ok1 = Value(m.Metric, recent)
			m.Before, ok2 = Value(m.Metric, before)
			if ok1 && ok2 {
				r.Summary = append(r.Summary, m)
			}
		}
	}
	return r
}

// line is the part of a transcript line used here.
type line struct {
	Type      string `json:"type"`
	Subtype   string `json:"subtype"`
	Sidechain bool   `json:"isSidechain"`
	Meta      bool   `json:"isMeta"`
	Summary   bool   `json:"isCompactSummary"`
	Timestamp string `json:"timestamp"`
	Version   string `json:"version"`
	Origin    struct {
		Kind string `json:"kind"` // human, task-notification, peer ("" before Claude Code 2.1.3xx)
	} `json:"origin"`
	Message struct {
		ID      string          `json:"id"`
		Model   string          `json:"model"`
		Content json.RawMessage `json:"content"`
		Usage   struct {
			Output int64 `json:"output_tokens"`
		} `json:"usage"`
	} `json:"message"`
	// A prompt typed while Claude was working is written as an attachment, not as a user line.
	Attachment struct {
		Type   string `json:"type"`        // queued_command
		Mode   string `json:"commandMode"` // prompt, task-notification
		Origin struct {
			Kind string `json:"kind"`
		} `json:"origin"`
		Prompt json.RawMessage `json:"prompt"`
	} `json:"attachment"`
}

type block struct {
	Type     string `json:"type"`
	Text     string `json:"text"`
	Name     string `json:"name"`     // tool_use
	Thinking string `json:"thinking"` // thinking
	IsError  bool   `json:"is_error"` // tool_result
}

// blocks reads a message's content: text on its own, or a list of blocks (a tool's result can be
// megabytes, so it is decoded once, as what its first byte says it is).
func blocks(content json.RawMessage) []block {
	if len(content) > 0 && content[0] == '"' {
		var s string
		json.Unmarshal(content, &s)
		return []block{{Type: "text", Text: s}}
	}
	var list []block
	json.Unmarshal(content, &list)
	return list
}

// counter counts one transcript. A chain is the session's own lines (false) or a subagent's (true).
type counter struct {
	cells    map[[2]string]*Row       // by day and model
	model    map[bool]string          // of each chain's last reply
	wait     map[bool]map[string]*Row // by day: lines counted once their chain's next reply names the model
	out      map[string]int64         // message id -> output tokens counted
	versions map[[2]string]bool       // day and version
}

func (c *counter) cell(day, model string) *Row {
	k := [2]string{day, model}
	if c.cells[k] == nil {
		c.cells[k] = &Row{Day: day, Model: model}
	}
	return c.cells[k]
}

// at is where a line that names no model is counted: with the reply before it on its chain, or,
// for a prompt (next) and anything before the first reply, with the reply after it.
func (c *counter) at(side bool, day string, next bool) *Row {
	if m := c.model[side]; m != "" && !next {
		return c.cell(day, m)
	}
	if c.wait[side] == nil {
		c.wait[side] = map[string]*Row{}
	}
	if c.wait[side][day] == nil {
		c.wait[side][day] = &Row{}
	}
	return c.wait[side][day]
}

// reply notes the model a chain's reply names, and counts what waited for it.
func (c *counter) reply(side bool, model string) {
	c.model[side] = model
	for day, w := range c.wait[side] {
		c.cell(day, model).add(w)
	}
	delete(c.wait, side)
}

// scan reads one transcript line by line and counts it by day (in loc) and model; nil when it
// can't be read. sub: a subagent's own file (<session>/subagents/).
func scan(path string, sub bool, loc *time.Location) *file {
	f, err := open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	c := &counter{cells: map[[2]string]*Row{}, model: map[bool]string{}, wait: map[bool]map[string]*Row{}, out: map[string]int64{}, versions: map[[2]string]bool{}}
	br := bufio.NewReaderSize(f, 1<<20)
	var long []byte // the start of a line longer than the buffer
	for {
		raw, err := br.ReadSlice('\n')
		if err == bufio.ErrBufferFull {
			long = append(long, raw...)
			continue
		}
		if len(long) > 0 {
			raw = append(long, raw...)
			long = long[:0]
		}
		c.line(raw, sub, loc) // a last line still being written doesn't parse, and waits for the next run
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil
		}
	}
	out := &file{Cells: []Row{}, Versions: map[string][]string{}}
	for side, m := range c.model {
		c.reply(side, m) // prompts nobody answered yet go with the last reply
	}
	for _, row := range c.cells {
		if row.Turns > 0 {
			row.Sessions = 1
		}
		out.Cells = append(out.Cells, *row)
	}
	for k := range c.versions {
		out.Versions[k[0]] = append(out.Versions[k[0]], k[1])
	}
	return out
}

func (c *counter) line(raw []byte, sub bool, loc *time.Location) {
	var l line
	if json.Unmarshal(raw, &l) != nil {
		return
	}
	t, err := time.Parse(time.RFC3339, l.Timestamp)
	if err != nil {
		return
	}
	day := t.In(loc).Format("2006-01-02")
	if l.Version != "" {
		c.versions[[2]string{day, l.Version}] = true
	}
	side := sub || l.Sidechain
	switch l.Type {
	case "assistant":
		m := l.Message
		if m.Model == "" || m.Model == "<synthetic>" {
			return
		}
		c.reply(side, m.Model)
		row := c.cell(day, m.Model)
		if !side && m.ID != "" {
			// One reply is written as several lines (a block each) that repeat its token counts.
			counted, seen := c.out[m.ID]
			if !seen {
				row.Turns++
			}
			row.OutTokens += max(m.Usage.Output-counted, 0)
			c.out[m.ID] = max(m.Usage.Output, counted)
		}
		for _, b := range blocks(m.Content) {
			switch {
			case b.Type == "tool_use":
				row.ToolCalls++
				if reads[b.Name] {
					row.Reads++
				}
				if edits[b.Name] {
					row.Edits++
				}
			case b.Type == "thinking" && !side:
				row.ThinkingChars += int64(utf8.RuneCountInString(b.Thinking))
			}
		}
	case "user":
		var text []string
		result := false
		for _, b := range blocks(l.Message.Content) {
			switch b.Type {
			case "tool_result":
				result = true
				if b.IsError {
					c.at(side, day, false).ToolErrors++
				}
			case "text":
				text = append(text, b.Text)
			}
		}
		if side || result || l.Meta || l.Summary {
			return
		}
		p := strings.Join(text, "\n")
		if strings.HasPrefix(strings.TrimSpace(p), "[Request interrupted by user") {
			c.at(false, day, false).Interrupts++
		} else if l.Origin.Kind == "" || l.Origin.Kind == "human" {
			c.prompt(day, p)
		}
	case "attachment":
		if a := l.Attachment; !side && a.Type == "queued_command" && a.Mode == "prompt" && a.Origin.Kind == "human" {
			var text []string
			for _, b := range blocks(a.Prompt) {
				text = append(text, b.Text)
			}
			c.prompt(day, strings.Join(text, "\n"))
		}
	case "system":
		if l.Subtype == "compact_boundary" && !side {
			c.at(false, day, false).Compactions++
		}
	}
}

// prompt counts a message the person typed (not one Claude Code generated), with the reply after it.
func (c *counter) prompt(day, text string) {
	if _, typed := activity.Typed(text); typed {
		c.at(false, day, true).Prompts++
	}
}
