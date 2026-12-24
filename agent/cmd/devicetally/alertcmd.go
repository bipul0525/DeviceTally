package main

import (
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/alert"
	"devicetally/agent/internal/filter"
	"devicetally/agent/internal/state"
)

// alertCmd is `devicetally alert send --event done|needs_you|long|limit|test [--channels a,b] …`.
// Without --channels it sends to every channel that is set up.
func alertCmd(args []string) error {
	if len(args) == 0 || args[0] != "send" {
		return fmt.Errorf("usage: devicetally alert send --event done|needs_you|long|limit|test [--channels telegram,ntfy,slack,discord,webhook] [--project P --tool T --prompt TEXT --waiting-s N --took-s N --computer NAME --text TEXT --session ID]")
	}
	fs := flag.NewFlagSet("alert send", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	var m alert.Message
	channels := fs.String("channels", "", "")
	fs.StringVar(&m.Event, "event", "", "")
	fs.StringVar(&m.Project, "project", "", "")
	fs.StringVar(&m.Tool, "tool", "", "")
	fs.StringVar(&m.Prompt, "prompt", "", "")
	fs.Int64Var(&m.WaitingS, "waiting-s", 0, "")
	fs.Int64Var(&m.TookS, "took-s", 0, "")
	fs.StringVar(&m.Computer, "computer", "", "")
	fs.StringVar(&m.Text, "text", "", "")
	id := fs.String("session", "", "") // the agent it is about
	if err := fs.Parse(args[1:]); err != nil {
		return err
	}
	switch m.Event {
	case "done", "needs_you", "long", "limit", "test":
	default:
		return fmt.Errorf("--event must be done, needs_you, long, limit or test")
	}
	if m.Computer == "" {
		m.Computer, _ = os.Hostname()
	}
	m.At = time.Now().UnixMilli()
	m.Prompt = filter.Redact(m.Prompt)
	m.Text = filter.Redact(alertText(m))
	c := alert.Load(state.Dir())
	names := c.Names()
	if *channels != "" {
		names = strings.Split(*channels, ",")
	}
	if len(names) == 0 {
		return fmt.Errorf("no alert channels set up: add one in the DeviceTally app (Alerts)")
	}
	alert.AskDir = filepath.Join(state.Dir(), "ask")
	if c.Reply && m.Event == "test" {
		m.Telegram = m.Text + "\nReply to this message to see that replies arrive."
	}
	if s, ok := session(*id); ok {
		// Its question is on the phone already, with the buttons that answer it: not a second message.
		if m.Event == "needs_you" && s.State == "waiting" && fileExists(askedFile(*id)) {
			asked := map[bool]string{true: "telegram", false: "ntfy"}[c.Telegram.Token != ""]
			if names = slices.DeleteFunc(names, func(n string) bool { return n == asked }); len(names) == 0 {
				return nil
			}
		}
		if c.Reply && s.Tool == "" && wakes(s.Transcript) { // only Claude Code can be told
			m.Session, m.Next = *id, s.State == "done"
			m.Telegram = agentText(m, s)
		}
	}
	if err := alert.Send(c, names, m); err != nil {
		return err
	}
	fmt.Println("Sent to", strings.Join(names, ", "))
	return nil
}

// alertText is the short message people read: a headline, the prompt, the computer.
func alertText(m alert.Message) string {
	project := m.Project
	if project == "" {
		project = "Claude Code"
	}
	secs := func(s int64) string { return span(time.Duration(s) * time.Second) }
	var head string
	switch {
	case m.Event == "test":
		head = "DeviceTally test"
	case m.Text != "":
		head = m.Text
	case m.Event == "done" && m.TookS > 0:
		head = "✓ " + project + " · done in " + secs(m.TookS)
	case m.Event == "done":
		head = "✓ " + project + " · done"
	case m.Event == "needs_you" && m.WaitingS > 0:
		head = "! " + project + " needs you · waiting " + secs(m.WaitingS)
	case m.Event == "needs_you":
		head = "! " + project + " needs you"
	case m.Event == "long":
		head = "… " + project + " · working for " + secs(m.TookS)
	default: // limit
		head = "! Plan limit almost used"
	}
	lines := []string{head}
	if p, _ := activity.Typed(m.Prompt); p != "" {
		lines = append(lines, short(p, 120))
	}
	return strings.Join(append(lines, m.Computer), "\n")
}

// agentText is the message about an agent that can be replied to: what it was asked, whether its
// tests back it up, what it said at the end, and what a reply does.
func agentText(m alert.Message, s activity.Status) string {
	head, how := m.Text, "A reply is answered here, but it can only go on once its question is."
	switch s.State {
	case "done":
		head = "✓ " + nameOf(s) + " · done"
		if m.TookS > 0 {
			head += " in " + span(time.Duration(m.TookS)*time.Second)
		}
		if d := activity.ReadDetail(s.Transcript); s.Transcript != "" && d != nil {
			if proof := proofText(d.Proof); proof != "" {
				head += " · " + proof
			}
		}
		head += promptLine(s.Prompt)
		// Redacted whole, then cut: half a secret is not recognised as one.
		if said := plain(filter.Redact(activity.LastMessage(s.Transcript)), 1500); said != "" {
			head += "\n\n" + said
		}
		head += "\n\n" + m.Computer
		how = "Reply to tell it what to do next."
	case "working":
		how = "Reply, and it gets that when it stops."
	}
	return filter.Redact(head) + "\n" + how
}

var (
	mdFence = regexp.MustCompile("(?m)^[ \t]*```.*$\n?")
	mdRule  = regexp.MustCompile(`(?m)^[ \t]*\|?[ \t:|-]*-{3,}[ \t:|-]*$\n?`)
	mdHead  = regexp.MustCompile(`(?m)^#{1,6}[ \t]+`)
	mdLink  = regexp.MustCompile(`\[([^\]]+)\]\((https?://[^)\s]+)\)|\[([^\]]+)\]\([^)]*\)`)
	mdRow   = regexp.MustCompile(`(?m)^[ \t]*\|(.*)\|[ \t]*$`)
	mdBlank = regexp.MustCompile(`\n{3,}`)
)

// plain is an agent's Markdown as plain text for a chat, cut to n characters at a word.
func plain(md string, n int) string {
	s := mdRule.ReplaceAllString(mdFence.ReplaceAllString(md, ""), "")
	s = mdRow.ReplaceAllStringFunc(s, func(row string) string {
		cells := strings.Split(strings.Trim(strings.TrimSpace(row), "|"), "|")
		for i := range cells {
			cells[i] = strings.TrimSpace(cells[i])
		}
		return "• " + strings.Join(cells, " · ")
	})
	s = mdLink.ReplaceAllStringFunc(mdHead.ReplaceAllString(s, ""), func(l string) string {
		p := mdLink.FindStringSubmatch(l)
		if p[2] != "" {
			return p[1] + " (" + p[2] + ")"
		}
		return p[3]
	})
	s = strings.NewReplacer("**", "", "__", "", "`", "").Replace(s)
	s = strings.TrimSpace(mdBlank.ReplaceAllString(s, "\n\n"))
	if r := []rune(s); len(r) > n {
		s = string(r[:n])
		if i := strings.LastIndexAny(s, " \n"); i > n/2 {
			s = s[:i]
		}
		s = strings.TrimSpace(s) + " …"
	}
	return s
}
