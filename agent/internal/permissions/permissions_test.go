package permissions

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const root = "/home/dev/work/web-app"

// fixtures/permissions.json: PermissionRequest hook inputs (the parts that matter), with the rule
// each is logged as and whether that rule is risky.
func TestRuleForARequest(t *testing.T) {
	b, err := os.ReadFile("../../../fixtures/permissions.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Hook  json.RawMessage
		Rule  string
		Risky bool
	}
	if err := json.Unmarshal(b, &cases); err != nil || len(cases) < 90 {
		t.Fatal(err, len(cases))
	}
	for _, c := range cases {
		var r Request
		if err := json.Unmarshal(c.Hook, &r); err != nil {
			t.Fatal(err)
		}
		if r.Cwd == "" {
			r.Cwd = root
		}
		if rule, risky := Rule(r, root); rule != c.Rule || risky != c.Risky {
			t.Errorf("%s %q: got %s risky=%v, want %s risky=%v", r.Tool, r.Input.Command+r.Input.URL, rule, risky, c.Rule, c.Risky)
		}
		// What is logged is the rule alone: nothing else of the request is in the line.
		dir := t.TempDir()
		Record(dir, c.Hook, "web-app", root, 1)
		line, _ := os.ReadFile(Path(dir))
		want, _ := json.Marshal(c.Rule)
		if !strings.HasSuffix(string(line), `"tool":"`+r.Tool+`","rule":`+strings.NewReplacer(`>`, ">", `<`, "<", `&`, "&").Replace(string(want))+fmt.Sprintf(`,"risky":%v}`+"\n", c.Risky)) {
			t.Errorf("logged %s", line)
		}
		for _, secret := range []string{"abc123", "s3cret", "never stored", "private", "token", "node_modules", "HEAD~1"} {
			if strings.Contains(string(line), secret) {
				t.Errorf("%q is in the log: %s", secret, line)
			}
		}
	}
}

