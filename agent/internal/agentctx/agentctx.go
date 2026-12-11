// Package agentctx lists what Claude Code and Codex load before you type: instruction files, skills,
// subagents, commands, MCP servers, hooks and plugins, for you and for each recent project, with an
// estimate of what each scope adds to every session. It only reads, and only names and sizes leave it:
// never a file's text, and of an MCP server never its arguments, environment, headers or full URL.
//
// Where things live: code.claude.com/docs/en/memory, /skills, /sub-agents, /mcp, /hooks,
// /plugins/loading; for Codex, ~/.codex and the .agents/skills folders.
package agentctx

import (
	"encoding/json"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/hooks"
)

type Report struct {
	Scopes []Scope `json:"scopes"`
	Codex  Codex   `json:"codex"`
}

type Scope struct {
	Scope string `json:"scope"` // user | project | managed
	Name  string `json:"name"`
	Dir   string `json:"dir"`
	// About what this scope adds to every session: its instruction files in full, and of each
	// skill, subagent and command only the name and description (the rest loads when used).
	StartupTokens int64              `json:"startup_tokens"`
	Memory        []Memory           `json:"memory"`
	Skills        []Skill            `json:"skills"`
	Agents        []Agent            `json:"agents"`
	Commands      []Command          `json:"commands"`
	MCP           []MCP              `json:"mcp"`
	Hooks         []hooks.EventCount `json:"hooks"`
	Plugins       []Plugin           `json:"plugins"`
}

type Memory struct {
	Name     string   `json:"name"`
	Path     string   `json:"path"`
	Kind     string   `json:"kind"` // memory | rule | local | agents_md | auto
	Bytes    int64    `json:"bytes"`
	Tokens   int64    `json:"tokens"`
	Modified int64    `json:"modified"` // ms
	Imports  []string `json:"imports"`  // @paths as written, of files that exist
	startup  int64    // bytes read at the start of a session, with its imports
}

type Skill struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Source      string `json:"source"` // user | project | plugin:<name> (Codex: also system)
	Path        string `json:"path"`   // its folder
	Bytes       int64  `json:"bytes"`  // SKILL.md
	Tokens      int64  `json:"tokens"`
	Files       int    `json:"files"`
	listed      int    // characters of it in every session's list of skills
}

type Agent struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Model       string `json:"model"`
	Source      string `json:"source"`
	Path        string `json:"path"`
	Bytes       int64  `json:"bytes"`
	Tokens      int64  `json:"tokens"`
}

type Command struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Source      string `json:"source"`
	Path        string `json:"path"`
	Bytes       int64  `json:"bytes"`
}

type MCP struct {
	Name      string `json:"name"`
	Transport string `json:"transport"` // stdio | http | sse | ws
	Target    string `json:"target"`    // the command's name, or the URL's host
	Source    string `json:"source"`
}

type Plugin struct {
	Name        string `json:"name"`
	Marketplace string `json:"marketplace"`
	Enabled     bool   `json:"enabled"`
}

type Codex struct {
	Dir     string   `json:"dir"` // "" when Codex isn't installed
	Memory  []Memory `json:"memory"`
	MCP     []MCP    `json:"mcp"`
	Prompts []Prompt `json:"prompts"`
	Skills  []Skill  `json:"skills"`
}

type Prompt struct {
	Name  string `json:"name"`
	Path  string `json:"path"`
	Bytes int64  `json:"bytes"`
}

// Project is a folder sessions ran in, and where Claude Code keeps its notes about it.
type Project struct {
	Dir    string
	Memory string // <claude dir>/projects/<project>/memory
}

// Options says where to look.
type Options struct {
	Home       string
	ClaudeDirs []string
	Account    func(claudeDir string) string // its .claude.json (state.AccountFile)
	Managed    string                        // the folder of the managed CLAUDE.md
	CodexDir   string
	Projects   []Project
}

