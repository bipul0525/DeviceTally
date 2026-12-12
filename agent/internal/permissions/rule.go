// Package permissions keeps what Claude Code asked permission for, as the rule that would have
// answered each prompt, and adds or removes such rules in Claude's settings. All of it stays on
// this computer, and the log never holds a command, a file or an address: only the rule.
//
// Rules are written as code.claude.com/docs/en/permissions describes them: Tool or Tool(specifier);
// "Bash(npm test *)" for commands starting with npm test (the spelling the permission dialog
// saves; "Bash(npm test:*)" means the same and is read as such), "WebFetch(domain:example.com)",
// an MCP tool by its full name.
package permissions

import (
	"maps"
	"net/url"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"devicetally/agent/internal/shell"
)

// Request is the part of a PermissionRequest hook's input used here
// (code.claude.com/docs/en/hooks#permissionrequest).
type Request struct {
	Session string `json:"session_id"`
	Cwd     string `json:"cwd"`
	Tool    string `json:"tool_name"`
	Input   struct {
		Command string `json:"command"`
		URL     string `json:"url"`
	} `json:"tool_input"`
	// What Claude Code would offer to save. An allow rule among them looks like
	// {"type":"addRules","behavior":"allow","rules":[{"toolName":"Bash","ruleContent":"npm test *"}]}.
	Suggestions []struct {
		Type     string `json:"type"`
		Behavior string `json:"behavior"`
		Rules    []struct {
			Tool    string `json:"toolName"`
			Content string `json:"ruleContent"`
		} `json:"rules"`
	} `json:"permission_suggestions"`
}

func commandTool(tool string) bool { return tool == "Bash" || tool == "PowerShell" }

// Rule is the allow rule that would have answered a request without a prompt, and whether it is
// one to never allow for good. root is the folder the session started in (its project).
func Rule(r Request, root string) (rule string, risky bool) {
	risky = commandTool(r.Tool) && Risky(r.Input.Command, root, r.Cwd)
	if rule = suggested(r); rule == "" {
		rule = r.Tool // file tools, WebSearch, MCP tools (their full name), anything else
		switch {
		case commandTool(r.Tool):
			if p := prefix(r.Input.Command, root, r.Cwd); p != "" {
				rule += "(" + p + " *)"
			}
		case r.Tool == "WebFetch":
			if u, err := url.Parse(r.Input.URL); err == nil && u.Hostname() != "" {
				rule += "(domain:" + strings.ToLower(u.Hostname()) + ")"
			}
		}
	}
	return rule, risky || RiskyRule(rule)
}

// suggested is the first allow rule Claude Code itself suggests for the tool, when it may be kept.
func suggested(r Request) string {
	for _, s := range r.Suggestions {
		if s.Type != "addRules" || s.Behavior != "allow" {
			continue
		}
		for _, x := range s.Rules {
			switch {
			case x.Tool != r.Tool || !storable(x.Tool, x.Content):
			case x.Content == "":
				return x.Tool
			default:
				return Canon(x.Tool + "(" + x.Content + ")")
			}
		}
	}
	return ""
}

// plain is a word that is safe to keep and to put in a rule: a program, a subcommand, a path.
// Nothing with a quote, a variable, a value (=) or a wildcard in it.
var plain = regexp.MustCompile(`^[\w.@/+:~-]+$`)

// storable reports whether a suggested rule may be kept. A command rule only as a short prefix
// (Claude Code also suggests the exact command, which can carry a secret), a fetch rule only by domain.
func storable(tool, content string) bool {
	switch {
	case content == "":
		return true
	case len(content) > 200 || strings.ContainsAny(content, "\r\n"):
		return false
	case commandTool(tool):
		p, wild := cutWild(content)
		words := strings.Fields(p)
		return wild && len(words) > 0 && len(words) <= 4 && !strings.Contains(p, "://") && !slices.ContainsFunc(words, func(w string) bool { return !plain.MatchString(w) })
	case tool == "WebFetch":
		return strings.HasPrefix(content, "domain:") && !strings.ContainsAny(content, "/?")
	}
	return true
}

func set(words string) map[string]bool {
	m := map[string]bool{}
	for _, w := range strings.Fields(words) {
		m[w] = true
	}
	return m
}