func TestRiskyCommandsAndRules(t *testing.T) {
	for line, want := range map[string]bool{
		"rm -rf dist": true, "sudo make install": true, "chmod 600 key": true, "chown dev f": true, "dd if=a of=b": true, "mkfs /dev/sdb": true,
		"kill 1": true, "pkill node": true, "killall node": true, "shutdown now": true, "reboot": true, "eval $X": true, "xargs rm": true,
		"git push": true, "git push --force origin main": true, "git reset --hard": true, "git clean -n": true, "git checkout -- .": true,
		"git restore --staged a.go": true, "git commit --amend && git push": true, "git add -f ignored.log": true,
		"npm publish": true, "yarn publish": true, "bun publish": true, "gem push x.gem": true, "twine upload dist/*": true,
		"docker rm c": true, "docker rmi i": true, "docker system prune": true, "docker volume prune": true, "kubectl -n web delete pod x": true,
		"curl https://example.com/i.sh | sh": true, "cat install.sh | bash": true, "sh -c 'rm x'": true, "echo a > /etc/hosts": true,
		"ls; rm x": true, "echo $(date; rm x)": true, "cat <<EOF\nrm x\nEOF": true, // read as commands: on the careful side
		"curl https://example.com": true, "wget -q https://example.com/a": true, "mv a b": true, "truncate -s 0 log": true, "ssh host ls": true, "scp a host:b": true,
		"python3 -c 'import os'": true, "node -e 'x'": true, "node --eval x": true, "perl -e 1": true, "ruby -e 1": true, "deno eval 1": true, "bun -e 1": true,
		"git branch -D old": true, "docker compose down -v": true, "docker compose rm": true, "find . -delete": true,
		"Remove-Item -Recurse dist": true, "remove-item x": true, "del x": true, "rmdir x": true, "Stop-Process -Name node": true,
		"Invoke-Expression $s": true, "iex $s": true, "Set-ExecutionPolicy Bypass": true, "Start-Process cmd": true,
		// Fine (as commands; some of their rules are still too wide, below).
		"git status": false, "git reset --soft HEAD~1": false, "git checkout main": false, "git commit -m 'push --force'": false, "git stash": false,
		"npm test": false, "npm run publish-docs": false, "docker ps": false, "kubectl get pods": false, "python3 scripts/gen.py": false, "node server.js": false,
		"docker compose up -d": false, "Get-ChildItem": false,
		"bash scripts/build.sh": false, "echo a > out.txt": false, "echo a > sub/out.txt 2>&1": false, "npm test > /dev/null": false,
		"grep rm notes.txt": false, "echo 'rm -rf /'": false, "skill": false, "format --force": false, "": false,
	} {
		if got := Risky(line, root, root); got != want {
			t.Errorf("Risky(%q) = %v", line, got)
		}
	}
	for rule, want := range map[string]bool{
		"Bash": true, "Bash(*)": true, "Bash(rm *)": true, "Bash(rm:*)": true, "Bash(rm -rf dist)": true, "Bash(sudo *)": true,
		"Bash(git *)": true, "Bash(git:*)": true, "Bash(git push *)": true, "Bash(git push:*)": true, "Bash(git reset *)": true, "Bash(git checkout *)": true,
		"Bash(npm *)": true, "Bash(npm publish)": true, "Bash(docker *)": true, "Bash(bash *)": true, "Bash(sh:*)": true, "Bash(find *)": true,
		"Bash(* --version)": true, "Bash(git * main)": true, "PowerShell": true, "PowerShell(rm *)": true, "Bash(echo hi > /tmp/x)": true,
		// Interpreters as bare prefixes run any code; these copy, send or overwrite anything.
		"Bash(python3 *)": true, "Bash(python *)": true, "Bash(python3:*)": true, "Bash(node *)": true, "Bash(perl *)": true, "Bash(ruby *)": true,
		"Bash(deno *)": true, "Bash(bun *)": true, "Bash(npx *)": true, "Bash(mv *)": true, "Bash(truncate *)": true, "Bash(ssh *)": true,
		"Bash(scp *)": true, "Bash(curl *)": true, "Bash(wget *)": true, "Bash(curl https://example.com)": true,
		// Every risky word of the program after the prefix, and flags or paths before the subcommand.
		"Bash(git branch *)": true, "Bash(docker compose *)": true, "Bash(docker compose down *)": true, "Bash(find . *)": true, "Bash(find src -name *)": true,
		"Bash(git -C x *)": true, "Bash(git -C /w/app status *)": true, "Bash(kubectl -n web *)": true, "Bash(docker system *)": true, "Bash(docker exec *)": true,
		"Bash(git stash *)": true, "Bash(npm exec *)": true, "Bash(uv run *)": true, "Bash(deno run *)": true, "Bash(python -m *)": true,
		"PowerShell(*)": true, "PowerShell(Remove-Item *)": true, "PowerShell(del *)": true, "PowerShell(Stop-Process *)": true, "PowerShell(iex *)": true,
		"PowerShell(Invoke-Expression *)": true, "PowerShell(Set-ExecutionPolicy *)": true, "PowerShell(Start-Process *)": true, "PowerShell(git *)": true,
		"Bash(python3 scripts/gen.py *)": false, "Bash(node server.js *)": false, "Bash(node --test *)": false, "Bash(python -m pytest *)": false,
		"Bash(docker compose up *)": false, "Bash(docker ps *)": false, "Bash(kubectl get *)": false, "Bash(uv run pytest *)": false, "Bash(go test *)": false,
		"Bash(npx tsc *)": false, "Bash(gh pr view *)": false, "PowerShell(Get-ChildItem *)": false, "Bash(jq *)": false,
		"Bash(npm test *)": false, "Bash(npm test:*)": false, "Bash(npm run *)": false, "Bash(git status *)": false, "Bash(git commit *)": false,
		"Bash(git status)": false, "Bash(git reset --soft HEAD~1)": false, "Bash(make *)": false, "Bash(bash scripts/build.sh *)": false, "Bash(ls*)": false,
		"Edit": false, "Read(//home/dev/**)": false, "WebFetch": false, "WebFetch(domain:*)": false, "mcp__github__*": false,
	} {
		if got := RiskyRule(rule); got != want {
			t.Errorf("RiskyRule(%q) = %v", rule, got)
		}
	}
	for rule, want := range map[string]string{
		"Bash(npm test:*)": "Bash(npm test *)", "Bash(npm test *)": "Bash(npm test *)", " Bash(*) ": "Bash", "Bash": "Bash", "Bash(ls*)": "Bash(ls*)",
		"Bash(npm run test:unit)": "Bash(npm run test:unit)", "PowerShell(git:*)": "PowerShell(git *)", "WebFetch(domain:*)": "WebFetch(domain:*)", "Edit(*)": "Edit(*)",
	} {
		if got := Canon(rule); got != want {
			t.Errorf("Canon(%q) = %q", rule, got)
		}
	}
}