// Projects finds the folders to show, 8 at most: those of the sessions in the activity folder
// (newest first), then the most recently used by transcript time. Folders that are gone are left out.
func Projects(activityDir string, claudeDirs []string) []Project {
	var transcripts []string
	for _, s := range activity.List(activityDir) {
		if s.Transcript != "" {
			transcripts = append(transcripts, s.Transcript)
		}
	}
	type used struct {
		transcript string
		at         int64
	}
	var recent []used
	for _, d := range claudeDirs {
		folders, _ := os.ReadDir(filepath.Join(d, "projects"))
		for _, folder := range folders {
			newest := used{}
			files, _ := filepath.Glob(filepath.Join(d, "projects", folder.Name(), "*.jsonl"))
			for _, f := range files {
				if info, err := os.Stat(f); err == nil && info.ModTime().UnixMilli() > newest.at {
					newest = used{f, info.ModTime().UnixMilli()}
				}
			}
			if newest.transcript != "" {
				recent = append(recent, newest)
			}
		}
	}
	sort.Slice(recent, func(i, j int) bool { return recent[i].at > recent[j].at })
	for _, r := range recent {
		transcripts = append(transcripts, r.transcript)
	}
	var out []Project
	seen := map[string]bool{}
	for _, t := range transcripts {
		if len(out) == 8 {
			break
		}
		dir := activity.Cwd(t)
		if info, err := os.Stat(dir); dir == "" || seen[dir] || err != nil || !info.IsDir() {
			continue
		}
		seen[dir] = true
		out = append(out, Project{Dir: dir, Memory: filepath.Join(filepath.Dir(t), "memory")})
	}
	return out
}

// Scan reads everything. Lists are never null.
func Scan(o Options) Report {
	r := Report{Scopes: []Scope{}}
	if m := memory(filepath.Join(o.Managed, "CLAUDE.md"), "memory", ""); m != nil && o.Managed != "" {
		s := scope("managed", "Your organization (every project)", o.Managed)
		s.add(m)
		r.Scopes = append(r.Scopes, finish(s))
	}
	var accounts, users []map[string]any // per Claude folder: its .claude.json and settings.json
	for _, d := range o.ClaudeDirs {
		account, user := readJSON(o.Account(d)), readJSON(filepath.Join(d, "settings.json"))
		accounts, users = append(accounts, account), append(users, user)
		s := scope("user", "You (every project)", d)
		s.add(memory(filepath.Join(d, "CLAUDE.md"), "memory", o.Home))
		s.rules(filepath.Join(d, "rules"), o.Home)
		s.components(d, "user")
		synced, _ := filepath.Glob(filepath.Join(d, "skills", "synced", "*")) // from the claude.ai account
		for _, bucket := range synced {
			s.Skills = append(s.Skills, skills(bucket, "plugin:anthropic-skills")...)
		}
		s.MCP = append(s.MCP, servers(account["mcpServers"], "user")...)
		s.Hooks = hooks.Counts(user)
		s.plugins(d, "", user)
		r.Scopes = append(r.Scopes, finish(s))
	}
	for _, p := range o.Projects {
		s := scope("project", filepath.Base(p.Dir), p.Dir)
		// CLAUDE.md files load from the folder and every folder above it (not the root).
		for dir := p.Dir; dir != filepath.Dir(dir); dir = filepath.Dir(dir) {
			s.add(memory(filepath.Join(dir, "CLAUDE.md"), "memory", p.Dir))
			if !contains(o.ClaudeDirs, filepath.Join(dir, ".claude")) { // that one is yours, listed above
				s.add(memory(filepath.Join(dir, ".claude", "CLAUDE.md"), "memory", p.Dir))
			}
			s.add(memory(filepath.Join(dir, "CLAUDE.local.md"), "local", p.Dir))
		}
		own := len(s.Memory) > 0
		s.rules(filepath.Join(p.Dir, ".claude", "rules"), p.Dir)
		for _, f := range []string{"AGENTS.md", filepath.Join(".claude", "AGENTS.md")} {
			// What Codex reads; Claude Code reads it only when the project has no CLAUDE.md
			// (when a CLAUDE.md imports it, it is counted there).
			if m := memory(filepath.Join(p.Dir, f), "agents_md", p.Dir); m != nil {
				if own {
					m.startup = 0
				}
				s.add(m)
			}
		}
		// Claude's own notes about the project: the first 200 lines or 25 KB load.
		if m := memory(filepath.Join(p.Memory, "MEMORY.md"), "auto", ""); m != nil {
			b, _ := os.ReadFile(m.Path)
			if lines := strings.SplitAfterN(string(b), "\n", 201); len(lines) > 200 {
				b = b[:len(b)-len(lines[200])]
			}
			m.startup = min(int64(len(b)), 25<<10)
			s.Memory = append(s.Memory, *m)
		}
		s.components(filepath.Join(p.Dir, ".claude"), "project")
		s.MCP = append(s.MCP, servers(readJSON(filepath.Join(p.Dir, ".mcp.json"))["mcpServers"], "project")...)
		shared, local := readJSON(filepath.Join(p.Dir, ".claude", "settings.json")), readJSON(filepath.Join(p.Dir, ".claude", "settings.local.json"))
		s.Hooks = hooks.Counts(shared, local)
		for i, d := range o.ClaudeDirs {
			// Servers added for this project only are kept in .claude.json, under the project's path.
			s.MCP = append(s.MCP, servers(asMap(asMap(accounts[i]["projects"])[p.Dir])["mcpServers"], "project")...)
			s.plugins(d, p.Dir, local, shared, users[i])
		}
		r.Scopes = append(r.Scopes, finish(s))
	}
	r.Codex = codex(o)
	return r
}

