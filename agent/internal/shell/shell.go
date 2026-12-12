// Package shell reads a shell command line just well enough to say which programs it runs and
// where it writes: for the permission rule a command needs, and to spot a test run. It follows
// quotes and the operators between commands; substitutions and here-documents are read as plain
// words, which errs on the side of seeing more commands, never fewer.
package shell

import (
	"regexp"
	"strings"
)

// Command is one simple command of a command line.
type Command struct {
	Words  []string // quotes removed
	Piped  bool     // it reads the output of the command before it (a | b)
	Writes []string // where it redirects output: "out.txt" for > out.txt, "&1" for 2>&1
}

// Split cuts a command line at &&, ||, ;, |, & and line ends.
func Split(line string) []Command {
	var out []Command
	var cur Command
	var word strings.Builder
	started := false  // a word has begun (also an empty quoted one)
	target := byte(0) // the next word is where a redirect goes: '>' kept, '<' dropped
	var quote rune
	endWord := func() {
		if started {
			switch target {
			case '>':
				cur.Writes = append(cur.Writes, word.String())
			case 0:
				cur.Words = append(cur.Words, word.String())
			}
			target, started = 0, false
			word.Reset()
		}
	}
	endCommand := func(piped bool) {
		endWord()
		if len(cur.Words)+len(cur.Writes) > 0 {
			out = append(out, cur)
		}
		cur, target = Command{Piped: piped}, 0
	}
	r := []rune(line)
	next := func(i int) rune {
		if i+1 < len(r) {
			return r[i+1]
		}
		return 0
	}
	for i := 0; i < len(r); i++ {
		c := r[i]
		switch {
		case quote == '\'':
			if c == '\'' {
				quote = 0
			} else {
				word.WriteRune(c)
			}
		case quote == '"':
			if c == '"' {
				quote = 0
			} else {
				if c == '\\' && i+1 < len(r) {
					i++
				}
				word.WriteRune(r[i])
			}
		case c == '\'' || c == '"':
			quote, started = c, true
		case c == '\\' && i+1 < len(r):
			if i++; r[i] != '\n' { // a line carried on: nothing
				word.WriteRune(r[i])
				started = true
			}
		case c == ' ' || c == '\t' || c == '\r':
			endWord()
		case c == '\n' || c == ';':
			endCommand(false)
		case c == '|':
			piped := next(i) != '|'
			if n := next(i); n == '|' || n == '&' {
				i++
			}
			endCommand(piped)
		case c == '&' && next(i) == '&':
			i++
			endCommand(false)
		case c == '&' && next(i) != '>':
			endCommand(false) // runs in the background
		case c == '>' || c == '<' || c == '&':
			if digits(word.String()) { // 2> file: the number names the stream
				word.Reset()
				started = false
			}
			endWord()
			if c == '&' { // &> file
				i++
			}
			for n := next(i); n == '>' || n == '<' || n == '|'; n = next(i) { // >> >| << <<<
				i++
			}
			target = '>'
			if c == '<' {
				target = '<'
			}
			if next(i) == '&' { // >&2, <&3: another stream, not a file
				i++
				word.WriteRune('&')
				started = true
			}
		default:
			word.WriteRune(c)
			started = true
		}
	}
	endCommand(false)
	return out
}

func digits(s string) bool {
	return s != "" && strings.Trim(s, "0123456789") == ""
}

var (
	assignment = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*=`)
	amount     = regexp.MustCompile(`^[0-9.]+[smhd]?$`)
	// wrappers run what follows them; Claude Code looks through these when it matches a rule
	// (code.claude.com/docs/en/permissions: Wrappers).
	wrappers = map[string]bool{"timeout": true, "time": true, "nice": true, "nohup": true, "stdbuf": true, "command": true, "builtin": true, "noglob": true}
)

// Strip drops what stands before the program in a command's words: variables set for it
// (CI=1 npm test) and wrappers with their options (timeout 30 npm test).
func Strip(words []string) []string {
	for len(words) > 0 {
		switch {
		case assignment.MatchString(words[0]):
			words = words[1:]
		case wrappers[words[0]] && len(words) > 1 && words[1] != "-v" && words[1] != "-V": // command -v asks, it doesn't run
			words = words[1:]
			for len(words) > 1 && (strings.HasPrefix(words[0], "-") || amount.MatchString(words[0])) {
				words = words[1:]
			}
		default:
			return words
		}
	}
	return words
}

// Base is a program's name without its folder: /usr/bin/git and ./gradlew are git and gradlew.
func Base(program string) string {
	return program[strings.LastIndexAny(program, `/\`)+1:]
}
