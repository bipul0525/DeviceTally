package main

import (
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/alert"
	"devicetally/agent/internal/state"
)

// alertCmd is `devicetally alert send --event done|needs_you|long|limit|test [--channels a,b] …`.
// Without --channels it sends to every channel that is set up.
func alertCmd(args []string) error {
	if len(args) == 0 || args[0] != "send" {
		return fmt.Errorf("usage: devicetally alert send --event done|needs_you|long|limit|test [--channels telegram,ntfy,slack,discord,webhook] [--project P --tool T --prompt TEXT --waiting-s N --took-s N --computer NAME --text TEXT]")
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
	m.Text = alertText(m)
	c := alert.Load(state.Dir())
	names := c.Names()
	if *channels != "" {
		names = strings.Split(*channels, ",")
	}
	if len(names) == 0 {
		return fmt.Errorf("no alert channels set up: add one in the DeviceTally app (Alerts)")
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