func scope(kind, name, dir string) *Scope {
	return &Scope{Scope: kind, Name: name, Dir: dir, Memory: []Memory{}, Skills: []Skill{}, Agents: []Agent{}, Commands: []Command{}, MCP: []MCP{}, Hooks: []hooks.EventCount{}, Plugins: []Plugin{}}
}

// add lists an instruction file (nil: not there) under its path from the scope's folder.
func (s *Scope) add(m *Memory) {
	if m != nil {
		if name, err := filepath.Rel(s.Dir, m.Path); err == nil {
			m.Name = name
		}
		s.Memory = append(s.Memory, *m)
	}
}

// rules adds a rules folder's Markdown files, at any depth. One with a paths: field loads only when
// Claude works on matching files, so it isn't part of the start.
func (s *Scope) rules(dir, root string) {
	for _, f := range markdown(dir) {
		if m := memory(f, "rule", root); m != nil {
			b, _ := os.ReadFile(f)
			if _, scoped := frontMatter(string(b))["paths"]; scoped {
				m.startup = 0
			}
			s.add(m)
		}
	}
}

// components adds the skills, subagents and commands of a .claude folder or a plugin.
func (s *Scope) components(dir, source string) {
	s.Skills = append(s.Skills, skills(filepath.Join(dir, "skills"), source)...)
	for _, f := range markdown(filepath.Join(dir, "agents")) {
		b, _ := os.ReadFile(f)
		fm := frontMatter(string(b))
		s.Agents = append(s.Agents, Agent{Name: or(fm["name"], stem(f)), Description: fm["description"], Model: fm["model"], Source: source, Path: f, Bytes: int64(len(b)), Tokens: tokens(int64(len(b)))})
	}
	for _, f := range markdown(filepath.Join(dir, "commands")) {
		b, _ := os.ReadFile(f)
		fm := frontMatter(string(b))
		s.Commands = append(s.Commands, Command{Name: stem(f), Description: or(fm["description"], firstLine(fm[""])), Source: source, Path: f, Bytes: int64(len(b))})
	}
}

