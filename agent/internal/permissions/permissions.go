package permissions

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"time"

	"devicetally/agent/internal/hooks"
)

// Entry is one permission prompt as the log keeps it: when, where, and the rule that would have
// answered it. Never the command, the file or the address itself.
type Entry struct {
	At      int64  `json:"at"` // ms
	Session string `json:"session"`
	Project string `json:"project"`
	Cwd     string `json:"cwd"` // the folder the session started in
	Tool    string `json:"tool"`
	Rule    string `json:"rule"`
	Risky   bool   `json:"risky"`
}

// The log is cut back to the newest keepLines once it has more than maxLines.
const maxLines, keepLines = 4000, 2000

// Path is the log: one JSON line per prompt, in the agent's state folder.
func Path(stateDir string) string { return filepath.Join(stateDir, "permissions.jsonl") }

// Record logs a PermissionRequest hook's input (as Claude Code sent it) for a session with this
// project name and start folder. Runs inside the hook: local, and well under a millisecond.
func Record(stateDir string, input []byte, project, root string, now int64) {
	var r Request
	json.Unmarshal(input, &r)
	if r.Tool == "" || r.Tool == "AskUserQuestion" || r.Tool == "ExitPlanMode" {
		return // a question or a plan to read: no rule answers those
	}
	if root == "" {
		root = r.Cwd
	}
	if r.Cwd == "" {
		r.Cwd = root
	}
	if project == "" && root != "" {
		project = filepath.Base(root)
	}
	rule, risky := Rule(r, root)
	Log(stateDir, Entry{At: now, Session: r.Session, Project: project, Cwd: root, Tool: r.Tool, Rule: rule, Risky: risky})
}

// Log appends one entry.
func Log(stateDir string, e Entry) {
	var line bytes.Buffer
	enc := json.NewEncoder(&line) // ends the line itself
	enc.SetEscapeHTML(false)
	if enc.Encode(e) != nil || os.MkdirAll(stateDir, 0o700) != nil {
		return
	}
	f, err := os.OpenFile(Path(stateDir), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	f.Write(line.Bytes())
	info, _ := f.Stat()
	f.Close()
	if info != nil && info.Size() > maxLines*64 { // a line is longer than that: not worth counting before
		trim(Path(stateDir))
	}
}

func trim(path string) {
	b, err := os.ReadFile(path)
	n := bytes.Count(b, []byte("\n"))
	if err != nil || n <= maxLines {
		return
	}
	for ; n > keepLines; n-- {
		b = b[bytes.IndexByte(b, '\n')+1:]
	}
	tmp := path + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, path)
	}
}

// Read returns the logged prompts, oldest first.
func Read(stateDir string) []Entry {
	f, err := os.Open(Path(stateDir))
	if err != nil {
		return nil
	}
	defer f.Close()
	var out []Entry
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		var e Entry
		if json.Unmarshal(sc.Bytes(), &e) == nil && e.Rule != "" {
			out = append(out, e)
		}
	}
	return out
}

// Report is what was asked over a number of days, by rule.
type Report struct {
	Days   int    `json:"days"`
	Asked  int    `json:"asked"`   // prompts in those days
	PerDay []Day  `json:"per_day"` // every day, oldest first
	Rules  []Stat `json:"rules"`   // most asked first
	// Prompts that allowing the rules worth allowing would remove: those asked 3 times or more
	// that are neither risky nor allowed already.
	WouldSave int `json:"would_save"`
}

type Day struct {
	Day   string `json:"day"` // YYYY-MM-DD, local time
	Count int    `json:"count"`
}

type Stat struct {
	Rule     string   `json:"rule"`
	Tool     string   `json:"tool"`
	Count    int      `json:"count"`
	Projects []string `json:"projects"`
	Last     int64    `json:"last"`    // ms
	Risky    bool     `json:"risky"`   // never suggested: allowing it for good would let through commands that should ask
	Allowed  bool     `json:"allowed"` // already in an allow list that applies where it was asked
	// Where: "" the user's settings, else the project folder whose .claude/settings(.local).json holds it.
	AllowedIn string `json:"allowed_in"`
	cwds      []string
}

// Suggest reports whether a rule is worth allowing: asked again and again, not risky, not allowed yet.
func (s Stat) Suggest() bool { return s.Count >= 3 && !s.Risky && !s.Allowed }

