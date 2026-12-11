package agentctx

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// tree writes files (slash paths under root → content).
func tree(t *testing.T, root string, files map[string]string) {
	t.Helper()
	for name, content := range files {
		p := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func asJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// names lists what a scope holds, one word per thing, to compare at a glance.
func names(s Scope) string {
	var out []string
	for _, m := range s.Memory {
		out = append(out, fmt.Sprintf("%s:%s%v", m.Kind, filepath.ToSlash(m.Name), m.Imports))
	}
	for _, k := range s.Skills {
		out = append(out, fmt.Sprintf("skill:%s(%s,%d files)", k.Name, k.Source, k.Files))
	}
	for _, a := range s.Agents {
		out = append(out, fmt.Sprintf("agent:%s(%s,%s)", a.Name, a.Source, a.Model))
	}
	for _, c := range s.Commands {
		out = append(out, fmt.Sprintf("command:%s(%s)", c.Name, c.Source))
	}
	for _, m := range s.MCP {
		out = append(out, fmt.Sprintf("mcp:%s(%s,%s,%s)", m.Name, m.Transport, m.Target, m.Source))
	}
	for _, h := range s.Hooks {
		out = append(out, fmt.Sprintf("hook:%s %d/%d", h.Event, h.Ours, h.Count))
	}
	for _, p := range s.Plugins {
		out = append(out, fmt.Sprintf("plugin:%s@%s=%v", p.Name, p.Marketplace, p.Enabled))
	}
	return strings.Join(out, "\n")
}

func TestScanListsWhatLoadsAndKeepsSecretsOut(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	claude := filepath.Join(home, ".claude")
	app := filepath.Join(home, "work", "app") // has a CLAUDE.md, and one above it
	lib := filepath.Join(home, "lib")         // only an AGENTS.md
	managed := filepath.Join(home, "managed")
	cache := filepath.Join(claude, "plugins", "cache", "market", "tools", "1.0.0")
	userMemory := "Be brief.\n@notes.md and @~/shared/style.md and @missing.md, not `@quoted.md`, not me@example.com\n```\n@fenced.md\n```\n"
	skill := "---\nname: release\ndescription: >\n  Cut a release:\n  tag and publish.\nwhen_to_use: when asked to ship\n---\n# Release\nSteps.\n"
	tree(t, home, map[string]string{
		".claude/CLAUDE.md":                       userMemory,
		".claude/notes.md":                        strings.Repeat("n", 400),
		".claude/quoted.md":                       "x",
		".claude/fenced.md":                       "x",
		"shared/style.md":                         strings.Repeat("s", 800),
		".claude/rules/style.md":                  strings.Repeat("r", 40),
		".claude/rules/go/tests.md":               "---\npaths:\n  - \"**/*_test.go\"\n---\n" + strings.Repeat("t", 4000),
		".claude/skills/release/SKILL.md":         skill,
		".claude/skills/release/scripts/tag.sh":   "git tag",
		".claude/skills/plain/SKILL.md":           "\nFirst line is the description.\nMore.\n",
		".claude/skills/manual/SKILL.md":          "---\ndescription: \"Only when typed\"\ndisable-model-invocation: true\n---\n",
		".claude/skills/.trash/old/SKILL.md":      "---\nname: old\n---\n",
		".claude/skills/synced/acct/pdf/SKILL.md": "---\nname: pdf\ndescription: Read PDFs\n---\n",
		".claude/agents/review/reviewer.md":       "---\nname: reviewer\ndescription: 'Reviews code'\nmodel: sonnet\ntools: Read, Grep\n---\nYou review.\n",
		".claude/commands/deploy.md":              "---\ndescription: Deploy it\n---\nRun the deploy.\n",
		".claude/settings.json": `{"enabledPlugins":{"off@market":false},"hooks":{"Stop":[{"hooks":[
			{"type":"command","command":"\"` + filepath.ToSlash(home) + `/.devicetally/bin/devicetally\" hook Stop"},{"type":"command","command":"say done --token SECRET"}]}]}}`,
		".claude.json": `{"mcpServers":{
			"files":{"command":"/opt/tools/bin/files-server","args":["--key","SECRET"],"env":{"TOKEN":"SECRET"}},
			"line":{"command":"npx -y @acme/server --token SECRET"},
			"remote":{"type":"http","url":"https://user:SECRET@mcp.example.com:8443/v1?key=SECRET","headers":{"Authorization":"Bearer SECRET"}},
			"events":{"type":"sse","url":"https://sse.example.com/SECRET"},
			"odd":{"url":"mcp.example.com/SECRET"}},
			"projects":{` + asJSON(app) + `:{"mcpServers":{"mine":{"command":"node","args":["SECRET.js"]}}}}}`,
		".claude/plugins/installed_plugins.json": `{"version":2,"plugins":{
			"tools@market":[{"scope":"user","installPath":` + asJSON(cache) + `,"version":"1.0.0"}],
			"off@market":[{"scope":"user","installPath":` + asJSON(cache) + `}],
			"team@market":[{"scope":"project","projectPath":` + asJSON(app) + `,"installPath":` + asJSON(filepath.Join(home, "teamplugin")) + `}]}}`,
		".claude/plugins/cache/market/tools/1.0.0/skills/lint/SKILL.md":       "---\ndescription: Lint\n---\n",
		".claude/plugins/cache/market/tools/1.0.0/agents/fixer.md":            "---\nname: fixer\ndescription: Fixes\n---\n",
		".claude/plugins/cache/market/tools/1.0.0/commands/fmt.md":            "Format the code.\n",
		".claude/plugins/cache/market/tools/1.0.0/.mcp.json":                  `{"db":{"command":"${CLAUDE_PLUGIN_ROOT}/servers/db","env":{"DB_URL":"SECRET"}}}`,
		".claude/plugins/cache/market/tools/1.0.0/.claude-plugin/plugin.json": `{"name":"tools","mcpServers":{"api":{"type":"streamable-http","url":"https://api.example.com/mcp"}}}`,
		"teamplugin/skills/standup/SKILL.md":                                  "---\ndescription: Standup\n---\n",
		".claude/projects/-app/memory/MEMORY.md":                              strings.Repeat("- a note\n", 300),
		"managed/CLAUDE.md":                                                   strings.Repeat("m", 200),

		"work/CLAUDE.md":                        strings.Repeat("w", 100),
		"work/app/CLAUDE.md":                    "See @AGENTS.md and @docs/api.md\n",
		"work/app/docs/api.md":                  strings.Repeat("d", 1200),
		"work/app/.claude/CLAUDE.md":            strings.Repeat("c", 80),
		"work/app/CLAUDE.local.md":              strings.Repeat("l", 60),
		"work/app/AGENTS.md":                    strings.Repeat("a", 2000),
		"work/app/.claude/rules/api.md":         strings.Repeat("r", 120),
		"work/app/.claude/skills/x/SKILL.md":    "---\nname: x\ndescription: Does x\n---\n",
		"work/app/.mcp.json":                    `{"mcpServers":{"tickets":{"type":"http","url":"https://tickets.example.com/mcp","headers":{"X-Key":"SECRET"}}}}`,
		"work/app/.claude/settings.json":        `{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"./check.sh SECRET"}]}]}}`,
		"work/app/.claude/settings.local.json":  `{"enabledPlugins":{"team@market":true},"hooks":{"PreToolUse":[{"hooks":[{"type":"command","command":"./mine.sh"}]}]}}`,
		"work/app/.agents/skills/ship/SKILL.md": "---\nname: ship\ndescription: Ship it\n---\n",
		"lib/AGENTS.md":                         strings.Repeat("a", 1000),

		".codex/AGENTS.md":                    strings.Repeat("g", 300),
		".codex/config.toml":                  "model = \"gpt\"\nnotify = [\"x\"]\n\n[mcp_servers.docs]\ncommand = \"/usr/local/bin/docs-mcp\"\nargs = [\"--token\", \"SECRET\"]\n\n[mcp_servers.docs.env]\ncommand = \"SECRET\"\nAPI_KEY = \"SECRET\"\n\n[mcp_servers.\"web search\"]\nurl = \"https://search.example.com/mcp?key=SECRET\"\nbearer_token_env_var = \"SECRET\"\n\n[tui]\ncommand = \"SECRET\"\n",
		".codex/prompts/review.md":            "Review this.",
		".codex/skills/draw/SKILL.md":         "---\nname: draw\ndescription: Draw\n---\n",
		".codex/skills/.system/docs/SKILL.md": "---\nname: docs\ndescription: Docs\n---\n",
		".agents/skills/hallmark/SKILL.md":    "---\nname: hallmark\ndescription: Design\n---\n",
	})
	r := Scan(Options{
		Home: home, ClaudeDirs: []string{claude}, Account: func(string) string { return filepath.Join(home, ".claude.json") },
		Managed: managed, CodexDir: filepath.Join(home, ".codex"),
		Projects: []Project{{Dir: app, Memory: filepath.Join(claude, "projects", "-app", "memory")}, {Dir: lib, Memory: filepath.Join(claude, "projects", "-lib", "memory")}},
	})
	all := asJSON(r)
	if strings.Contains(all, "SECRET") {
		t.Fatalf("a secret got out:\n%s", all)
	}
	if strings.Contains(all, "null") {
		t.Fatalf("empty lists must be [], not null:\n%s", all)
	}
	if len(r.Scopes) != 4 {
		t.Fatalf("want managed, user and two projects, got %d scopes", len(r.Scopes))
	}
	for i, want := range []struct {
		scope, name, dir, names string
		startup                 int // bytes
	}{
		{"managed", "Your organization (every project)", managed, "memory:CLAUDE.md[]", 200},
		{"user", "You (every project)", claude, `memory:CLAUDE.md[notes.md ~/shared/style.md]
rule:rules/go/tests.md[]
rule:rules/style.md[]
skill:manual(user,1 files)
skill:plain(user,1 files)
skill:release(user,2 files)
skill:pdf(plugin:anthropic-skills,1 files)
skill:lint(plugin:tools,1 files)
agent:reviewer(user,sonnet)
agent:fixer(plugin:tools,)
command:deploy(user)
command:fmt(plugin:tools)
mcp:events(sse,sse.example.com,user)
mcp:files(stdio,files-server,user)
mcp:line(stdio,npx,user)
mcp:odd(http,,user)
mcp:remote(http,mcp.example.com:8443,user)
mcp:db(stdio,db,plugin:tools)
mcp:api(http,api.example.com,plugin:tools)
hook:Stop 1/2
plugin:off@market=false
plugin:tools@market=true`,
			len(userMemory) + 400 + 800 + 40 + // CLAUDE.md, its two imports, the rule without paths
				len("plain"+"First line is the description.") + len("release"+"Cut a release: tag and publish."+"when asked to ship") + len("pdf"+"Read PDFs") + len("lint"+"Lint") +
				len("reviewer"+"Reviews code") + len("fixer"+"Fixes") + len("deploy"+"Deploy it") + len("fmt"+"Format the code.")},
		{"project", "app", app, `memory:CLAUDE.md[AGENTS.md docs/api.md]
memory:.claude/CLAUDE.md[]
local:CLAUDE.local.md[]
memory:../CLAUDE.md[]
rule:.claude/rules/api.md[]
agents_md:AGENTS.md[]
auto:MEMORY.md[]
skill:x(project,1 files)
skill:standup(plugin:team,1 files)
mcp:tickets(http,tickets.example.com,project)
mcp:mine(stdio,node,project)
hook:PreToolUse 0/2
plugin:team@market=true`,
			len("See @AGENTS.md and @docs/api.md\n") + 2000 + 1200 + 80 + 60 + 100 + 120 + 200*len("- a note\n") + len("x"+"Does x") + len("standup"+"Standup")},
		{"project", "lib", lib, "agents_md:AGENTS.md[]", 1000}, // no CLAUDE.md: Claude Code reads AGENTS.md
	} {
		s := r.Scopes[i]
		if s.Scope != want.scope || s.Name != want.name || s.Dir != want.dir {
			t.Errorf("scope %d: got %s %q %s", i, s.Scope, s.Name, s.Dir)
		}
		if got := names(s); got != want.names {
			t.Errorf("%s:\n got:\n%s\nwant:\n%s", s.Name, got, want.names)
		}
		if s.StartupTokens != int64(want.startup+2)/4 {
			t.Errorf("%s: startup %d tokens, want %d (%d bytes)", s.Name, s.StartupTokens, (want.startup+2)/4, want.startup)
		}
	}
	m := r.Scopes[1].Memory[0]
	if m.Path != filepath.Join(claude, "CLAUDE.md") || m.Bytes != int64(len(userMemory)) || m.Tokens != (m.Bytes+2)/4 || time.Since(time.UnixMilli(m.Modified)) > time.Minute {
		t.Errorf("memory file: %+v", m)
	}
	if k := r.Scopes[1].Skills[2]; k.Description != "Cut a release: tag and publish." || k.Path != filepath.Join(claude, "skills", "release") || k.Bytes != int64(len(skill)) {
		t.Errorf("skill: %+v", k)
	}
	c := r.Codex
	if got := asJSON(c.MCP); got != `[{"name":"docs","transport":"stdio","target":"docs-mcp","source":"user"},{"name":"web search","transport":"http","target":"search.example.com","source":"user"}]` {
		t.Errorf("codex mcp: %s", got)
	}
	var skills []string
	for _, k := range c.Skills {
		skills = append(skills, k.Name+":"+k.Source)
	}
	if got := strings.Join(skills, " "); c.Dir != filepath.Join(home, ".codex") || len(c.Memory) != 1 || c.Memory[0].Kind != "agents_md" || len(c.Prompts) != 1 || c.Prompts[0].Name != "review" || got != "draw:user docs:system hallmark:user ship:project" {
		t.Errorf("codex: %s %s", got, asJSON(c))
	}
}

func TestScanOfAnEmptyHome(t *testing.T) {
	home := t.TempDir()
	got := asJSON(Scan(Options{Home: home, ClaudeDirs: []string{filepath.Join(home, ".claude")}, Account: func(string) string { return filepath.Join(home, ".claude.json") }, Managed: filepath.Join(home, "none"), CodexDir: filepath.Join(home, ".codex")}))
	want := `{"scopes":[{"scope":"user","name":"You (every project)","dir":` + asJSON(filepath.Join(home, ".claude")) + `,"startup_tokens":0,"memory":[],"skills":[],"agents":[],"commands":[],"mcp":[],"hooks":[],"plugins":[]}],` +
		`"codex":{"dir":"","memory":[],"mcp":[],"prompts":[],"skills":[]}}`
	if got != want {
		t.Fatalf("\n got %s\nwant %s", got, want)
	}
}

func TestProjectsAreTheActiveThenTheRecentOnes(t *testing.T) {
	root := t.TempDir()
	claude, activityDir := filepath.Join(root, ".claude"), filepath.Join(root, "activity")
	now := time.Now()
	session := func(n int, cwd string, age time.Duration) string { // a transcript in its own project folder
		p := filepath.Join(claude, "projects", fmt.Sprintf("p%02d", n), "s.jsonl")
		tree(t, root, map[string]string{
			filepath.ToSlash(filepath.Join(".claude", "projects", fmt.Sprintf("p%02d", n), "s.jsonl")): `{"type":"mode"}` + "\n" + `{"type":"user","cwd":` + asJSON(cwd) + `}` + "\n" + `{"type":"user","cwd":` + asJSON(filepath.Join(cwd, "sub")) + `}` + "\n",
		})
		os.Chtimes(p, now.Add(-age), now.Add(-age))
		return p
	}
	var dirs []string
	for i := 0; i < 10; i++ {
		d := filepath.Join(root, "work", fmt.Sprintf("d%02d", i))
		os.MkdirAll(d, 0o700)
		dirs = append(dirs, d)
		session(i, d, time.Duration(i+1)*time.Hour) // d00 the most recently used
	}
	session(10, filepath.Join(root, "work", "deleted"), time.Minute) // its folder is gone
	// A session the hooks know about, in the least recently used folder: it comes first.
	tree(t, root, map[string]string{"activity/live.json": `{"state":"working","since":5,"transcript":` + asJSON(session(11, dirs[9], 20*time.Hour)) + `}`, "activity/codex.json": `{"state":"done","since":9,"tool":"codex"}`})
	got := Projects(activityDir, []string{claude})
	if len(got) != 8 {
		t.Fatalf("8 at most, got %d", len(got))
	}
	want := append([]string{dirs[9]}, dirs[:7]...)
	for i, p := range got {
		if p.Dir != want[i] {
			t.Errorf("%d: got %s, want %s", i, p.Dir, want[i])
		}
	}
	if got[0].Memory != filepath.Join(claude, "projects", "p11", "memory") {
		t.Errorf("memory folder: %s", got[0].Memory)
	}
}