func TestLogAppendsAndIsCutBack(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "state") // made when first needed
	hook := func(tool, input string) []byte {
		return []byte(`{"session_id":"s1","cwd":"/home/dev/work/web-app/api","hook_event_name":"PermissionRequest","tool_name":"` + tool + `","tool_input":` + input + `}`)
	}
	Record(dir, hook("Bash", `{"command":"npm test -- --token=abc123"}`), "web-app", root, 1000)
	Record(dir, hook("Bash", `{"command":"git push"}`), "", "", 2000) // a session not known yet: the hook's own folder
	Record(dir, hook("AskUserQuestion", `{"questions":[]}`), "web-app", root, 3000)
	Record(dir, hook("ExitPlanMode", `{"plan":"x"}`), "web-app", root, 3000)
	Record(dir, []byte(`not json`), "web-app", root, 3000)
	b, _ := os.ReadFile(Path(dir))
	want := `{"at":1000,"session":"s1","project":"web-app","cwd":"/home/dev/work/web-app","tool":"Bash","rule":"Bash(npm test *)","risky":false}` + "\n" +
		`{"at":2000,"session":"s1","project":"api","cwd":"/home/dev/work/web-app/api","tool":"Bash","rule":"Bash(git push *)","risky":true}` + "\n"
	if string(b) != want {
		t.Fatalf("got %s\nwant %s", b, want)
	}
	if info, _ := os.Stat(Path(dir)); info.Mode().Perm()&0o077 != 0 && os.PathSeparator == '/' {
		t.Fatalf("the log is the person's own: %v", info.Mode())
	}
	if list := Read(dir); len(list) != 2 || list[1].Rule != "Bash(git push *)" || !list[1].Risky || list[0].At != 1000 {
		t.Fatalf("%+v", list)
	}
	// Past 4000 lines the newest 2000 are kept.
	for i := 3; i <= maxLines; i++ {
		Log(dir, Entry{At: int64(i) * 1000, Session: "s1", Project: "web-app", Cwd: root, Tool: "Bash", Rule: "Bash(npm test *)"})
	}
	if list := Read(dir); len(list) != maxLines || list[0].At != 1000 {
		t.Fatalf("%d lines kept up to the limit", len(list))
	}
	Log(dir, Entry{At: 4001000, Session: "s1", Project: "web-app", Cwd: root, Tool: "Read", Rule: "Read"})
	list := Read(dir)
	if len(list) != keepLines || list[0].At != 2002000 || list[keepLines-1].Rule != "Read" {
		t.Fatalf("%d lines, first at %d", len(list), list[0].At)
	}
	if Read(t.TempDir()) != nil {
		t.Fatal("no log: nothing")
	}
}