// Summarize adds up the prompts of the last days (today included). allowed says whether a rule is
// already allowed in one of the folders it was asked in (see Allowed).
func Summarize(entries []Entry, days int, now time.Time, allowed func(rule string, cwds []string) (string, bool)) Report {
	days = max(days, 1)
	r := Report{Days: days, Rules: []Stat{}}
	perDay := map[string]int{}
	for i := days - 1; i >= 0; i-- {
		r.PerDay = append(r.PerDay, Day{Day: now.Local().AddDate(0, 0, -i).Format("2006-01-02")})
	}
	at := map[string]int{}
	for _, e := range entries {
		day := time.UnixMilli(e.At).Local().Format("2006-01-02")
		if day < r.PerDay[0].Day || day > r.PerDay[days-1].Day {
			continue
		}
		r.Asked++
		perDay[day]++
		rule := Canon(e.Rule)
		i, seen := at[rule]
		if !seen {
			i = len(r.Rules)
			at[rule] = i
			r.Rules = append(r.Rules, Stat{Rule: rule, Tool: e.Tool, Projects: []string{}, Risky: RiskyRule(rule)})
		}
		s := &r.Rules[i]
		s.Count++
		s.Last = max(s.Last, e.At)
		s.Risky = s.Risky || e.Risky
		if e.Project != "" && !contains(s.Projects, e.Project) {
			s.Projects = append(s.Projects, e.Project)
		}
		if e.Cwd != "" && !contains(s.cwds, e.Cwd) {
			s.cwds = append(s.cwds, e.Cwd)
		}
	}
	for i := range r.PerDay {
		r.PerDay[i].Count = perDay[r.PerDay[i].Day]
	}
	for i := range r.Rules {
		s := &r.Rules[i]
		sort.Strings(s.Projects)
		if allowed != nil {
			s.AllowedIn, s.Allowed = allowed(s.Rule, s.cwds)
		}
		if s.Suggest() {
			r.WouldSave += s.Count
		}
	}
	sort.SliceStable(r.Rules, func(i, j int) bool {
		a, b := r.Rules[i], r.Rules[j]
		return a.Count > b.Count || (a.Count == b.Count && (a.Last > b.Last || (a.Last == b.Last && a.Rule < b.Rule)))
	})
	return r
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// allowList finds permissions.allow in settings (as hooks.Load reads them). An error when the file
// holds something else there: it is left alone.
func allowList(s map[string]any, path string) (perms map[string]any, list []any, err error) {
	if v, ok := s["permissions"]; ok && v != nil { // null: none
		if perms, ok = v.(map[string]any); !ok {
			return nil, nil, fmt.Errorf("%s: \"permissions\" isn't an object, not touching it", path)
		}
	}
	if v, ok := perms["allow"]; ok && v != nil {
		if list, ok = v.([]any); !ok {
			return nil, nil, fmt.Errorf("%s: \"permissions.allow\" isn't a list, not touching it", path)
		}
	}
	return perms, list, nil
}

func has(list []any, rule string) bool {
	for _, v := range list {
		if s, _ := v.(string); Canon(s) == Canon(rule) {
			return true
		}
	}
	return false
}

// Allowed reads the allow lists: the user's (settings.json in each Claude config folder) at once,
// a project's (.claude/settings.json and .claude/settings.local.json in the folder a session
// started in, or above it: Claude Code keeps them at the repository's root) when first asked.
// The function it returns says whether a rule is in the user's list ("") or in the list of one of
// cwds (the folder whose .claude holds it, the nearest one), so it can be taken out of the right file.
func Allowed(claudeDirs []string) func(rule string, cwds []string) (in string, ok bool) {
	read := func(into map[string]string, dir, path string) {
		if s, _, err := hooks.Load(path); err == nil {
			if _, list, err := allowList(s, path); err == nil {
				for _, v := range list {
					if rule, ok := v.(string); ok {
						if _, seen := into[Canon(rule)]; !seen {
							into[Canon(rule)] = dir
						}
					}
				}
			}
		}
	}
	user := map[string]string{}
	for _, d := range claudeDirs {
		read(user, "", filepath.Join(d, "settings.json"))
	}
	projects := map[string]map[string]string{}
	return func(rule string, cwds []string) (string, bool) {
		if _, ok := user[Canon(rule)]; ok {
			return "", true
		}
		for _, cwd := range cwds {
			if projects[cwd] == nil {
				projects[cwd] = map[string]string{}
				for dir := cwd; ; dir = filepath.Dir(dir) {
					read(projects[cwd], dir, filepath.Join(dir, ".claude", "settings.json"))
					read(projects[cwd], dir, filepath.Join(dir, ".claude", "settings.local.json"))
					if filepath.Dir(dir) == dir {
						break
					}
				}
			}
			if dir, ok := projects[cwd][Canon(rule)]; ok {
				return dir, true
			}
		}
		return "", false
	}
}

// Allow adds a rule to permissions.allow in a Claude settings file, keeping everything else in it
// (the file as it was is saved next to it; one that isn't valid JSON is refused). False: the rule
// was there already, in either spelling.
func Allow(path, rule string) (bool, error) {
	s, original, err := hooks.Load(path)
	if err != nil {
		return false, err
	}
	perms, list, err := allowList(s, path)
	if err != nil || has(list, rule) {
		return false, err
	}
	if perms == nil {
		perms = map[string]any{}
		s["permissions"] = perms
	}
	perms["allow"] = append(list, rule)
	return true, hooks.Save(path, s, original)
}

// Remove takes a rule (in either spelling) out of permissions.allow again. False: it wasn't there.
func Remove(path, rule string) (bool, error) {
	s, original, err := hooks.Load(path)
	if err != nil {
		return false, err
	}
	perms, list, err := allowList(s, path)
	if err != nil || !has(list, rule) {
		return false, err
	}
	var keep []any
	for _, v := range list {
		if !has([]any{v}, rule) {
			keep = append(keep, v)
		}
	}
	perms["allow"] = keep
	if len(keep) == 0 { // as it was before the rule was added
		if delete(perms, "allow"); len(perms) == 0 {
			delete(s, "permissions")
		}
	}
	return true, hooks.Save(path, s, original)
}