// plugins adds the plugins installed for this scope (project "" = for you everywhere) and what the
// enabled ones bring. settings: where enabledPlugins is looked up, the first that names a plugin wins.
func (s *Scope) plugins(claudeDir, project string, settings ...map[string]any) {
	var installed struct {
		Plugins map[string]json.RawMessage `json:"plugins"` // "<name>@<marketplace>": its installs
	}
	b, _ := os.ReadFile(filepath.Join(claudeDir, "plugins", "installed_plugins.json"))
	json.Unmarshal(b, &installed)
	type install struct {
		Scope       string `json:"scope"` // user | project | local | managed
		InstallPath string `json:"installPath"`
		ProjectPath string `json:"projectPath"`
	}
	roots := map[string]string{} // id → its folder
	for id, raw := range installed.Plugins {
		var list []install
		if json.Unmarshal(raw, &list) != nil {
			var one install
			json.Unmarshal(raw, &one)
			list = []install{one}
		}
		for _, in := range list {
			if here := in.Scope == "project" || in.Scope == "local"; (project == "" && !here) || (project != "" && here && in.ProjectPath == project) {
				roots[id] = in.InstallPath
			}
		}
	}
	if project == "" { // turned on for the claude.ai account: plugins/synced/<account>/<plugin>
		synced, _ := filepath.Glob(filepath.Join(claudeDir, "plugins", "synced", "*", "*"))
		for _, dir := range synced {
			if info, err := os.Stat(dir); err == nil && info.IsDir() && !strings.HasPrefix(filepath.Base(dir), ".") {
				roots[filepath.Base(dir)+"@synced"] = dir
			}
		}
	}
	ids := make([]string, 0, len(roots))
	for id := range roots {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		name, marketplace, _ := strings.Cut(id, "@")
		on := true
		for i := len(settings) - 1; i >= 0; i-- {
			if v, ok := asMap(settings[i]["enabledPlugins"])[id].(bool); ok {
				on = v
			}
		}
		s.Plugins = append(s.Plugins, Plugin{Name: name, Marketplace: marketplace, Enabled: on})
		if !on || roots[id] == "" {
			continue
		}
		source := "plugin:" + name
		s.components(roots[id], source)
		own := readJSON(filepath.Join(roots[id], ".mcp.json"))
		if inner, ok := own["mcpServers"]; ok {
			s.MCP = append(s.MCP, servers(inner, source)...)
		} else {
			s.MCP = append(s.MCP, servers(own, source)...)
		}
		s.MCP = append(s.MCP, servers(readJSON(filepath.Join(roots[id], ".claude-plugin", "plugin.json"))["mcpServers"], source)...)
	}
}

// finish adds up what the scope puts into every session.
func finish(s *Scope) Scope {
	var bytes int64
	for _, m := range s.Memory {
		bytes += m.startup
	}
	for _, k := range s.Skills {
		bytes += int64(k.listed)
	}
	for _, a := range s.Agents {
		bytes += int64(len(a.Name) + len(a.Description))
	}
	for _, c := range s.Commands {
		bytes += int64(len(c.Name) + len(c.Description))
	}
	s.StartupTokens = tokens(bytes)
	return *s
}

// tokens estimates tokens from bytes: about four characters each.
func tokens(bytes int64) int64 { return (bytes + 2) / 4 }

var (
	codeSpan = regexp.MustCompile("`[^`]*`")
	imported = regexp.MustCompile(`(?:^|\s)@((?:\\ |[^\s\\])+)`)
)