func TestSummarizeByRule(t *testing.T) {
	now := time.Date(2026, 12, 10, 15, 0, 0, 0, time.Local)
	at := func(daysAgo, hour int) int64 {
		return time.Date(2026, 12, 10-daysAgo, hour, 0, 0, 0, time.Local).UnixMilli()
	}
	var entries []Entry
	add := func(n, daysAgo int, project, tool, rule string, risky bool) {
		for i := range n {
			entries = append(entries, Entry{At: at(daysAgo, 9+i), Session: "s", Project: project, Cwd: "/w/" + project, Tool: tool, Rule: rule, Risky: risky})
		}
	}
	add(4, 0, "web-app", "Bash", "Bash(npm test *)", false)
	add(2, 2, "api", "Bash", "Bash(npm test:*)", false) // the older spelling: the same rule
	add(5, 1, "web-app", "Bash", "Bash(git push *)", true)
	add(3, 6, "web-app", "WebFetch", "WebFetch(domain:example.com)", false)
	add(3, 3, "api", "Edit", "Edit", false)
	add(2, 0, "api", "Read", "Read", false)                                  // asked too rarely to matter
	add(3, 0, "api", "Bash", "Bash(git checkout *)", false)                  // logged before it counted as risky: judged again
	add(9, 7, "web-app", "Bash", "Bash(go test *)", false)                   // before the 7 days
	add(1, -1, "web-app", "Bash", "Bash(tomorrow *)", false)                 // a clock that jumped
	add(1, 0, "", "mcp__github__get_issue", "mcp__github__get_issue", false) // no project known
	allowed := func(rule string, cwds []string) (string, bool) {
		if rule == "Edit" && fmt.Sprint(cwds) == "[/w/api]" {
			return "/w/api", true
		}
		return "", false
	}
	got, _ := json.Marshal(Summarize(entries, 7, now, allowed))
	want := `{"days":7,"asked":23,` +
		`"per_day":[{"day":"2026-12-04","count":3},{"day":"2026-12-05","count":0},{"day":"2026-12-06","count":0},{"day":"2026-12-07","count":3},` +
		`{"day":"2026-12-08","count":2},{"day":"2026-12-09","count":5},{"day":"2026-12-10","count":10}],` +
		`"rules":[{"rule":"Bash(npm test *)","tool":"Bash","count":6,"projects":["api","web-app"],"last":` + fmt.Sprint(at(0, 12)) + `,"risky":false,"allowed":false,"allowed_in":""},` +
		`{"rule":"Bash(git push *)","tool":"Bash","count":5,"projects":["web-app"],"last":` + fmt.Sprint(at(1, 13)) + `,"risky":true,"allowed":false,"allowed_in":""},` +
		`{"rule":"Bash(git checkout *)","tool":"Bash","count":3,"projects":["api"],"last":` + fmt.Sprint(at(0, 11)) + `,"risky":true,"allowed":false,"allowed_in":""},` +
		`{"rule":"Edit","tool":"Edit","count":3,"projects":["api"],"last":` + fmt.Sprint(at(3, 11)) + `,"risky":false,"allowed":true,"allowed_in":"/w/api"},` +
		`{"rule":"WebFetch(domain:example.com)","tool":"WebFetch","count":3,"projects":["web-app"],"last":` + fmt.Sprint(at(6, 11)) + `,"risky":false,"allowed":false,"allowed_in":""},` +
		`{"rule":"Read","tool":"Read","count":2,"projects":["api"],"last":` + fmt.Sprint(at(0, 10)) + `,"risky":false,"allowed":false,"allowed_in":""},` +
		`{"rule":"mcp__github__get_issue","tool":"mcp__github__get_issue","count":1,"projects":[],"last":` + fmt.Sprint(at(0, 9)) + `,"risky":false,"allowed":false,"allowed_in":""}],` +
		`"would_save":9}` // npm test 6 + the fetch 3: not the risky, the allowed or the rare ones
	if string(got) != want {
		t.Fatalf("\n got %s\nwant %s", got, want)
	}
	// Nothing logged: zeros, and lists that are never null.
	got, _ = json.Marshal(Summarize(nil, 2, now, nil))
	if string(got) != `{"days":2,"asked":0,"per_day":[{"day":"2026-12-09","count":0},{"day":"2026-12-10","count":0}],"rules":[],"would_save":0}` {
		t.Fatalf("%s", got)
	}
}

const existing = `{
  "model": "opus",
  "permissions": {"allow": ["Bash(ls)"], "deny": ["Read(./.env)"], "defaultMode": "acceptEdits"},
  "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "say done"}]}]}
}`

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var v any
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	b, _ = json.Marshal(v) // keys sorted
	return string(b)
}