var (
	// twoWords: programs whose first argument says what they do, so the rule names both (git status).
	// Interpreters are among them: their rule names the script (python3 tools/gen.py).
	twoWords = set("git npm pnpm yarn bun npx cargo go docker kubectl make gh pip pip3 uv brew sh bash zsh python python3 node perl ruby deno")
	// threeWords: pairs that say what they do only with the word after them (npm run build).
	threeWords = map[string]bool{"npm run": true, "pnpm run": true, "yarn run": true, "bun run": true, "docker compose": true, "uv run": true, "uv pip": true, "python -m": true, "python3 -m": true}
	// readOnly: commands Claude Code runs without asking inside the project (docs: Read-only
	// commands), so in a compound command the prompt was about another part.
	readOnly = set("cd ls cat echo pwd head tail grep find wc which diff stat du")
	// keywords start a loop or a condition, not a program: no prefix rule fits.
	keywords = set("for while until if case function select")
)

// prefix is the start of a command line that a rule should name: of its first command that isn't
// read-only (Claude Code saves rules per command of a compound one, for those that need
// approval), or of the risky one when there is one, so the log says what made it ask. The
// program, and its subcommand for programs that have them. "" when no prefix rule fits.
func prefix(line, root, cwd string) string {
	var pick []string
	rank := 0 // of pick: 1 read-only, 2 needs approval, 3 never to be allowed for good
	for _, c := range shell.Split(line) {
		w := shell.Strip(c.Words)
		if len(w) == 0 {
			continue
		}
		r := 2
		if risky(c, root, cwd) {
			r = 3
		} else if readOnly[w[0]] {
			r = 1
		}
		if r > rank {
			pick, rank = w, r
		}
	}
	if len(pick) == 0 || !plain.MatchString(pick[0]) || keywords[pick[0]] {
		return ""
	}
	sub := func(i int) bool {
		return len(pick) > i && plain.MatchString(pick[i]) && !strings.HasPrefix(pick[i], "-")
	}
	pair := strings.Join(pick[:min(len(pick), 2)], " ")
	n := 1
	if (twoWords[pick[0]] && sub(1)) || threeWords[pair] || pair == "node --test" {
		n = 2
	}
	if n == 2 && (threeWords[pair] || pick[0] == "gh") && sub(2) {
		n = 3
	}
	return strings.Join(pick[:n], " ")
}

var (
	// never: programs whose commands should ask every time, whatever follows: they delete, move,
	// overwrite, stop, send or fetch anything (PowerShell's too, with their aliases; any case).
	never = set("rm rmdir mv truncate sudo su doas chmod chown dd mkfs kill pkill killall shutdown reboot halt poweroff eval exec xargs env " +
		"curl wget ssh scp sftp rsync nc " +
		"remove-item ri del erase rd stop-process spps invoke-expression iex set-executionpolicy start-process saps start")
	// neverWith: programs that should ask every time with one of these words among their arguments.
	neverWith = map[string][]string{
		"git": {"push", "clean", "restore", "-f", "-D"}, // and --force…, reset --hard, checkout --
		"npm": {"publish"}, "pnpm": {"publish"}, "yarn": {"publish"}, "bun": {"publish", "-e", "--eval"}, "cargo": {"publish"}, "gem": {"push"}, "twine": {"upload"},
		"docker": {"rm", "rmi", "prune", "down"}, "kubectl": {"delete"}, "find": {"-delete", "-exec", "-execdir"},
		"sh": {"-c"}, "bash": {"-c"}, "zsh": {"-c"},
		"python": {"-c"}, "python3": {"-c"}, "node": {"-e", "--eval", "-p", "--print"}, "perl": {"-e", "-E"}, "ruby": {"-e"}, "deno": {"eval"},
	}
	shells = set("sh bash zsh")
	// anyCode: a rule naming only one of these (Bash(python3 *)) lets through any code.
	anyCode = set("sh bash zsh python python3 node perl ruby deno bun npx bunx php lua pwsh powershell osascript find")
	// riskyNext: after these pairs, the next word (or any, when nil) can throw work away, change
	// a cluster or run anything.
	riskyNext = map[string][]string{
		"git branch": nil, "git checkout": nil, "git reset": nil, "git stash": nil, "git rebase": nil, "git tag": nil,
		"docker compose": {"down", "rm", "kill", "run", "exec"}, "docker system": nil, "docker volume": nil, "docker container": nil, "docker image": nil,
		"docker network": nil, "docker exec": nil, "docker run": nil, "docker kill": nil,
		"kubectl exec": nil, "kubectl apply": nil, "kubectl edit": nil, "kubectl patch": nil, "kubectl scale": nil, "kubectl drain": nil,
		"npm exec": nil, "pnpm exec": nil, "pnpm dlx": nil, "yarn dlx": nil, "yarn exec": nil, "bun x": nil, "uv run": {}, "poetry run": {},
		"bundle exec": {}, "deno run": nil, "go run": nil,
	}
)

