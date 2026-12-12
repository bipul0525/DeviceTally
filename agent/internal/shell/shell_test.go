package shell

import (
	"fmt"
	"strings"
	"testing"
)

// show writes commands back as "words > writes", a "|" before a piped one, " ; " between.
func show(list []Command) string {
	var out []string
	for _, c := range list {
		s := strings.Join(c.Words, " ")
		if c.Piped {
			s = "| " + s
		}
		if len(c.Writes) > 0 {
			s += fmt.Sprintf(" > %s", strings.Join(c.Writes, ","))
		}
		out = append(out, s)
	}
	return strings.Join(out, " ; ")
}

func TestSplit(t *testing.T) {
	for line, want := range map[string]string{
		"npm test":                             "npm test",
		"cd agent && go test ./... | tail -5":  "cd agent ; go test ./... ; | tail -5",
		"a || b; c & d\ne":                     "a ; b ; c ; d ; e",
		`git commit -m "fix; rm old && more"`:  "git commit -m fix; rm old && more",
		`echo 'it''s | fine' "a \"b\" c"`:      `echo its | fine a "b" c`,
		"make test 2>&1 |& tee build.log":      "make test > &1 ; | tee build.log",
		"echo hi > out.txt 2>> /tmp/err.log":   "echo hi > out.txt,/tmp/err.log",
		"echo hi>out.txt":                      "echo hi > out.txt",
		"sort < in.txt >| out.txt":             "sort > out.txt",
		"run &> all.log":                       "run > all.log",
		"echo 2 > two":                         "echo 2 > two",
		"grep '>' file":                        "grep > file",
		"go test \\\n  ./...":                  "go test ./...",
		"echo a\\ b":                           "echo a b",
		`echo "unfinished && rm`:               "echo unfinished && rm",
		"cat <<EOF\nrm x\nEOF":                 "cat ; rm x ; EOF",
		"":                                     "",
		"  ;; && ":                             "",
		"exec 3<&0":                            "exec",
		`curl -fsSL https://x.test/i.sh | sh`:  "curl -fsSL https://x.test/i.sh ; | sh",
		`printf '%s\n' "$A" >&2`:               `printf %s\n $A > &2`,
		"FOO=1 timeout 30 npm test -- --watch": "FOO=1 timeout 30 npm test -- --watch",
	} {
		if got := show(Split(line)); got != want {
			t.Errorf("%q:\n got %s\nwant %s", line, got, want)
		}
	}
	// A quoted > is a word, not a redirect.
	if c := Split("grep '>' file")[0]; len(c.Writes) != 0 || len(c.Words) != 3 {
		t.Errorf("quoted >: %+v", c)
	}
}

func TestStrip(t *testing.T) {
	for line, want := range map[string]string{
		"npm test":                       "npm test",
		"CI=1 NODE_ENV=test npm test":    "npm test",
		"timeout 30 npm test":            "npm test",
		"timeout -k 5 2m go test ./...":  "go test ./...",
		"nice -n 10 make":                "make",
		"time nohup stdbuf -oL cargo t":  "cargo t",
		"command -v git":                 "command -v git",
		"A=1":                            "",
		"time":                           "time",
		`MSG="a b" ./run.sh`:             "./run.sh",
		"/usr/bin/env FOO=1 node x.js":   "/usr/bin/env FOO=1 node x.js",
		"timeout 30 7z x a.7z":           "7z x a.7z",
		"noglob builtin echo hi":         "echo hi",
		"command timeout 5 command true": "true",
	} {
		if got := strings.Join(Strip(Split(line)[0].Words), " "); got != want {
			t.Errorf("%q: got %q, want %q", line, got, want)
		}
	}
	if Base("/usr/bin/git") != "git" || Base("./gradlew") != "gradlew" || Base(`C:\tools\git.exe`) != "git.exe" || Base("go") != "go" {
		t.Error("Base")
	}
}