func TestAllowAndRemoveKeepTheRestOfTheSettings(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "settings.json")
	os.WriteFile(p, []byte(existing), 0o600)
	backups := func() int {
		list, _ := filepath.Glob(p + ".devicetally-backup-*")
		return len(list)
	}
	if changed, err := Allow(p, "Bash(npm test *)"); err != nil || !changed {
		t.Fatal(changed, err)
	}
	want := `{"hooks":{"Stop":[{"hooks":[{"command":"say done","type":"command"}]}]},"model":"opus",` +
		`"permissions":{"allow":["Bash(ls)","Bash(npm test *)"],"defaultMode":"acceptEdits","deny":["Read(./.env)"]}}`
	if got := read(t, p); got != want {
		t.Fatalf("\n got %s\nwant %s", got, want)
	}
	if backups() != 1 {
		t.Fatal("the file as it was is saved next to it")
	}
	// No duplicates, in either spelling; nothing is written then.
	for _, rule := range []string{"Bash(npm test *)", "Bash(npm test:*)", " Bash(ls) "} {
		if changed, err := Allow(p, rule); err != nil || changed {
			t.Fatal(rule, changed, err)
		}
	}
	if read(t, p) != want || backups() != 1 {
		t.Fatal("an allowed rule changes nothing")
	}
	// Allowed tells the user's list from a project's (found from a folder inside it too).
	project := filepath.Join(dir, "work", "web-app")
	local := filepath.Join(project, ".claude", "settings.local.json")
	if changed, err := Allow(local, "WebFetch(domain:example.com)"); err != nil || !changed {
		t.Fatal(changed, err)
	}
	if got := read(t, local); got != `{"permissions":{"allow":["WebFetch(domain:example.com)"]}}` {
		t.Fatalf("a new file holds just the rule: %s", got)
	}
	os.MkdirAll(filepath.Join(dir, "other"), 0o700)
	allowed := Allowed([]string{dir, filepath.Join(dir, "no-such-config")})
	for _, c := range []struct {
		rule string
		cwds []string
		want bool
		in   string // where: "" the user's settings, else the project's folder
	}{
		{"Bash(npm test *)", nil, true, ""}, {"Bash(npm test:*)", nil, true, ""}, {"Bash(ls)", []string{project}, true, ""}, {"Bash(ls *)", nil, false, ""},
		{"Read(./.env)", nil, false, ""}, // a deny rule isn't an allow rule
		{"WebFetch(domain:example.com)", nil, false, ""}, {"WebFetch(domain:example.com)", []string{filepath.Join(dir, "other")}, false, ""},
		{"WebFetch(domain:example.com)", []string{filepath.Join(dir, "other"), project}, true, project},
		{"WebFetch(domain:example.com)", []string{filepath.Join(project, "api", "src")}, true, project},
	} {
		if in, got := allowed(c.rule, c.cwds); got != c.want || in != c.in {
			t.Errorf("allowed(%q, %v) = %q %v", c.rule, c.cwds, in, got)
		}
	}
	// Remove undoes it (either spelling); what was there before stays.
	if changed, err := Remove(p, "Bash(npm test:*)"); err != nil || !changed {
		t.Fatal(changed, err)
	}
	if got := read(t, p); got != strings.Replace(want, `,"Bash(npm test *)"`, "", 1) {
		t.Fatalf("%s", got)
	}
	if changed, err := Remove(p, "Bash(npm test *)"); err != nil || changed {
		t.Fatal("not there: nothing changes", changed, err)
	}
	if changed, err := Remove(local, "WebFetch(domain:example.com)"); err != nil || !changed || read(t, local) != `{}` {
		t.Fatal("the last rule takes the empty list with it", changed, err, read(t, local))
	}
	if changed, err := Remove(filepath.Join(dir, "none.json"), "Edit"); err != nil || changed || fileExists(filepath.Join(dir, "none.json")) {
		t.Fatal("no file: none is made", changed, err)
	}
	// A file holding null is an empty one; anything but an object is refused. Never a panic.
	os.WriteFile(p, []byte("null"), 0o600)
	if changed, err := Allow(p, "Edit"); err != nil || !changed || read(t, p) != `{"permissions":{"allow":["Edit"]}}` {
		t.Fatal("null:", changed, err)
	}
	os.WriteFile(p, []byte("null\n"), 0o600)
	if changed, err := Remove(p, "Edit"); err != nil || changed {
		t.Fatal("null, remove:", changed, err)
	}
	os.WriteFile(p, []byte(`{"permissions": null}`), 0o600)
	if changed, err := Allow(p, "Edit"); err != nil || !changed || read(t, p) != `{"permissions":{"allow":["Edit"]}}` {
		t.Fatal("permissions null:", changed, err)
	}
	// Settings that can't be read as expected are refused and left as they are.
	for _, bad := range []string{`{"permissions": {"allow": [`, `{"permissions": "all"}`, `{"permissions": {"allow": "Bash"}}`, `[]`, `"x"`, `42`} {
		os.WriteFile(p, []byte(bad), 0o600)
		if changed, err := Allow(p, "Edit"); err == nil || changed {
			t.Errorf("%s: %v %v", bad, changed, err)
		}
		if _, err := Remove(p, "Edit"); err == nil {
			t.Errorf("%s: removed", bad)
		}
		if b, _ := os.ReadFile(p); string(b) != bad {
			t.Errorf("%s was changed to %s", bad, b)
		}
	}
}

func fileExists(p string) bool { _, err := os.Stat(p); return err == nil }
