package activity

import (
	"regexp"
	"strings"
)

// generated starts a message Claude Code writes itself and submits like a prompt: a background
// task's notification, a subagent or another session reporting back, a reminder, a local command's
// output, a stopped turn.
var generated = []string{
	"<task-notification", "<agent-message", "Another Claude session sent a message:",
	"<system-reminder", "<local-command-", "[Request interrupted",
}

var (
	// leadingTag is editor or agent markup opening a prompt: <ide_opened_file>, <ide_selection>.
	leadingTag  = regexp.MustCompile(`^<([A-Za-z][\w-]*)[^>]*>`)
	commandName = regexp.MustCompile(`<command-name>\s*/?([^<\s]+)\s*</command-name>`)
	commandArgs = regexp.MustCompile(`(?s)<command-args>(.*?)</command-args>`)
)

// Typed is what the person typed in a submitted prompt, and false when they typed nothing: the
// message is one Claude Code generated (or empty). Markup a prompt starts with (and what's inside it)
// is dropped, angle brackets later on ("Map<string, Item>") stay; a slash command as the transcript
// records it (<command-name>/x</command-name>…) reads "/x args".
func Typed(p string) (string, bool) {
	p = strings.TrimSpace(p)
	if strings.HasPrefix(p, "<command-") {
		if m := commandName.FindStringSubmatch(p); m != nil {
			args := ""
			if a := commandArgs.FindStringSubmatch(p); a != nil {
				args = strings.TrimSpace(a[1])
			}
			return strings.TrimSpace("/" + m[1] + " " + args), true
		}
	}
	for _, g := range generated {
		if strings.HasPrefix(p, g) {
			return "", false
		}
	}
	for {
		m := leadingTag.FindStringSubmatch(p)
		if m == nil {
			return p, p != ""
		}
		end := strings.Index(p, "</"+m[1]+">")
		if end < 0 {
			return "", true // cut off inside the markup: nothing of the person's own to show
		}
		if p = strings.TrimSpace(p[end+len(m[1])+3:]); p == "" {
			return "", true // only markup (a pasted snippet, the editor's note): theirs, nothing to show
		}
	}
}