// memory describes one instruction file, nil when it isn't there. With a root (the project, or
// home), the files it imports with @path count toward the start when they are inside that root; the
// imports of those files are not followed.
func memory(path, kind, root string) *Memory {
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return nil
	}
	m := &Memory{Name: filepath.Base(path), Path: path, Kind: kind, Bytes: info.Size(), Tokens: tokens(info.Size()), Modified: info.ModTime().UnixMilli(), Imports: []string{}, startup: info.Size()}
	if root == "" {
		return m
	}
	b, _ := os.ReadFile(path)
	home, _ := os.UserHomeDir()
	fenced := false
	for _, line := range strings.Split(string(b), "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "```") {
			fenced = !fenced
		}
		if fenced {
			continue
		}
		for _, match := range imported.FindAllStringSubmatch(codeSpan.ReplaceAllString(line, " "), -1) {
			target := strings.ReplaceAll(match[1], `\ `, " ")
			if rest, ok := strings.CutPrefix(target, "~/"); ok {
				target = filepath.Join(home, rest)
			} else if !filepath.IsAbs(target) {
				target = filepath.Join(filepath.Dir(path), target)
			}
			target = filepath.Clean(target)
			inside := strings.HasPrefix(target, root+string(filepath.Separator)) || (home != "" && strings.HasPrefix(target, home+string(filepath.Separator)))
			if info, err := os.Stat(target); inside && err == nil && info.Mode().IsRegular() && !contains(m.Imports, match[1]) {
				m.Imports = append(m.Imports, match[1])
				m.startup += info.Size()
			}
		}
	}
	return m
}

// skills lists the skills of a folder: <dir>/<name>/SKILL.md.
func skills(dir, source string) []Skill {
	var out []Skill
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		folder := filepath.Join(dir, e.Name())
		b, err := os.ReadFile(filepath.Join(folder, "SKILL.md"))
		if err != nil || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		fm := frontMatter(string(b))
		k := Skill{Name: or(fm["name"], e.Name()), Description: or(fm["description"], firstLine(fm[""])), Source: source, Path: folder, Bytes: int64(len(b)), Tokens: tokens(int64(len(b)))}
		filepath.WalkDir(folder, func(_ string, d fs.DirEntry, err error) error {
			if err == nil && !d.IsDir() {
				k.Files++
			}
			return nil
		})
		// Listed in every session: the name and up to 1,536 characters of description, unless only
		// the person can start it.
		if fm["disable-model-invocation"] != "true" {
			k.listed = len(k.Name) + min(len(k.Description)+len(fm["when_to_use"]), 1536)
		}
		out = append(out, k)
	}
	return out
}

// markdown lists the .md files under dir, at any depth, in order.
func markdown(dir string) []string {
	var out []string
	filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.EqualFold(filepath.Ext(path), ".md") {
			out = append(out, path)
		}
		return nil
	})
	return out
}

// frontMatter reads the "key: value" lines between the --- lines a Markdown file starts with (a
// value may go on over indented lines); the text after them is under "". No YAML beyond that.
func frontMatter(text string) map[string]string {
	text = strings.ReplaceAll(strings.TrimPrefix(text, "\ufeff"), "\r\n", "\n")
	m := map[string]string{"": text}
	head, body, ok := strings.Cut(strings.TrimPrefix(text, "---\n"), "\n---")
	if !ok || !strings.HasPrefix(text, "---\n") {
		return m
	}
	_, m[""], _ = strings.Cut(body, "\n")
	key := ""
	for _, line := range strings.Split(head, "\n") {
		k, v, found := strings.Cut(line, ":")
		switch v = strings.TrimSpace(v); {
		case found && line == strings.TrimLeft(line, " \t-#"): // a key at the start of the line
			key = strings.TrimSpace(k)
			if strings.Trim(v, ">|+-") == "" { // "description: >" then the text on the next lines
				v = ""
			}
			if len(v) > 1 && (v[0] == '"' || v[0] == '\'') && v[len(v)-1] == v[0] {
				v = v[1 : len(v)-1]
			}
			m[key] = v
		case key != "" && strings.TrimSpace(line) != "":
			m[key] = strings.TrimSpace(m[key] + " " + strings.TrimSpace(line))
		}
	}
	return m
}

// servers reads an mcpServers object. Only the name, the kind of connection and the command's name
// or the URL's host are kept: arguments, environment, headers and the rest of a URL hold secrets.
func servers(v any, source string) []MCP {
	var out []MCP
	for name, raw := range asMap(v) {
		cfg, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		kind, _ := cfg["type"].(string)
		command, _ := cfg["command"].(string)
		address, _ := cfg["url"].(string)
		out = append(out, server(name, kind, command, address, source))
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func server(name, kind, command, address, source string) MCP {
	m := MCP{Name: name, Transport: kind, Source: source}
	switch {
	case kind == "streamable-http" || (kind == "" && address != ""):
		m.Transport = "http"
	case kind == "":
		m.Transport = "stdio"
	}
	if address != "" {
		if u, err := url.Parse(address); err == nil {
			m.Target = u.Host // no user:password@, path or query
		}
	} else if words := strings.Fields(command); len(words) > 0 { // a command line: its first word only
		m.Target = words[0][strings.LastIndexAny(words[0], `/\`)+1:]
	}
	return m
}

var codexServer = regexp.MustCompile(`^\[mcp_servers\.(?:"([^"]+)"|([A-Za-z0-9_-]+))\]`)

// codex reads what Codex loads: ~/.codex/AGENTS.md, the [mcp_servers.<name>] tables of config.toml
// (a line scan: name, and command or url only), its saved prompts, and its skills.
func codex(o Options) Codex {
	c := Codex{Memory: []Memory{}, MCP: []MCP{}, Prompts: []Prompt{}, Skills: []Skill{}}
	if info, err := os.Stat(o.CodexDir); err == nil && info.IsDir() && o.CodexDir != "" {
		c.Dir = o.CodexDir
		if m := memory(filepath.Join(o.CodexDir, "AGENTS.md"), "agents_md", ""); m != nil {
			c.Memory = append(c.Memory, *m)
		}
		b, _ := os.ReadFile(filepath.Join(o.CodexDir, "config.toml"))
		var name, command, address string
		flush := func() {
			if name != "" {
				c.MCP = append(c.MCP, server(name, "", command, address, "user"))
			}
			name, command, address = "", "", ""
		}
		for _, line := range strings.Split(string(b), "\n") {
			line = strings.TrimSpace(line)
			if strings.HasPrefix(line, "[") {
				flush()
				if m := codexServer.FindStringSubmatch(line); m != nil {
					name = m[1] + m[2]
				}
			} else if k, v, ok := strings.Cut(line, "="); ok && name != "" {
				switch v = strings.Trim(strings.TrimSpace(v), `"'`); strings.TrimSpace(k) {
				case "command":
					command = v
				case "url":
					address = v
				}
			}
		}
		flush()
		for _, f := range markdown(filepath.Join(o.CodexDir, "prompts")) {
			if info, err := os.Stat(f); err == nil {
				c.Prompts = append(c.Prompts, Prompt{Name: stem(f), Path: f, Bytes: info.Size()})
			}
		}
		c.Skills = append(skills(filepath.Join(o.CodexDir, "skills"), "user"), skills(filepath.Join(o.CodexDir, "skills", ".system"), "system")...)
	}
	c.Skills = append(c.Skills, skills(filepath.Join(o.Home, ".agents", "skills"), "user")...)
	for _, p := range o.Projects {
		c.Skills = append(c.Skills, skills(filepath.Join(p.Dir, ".agents", "skills"), "project")...)
	}
	if c.Skills == nil {
		c.Skills = []Skill{}
	}
	return c
}

func readJSON(path string) map[string]any {
	m := map[string]any{}
	if b, err := os.ReadFile(path); err == nil {
		json.Unmarshal(b, &m)
	}
	return m
}

func asMap(v any) map[string]any { m, _ := v.(map[string]any); return m }

func stem(path string) string {
	return strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))
}

func or(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

func firstLine(text string) string {
	for _, line := range strings.Split(text, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			return line
		}
	}
	return ""
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}