// Risky reports whether a command line has a part that should never be allowed for good: it
// deletes, changes owners or modes, stops things, publishes, pushes, throws work away, runs
// what it downloads, or writes outside the project (root; cwd is where the command runs).
func Risky(line, root, cwd string) bool {
	return slices.ContainsFunc(shell.Split(line), func(c shell.Command) bool { return risky(c, root, cwd) })
}

func risky(c shell.Command, root, cwd string) bool {
	for _, target := range c.Writes {
		if outside(target, root, cwd) {
			return true
		}
	}
	w := shell.Strip(c.Words)
	if len(w) == 0 {
		return false
	}
	name, args := strings.ToLower(shell.Base(w[0])), w[1:]
	has := func(arg string) bool { return slices.Contains(args, arg) }
	switch {
	case never[name], strings.HasPrefix(name, "mkfs."):
		return true
	case c.Piped && shells[name]: // curl … | sh
		return true
	case name == "git" && ((has("reset") && has("--hard")) || (has("checkout") && has("--"))):
		return true
	}
	return slices.ContainsFunc(args, func(a string) bool {
		return slices.Contains(neverWith[name], a) || (name == "git" && strings.HasPrefix(a, "--force"))
	})
}

// outside reports whether a redirect writes a file outside the project.
func outside(target, root, cwd string) bool {
	switch {
	case strings.HasPrefix(target, "&"), strings.HasPrefix(target, "/dev/"): // another stream, nowhere
		return false
	case strings.HasPrefix(target, "~"), strings.HasPrefix(target, "$"), root == "":
		return true
	}
	if !filepath.IsAbs(target) && !strings.HasPrefix(target, "/") {
		target = filepath.Join(cwd, target)
	}
	rel, err := filepath.Rel(root, target)
	return err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// cutWild takes the wildcard off the end of a rule's specifier: "npm test *", "npm test:*", "ls*".
func cutWild(spec string) (string, bool) {
	for _, end := range []string{":*", " *", "*"} {
		if p, ok := strings.CutSuffix(spec, end); ok {
			return strings.TrimSpace(p), true
		}
	}
	return spec, false
}

// parts cuts a rule into its tool and specifier: Bash(npm test *) is Bash and "npm test *".
func parts(rule string) (tool, spec string) {
	tool, spec, _ = strings.Cut(strings.TrimSpace(rule), "(")
	return tool, strings.TrimSuffix(spec, ")")
}

// Canon is a rule in the spelling the permission dialog saves, so the two ways to write a command
// prefix compare equal: Bash(npm test:*) becomes Bash(npm test *), and Bash(*) plain Bash.
func Canon(rule string) string {
	rule = strings.TrimSpace(rule)
	if tool, _ := parts(rule); !commandTool(tool) {
		return rule
	}
	if p, ok := strings.CutSuffix(rule, ":*)"); ok {
		return p + " *)"
	}
	return strings.TrimSuffix(rule, "(*)")
}

// RiskyRule reports whether allowing a rule for good would let through a command that should
// always ask: every command, a wildcard before the end, a risky prefix (git push), or one that
// risky commands start with. That is a program whose risky words could still follow (git, git
// branch, docker compose), an interpreter alone (python3: any code), or flags or a path before
// the subcommand (git -C x, find .). When in doubt, risky.
func RiskyRule(rule string) bool {
	tool, spec := parts(rule)
	if !commandTool(tool) {
		return false
	}
	p, wild := cutWild(spec)
	if p == "" || strings.Contains(p, "*") || Risky(p, "", "") {
		return true
	}
	if !wild {
		return false
	}
	w := strings.Fields(p)
	name := strings.ToLower(shell.Base(w[0]))
	_, hasSubs := neverWith[name]
	if !hasSubs && !anyCode[name] && !slices.ContainsFunc(slices.Collect(maps.Keys(riskyNext)), func(pair string) bool { return strings.HasPrefix(pair, name+" ") }) {
		return false // a program no risky word follows
	}
	switch {
	case len(w) == 1 || name == "find": // every risky word of the program can follow
		return true
	case strings.HasPrefix(w[1], "-"): // flags before the subcommand: python -m pytest and node --test only
		return !((w[1] == "-m" && strings.HasPrefix(name, "python") && len(w) > 2) || (name == "node" && w[1] == "--test"))
	}
	next, ok := riskyNext[name+" "+w[1]]
	switch {
	case !ok:
		return false
	case len(w) == 2 || next == nil:
		return true
	}
	return strings.HasPrefix(w[2], "-") || slices.Contains(next, w[2])
}
