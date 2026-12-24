package main

// Approve without going to the terminal (opt-in): one PermissionRequest hook that asks the person
// where they are, and answers Claude Code. The window asks at the same time; the first answer
// counts. At the computer: a card from the DeviceTally app (approve here). Away: their phone
// (approve). Everything else about the hooks stays async and never blocks Claude Code.

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"devicetally/agent/internal/alert"
	"devicetally/agent/internal/filter"
	"devicetally/agent/internal/hooks"
	"devicetally/agent/internal/state"
)

func approveCmd(args []string) error {
	key := "approve"
	if len(args) == 2 && args[0] == "here" {
		key, args = "approve_here", args[1:]
	}
	if len(args) != 1 || (args[0] != "on" && args[0] != "off") {
		return fmt.Errorf("usage: devicetally approve [here] on|off")
	}
	on := args[0] == "on"
	if err := setChannel(key, on); err != nil {
		return err
	}
	if err := answerHooks(); err != nil {
		return err
	}
	logAudit("user", key+"_"+args[0], nil)
	if key == "approve_here" {
		fmt.Println(map[bool]string{true: "Approvals on this computer on: Claude Code's permission requests show as a card with Allow and Deny while DeviceTally is open.", false: "Approvals on this computer off."}[on])
		return nil
	}
	if !on {
		fmt.Println("Phone approvals off.")
		return nil
	}
	if !alert.Load(state.Dir()).CanAsk() {
		fmt.Println("Phone approvals on. Set up Telegram or ntfy in the DeviceTally app (Alerts) so there is a phone to ask.")
		return nil
	}
	fmt.Println("Phone approvals on: while you're away, Claude Code's permission requests go to your phone.")
	return nil
}

// answerHooks puts the two hooks that answer Claude Code in its settings, or takes them out, as the
// switches say. The approve hook serves three of them: it also asks an agent's questions on
// Telegram while replies are on.
func answerHooks() error {
	c, exe := alert.Load(state.Dir()), hookExe()
	for _, d := range state.ClaudeDirs() {
		approve, reply := hooks.UninstallApprove, hooks.UninstallReply
		if c.Approve || c.ApproveHere || c.Reply {
			approve = func(p string) (bool, error) { return hooks.InstallApprove(p, exe) }
		}
		if c.Reply {
			reply = func(p string) (bool, error) { return hooks.InstallReply(p, exe) }
		}
		if _, err := approve(settingsPath(d)); err != nil {
			return err
		}
		if _, err := reply(settingsPath(d)); err != nil {
			return err
		}
	}
	return nil
}

// approveWait is how long a request is held for an answer on the card or the phone; after that
// the terminal asks as usual. A little less than the hook's timeout in Claude Code's settings.
var approveWait = (hooks.ApproveTimeout - 10) * time.Second

// awayPoll: how often a held request looks whether you left or came back.
var awayPoll = 2 * time.Second

// awayNow: the app rewrites the away marker every 10 s while you're away; an older one is left
// from an app that quit meanwhile, and you may well be back at the terminal.
func awayNow(marker string) bool {
	fi, err := os.Stat(marker)
	return err == nil && time.Since(fi.ModTime()) < time.Minute
}

// approveHook answers a PermissionRequest (code.claude.com/docs/en/hooks#permissionrequest): a
// permission, or a question with options (AskUserQuestion). It prints nothing, so the window asks as
// usual, unless someone answered first: on the app's card (at the computer, approve here on) or on
// the phone (away, phone approvals on; a question: on Telegram, also with replies on). The request
// follows you: to the phone when you leave, and back to the computer when you return.
func approveHook(in io.Reader, out io.Writer) {
	defer func() { recover() }()
	marker := filepath.Join(state.Dir(), "away")
	host, _ := claude()
	var req struct {
		ToolName   string          `json:"tool_name"`
		ToolInput  json.RawMessage `json:"tool_input"`
		Cwd        string          `json:"cwd"`
		Session    string          `json:"session_id"`
		Transcript string          `json:"transcript_path"`
	}
	b, _ := io.ReadAll(io.LimitReader(in, 4<<20))
	if json.Unmarshal(b, &req) != nil || req.ToolName == "" {
		return
	}
	question := req.ToolName == "AskUserQuestion"
	// Where it can be asked, as the switches are now.
	where := func(c alert.Channels) (phone, card bool) {
		if question {
			return (c.Approve || c.Reply) && c.Telegram.Token != "" && c.Telegram.Chat != "", false
		}
		return c.Approve && c.CanAsk(), c.ApproveHere
	}
	if phone, card := where(alert.Load(state.Dir())); !phone && !card {
		return
	}
	// At the computer with no card there is nothing to do but to see whether you leave before you
	// answer. Not under an older Claude Code, which may hold its own dialog back for this hook.
	patient := wakes(req.Transcript)
	computer, _ := os.Hostname()
	// The project as the session is known everywhere else (named when it started), not the
	// folder the agent is in for this one command: after a `cd` that is a subfolder.
	project := "Claude Code"
	if known, _ := session(req.Session); known.Project != "" {
		project = known.Project
	} else if req.Cwd != "" {
		project = filepath.Base(filter.ProjectRoot(req.Cwd))
	}
	// A hook installed by an older version is stopped by Claude Code sooner: keep inside that.
	wait := approveWait
	for _, d := range state.ClaudeDirs() {
		if t := hooks.ApproveTimeoutIn(settingsPath(d)); t > 0 {
			wait = min(wait, time.Duration(max(t-10, 1))*time.Second)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), wait)
	defer cancel()
	// Answered in the terminal first: Claude Code ends this process, and the phone is told.
	ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stop()
	alert.AskDir = filepath.Join(state.Dir(), "ask")
	defer asks(req.Session)()
	// Here you see the command as it is, secrets and all; what leaves this computer has none.
	detail := describeInput(req.ToolInput)
	outside := short(filter.Redact(detail), 300)
	detail = short(detail, 300)
	for ctx.Err() == nil && alive(host) {
		c, away := alert.Load(state.Dir()), awayNow(marker)
		phone, card := where(c)
		alert.Standby = c.Reply
		var ask func(context.Context) map[string]any // the decision, nil without an answer
		switch {
		case away && phone:
			ask = func(ctx context.Context) map[string]any {
				defer askedOnPhone(req.Session)()
				if question {
					return askQuestions(ctx, c.Telegram, project, computer, req.ToolInput)
				}
				a, ok := alert.Ask(ctx, c, fmt.Sprintf("? %s · Claude wants to use %s\n%s\n%s", project, req.ToolName, outside, computer))
				return decision(ok, a.Allow, "the phone", a.Said, req.ToolName, req.ToolInput)
			}
		case !away && card:
			ask = func(ctx context.Context) map[string]any {
				allow, ok := askApp(ctx, state.Dir(), project, req.ToolName, detail, req.Session)
				return decision(ok, allow, "the DeviceTally card", "", req.ToolName, req.ToolInput)
			}
		case phone && patient:
			select { // the window asks; the phone does once you have left
			case <-ctx.Done():
			case <-time.After(awayPoll):
			}
			continue
		default:
			return // back at the computer with no card: the terminal asks
		}
		// The card stays while you sit there, unless the phone can take over once you're away.
		sub, move := context.WithCancelCause(ctx)
		go func() {
			t := time.NewTicker(awayPoll)
			defer t.Stop()
			for {
				select {
				case <-sub.Done():
					return
				case <-t.C:
					if now := awayNow(marker); now != away && (away || phone) {
						move(alert.ErrMoved)
						return
					}
					if alert.Load(state.Dir()) != c || !alive(host) {
						move(alert.ErrOff) // the switches or the chat changed, or nobody is there to be told
						return
					}
				}
			}
		}()
		d := ask(sub)
		moved := context.Cause(sub) == alert.ErrMoved || context.Cause(sub) == alert.ErrOff
		move(nil)
		if d != nil {
			json.NewEncoder(out).Encode(map[string]any{"hookSpecificOutput": map[string]any{"hookEventName": "PermissionRequest", "decision": d}})
			return
		}
		if !moved {
			return // "Use the terminal", no app, an error, or time is up
		}
	}
}

// decision is what Claude Code is told: Allow, or Deny with where it was said and, when typed on
// the phone, what to do instead. Nil without an answer.
func decision(answered, allow bool, from, said, tool string, input json.RawMessage) map[string]any {
	switch {
	case !answered:
		return nil
	case !allow && said != "":
		return map[string]any{"behavior": "deny", "message": "Your user did not allow this, and wrote from " + from + " (DeviceTally): " + said}
	case !allow:
		return map[string]any{"behavior": "deny", "message": "Denied from " + from + " (DeviceTally)"}
	}
	d := map[string]any{"behavior": "allow"}
	if tool == "ExitPlanMode" && len(input) > 0 {
		d["updatedInput"] = input // this tool's allow needs its input back
	}
	return d
}

// askQuestions asks an agent's questions on Telegram, one message each: a button per option, or any
// answer typed in reply. The decision hands the answers back the way the tool takes them; nil when
// one was not answered (then the window's own dialog asks them all).
func askQuestions(ctx context.Context, t alert.Telegram, project, host string, input json.RawMessage) map[string]any {
	var in struct {
		Questions []struct {
			Question string `json:"question"`
			Options  []struct {
				Label       string `json:"label"`
				Description string `json:"description"`
			} `json:"options"`
			Multi bool `json:"multiSelect"`
		} `json:"questions"`
	}
	whole := map[string]any{}
	if json.Unmarshal(input, &in) != nil || json.Unmarshal(input, &whole) != nil || len(in.Questions) == 0 {
		return nil
	}
	answers := map[string]string{}
	for i, q := range in.Questions {
		head := "? " + project + " asks"
		if len(in.Questions) > 1 {
			head += fmt.Sprintf(" (%d of %d)", i+1, len(in.Questions))
		}
		lines, labels := []string{head, q.Question, ""}, []string{}
		for n, o := range q.Options {
			labels = append(labels, filter.Redact(o.Label))
			line := fmt.Sprintf("%d. %s", n+1, o.Label)
			if o.Description != "" {
				line += ": " + short(filter.Redact(o.Description), 200)
			}
			lines = append(lines, line)
		}
		how := "Press one, or reply with your own answer."
		if q.Multi {
			how = "Reply with the numbers you want (1, 3), or with your own answer."
		}
		picked, said, ok := alert.Choose(ctx, t, filter.Redact(strings.Join(append(lines, "", how, host), "\n")), labels, q.Multi)
		if !ok {
			return nil
		}
		for i, n := range picked { // the options as the agent wrote them
			said += map[bool]string{true: ", "}[i > 0] + q.Options[n].Label
		}
		answers[q.Question] = said
	}
	whole["answers"] = answers
	return map[string]any{"behavior": "allow", "updatedInput": whole}
}

// askedOnPhone notes, while it lasts, that a session's request is on the phone with its buttons:
// the "needs you" alert would say the same a second time.
func askedOnPhone(id string) (done func()) {
	if !sessionID.MatchString(id) {
		return func() {}
	}
	state.WriteFile(askedFile(id), nil)
	return func() { os.Remove(askedFile(id)) }
}

// asks notes, while this hook runs, that a session has an open question (one file per question).
func asks(id string) (done func()) {
	if !sessionID.MatchString(id) {
		return func() {}
	}
	p := filepath.Join(inboxDir(), id+".asking."+strconv.Itoa(os.Getpid()))
	state.WriteFile(p, nil)
	return func() { os.Remove(p) }
}

func asking(id string) bool {
	open, _ := filepath.Glob(filepath.Join(inboxDir(), id+".asking.*"))
	for _, p := range open {
		if pid, _ := strconv.Atoi(p[strings.LastIndex(p, ".")+1:]); alive(pid) {
			return true
		}
		os.Remove(p) // ended without a word
	}
	return false
}

func askedFile(id string) string { return filepath.Join(inboxDir(), id+".asked") }

// describeInput is the part of a tool call a person decides on: the command, file or address.
func describeInput(raw json.RawMessage) string {
	var in map[string]any
	json.Unmarshal(raw, &in)
	for _, k := range []string{"command", "file_path", "notebook_path", "url", "pattern", "path"} {
		if s, ok := in[k].(string); ok && s != "" {
			return s
		}
	}
	return string(raw)
}

// askApp asks the DeviceTally app on this computer, which shows a card with Allow and Deny. The app
// listens on this computer only and names its port and a token for this run in app.json. answered
// is false when the app isn't running, on "Use the terminal", on timeout or on any error: the
// terminal asks as usual. Closing the connection (this process ending, as when the terminal was
// answered first) takes the card away.
func askApp(ctx context.Context, dir, project, tool, detail, session string) (allow, answered bool) {
	var app struct {
		Port  int    `json:"port"`
		Token string `json:"token"`
	}
	b, err := os.ReadFile(filepath.Join(dir, "app.json"))
	if err != nil || json.Unmarshal(b, &app) != nil || app.Port == 0 {
		return false, false
	}
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", app.Port), 300*time.Millisecond)
	if err != nil {
		return false, false
	}
	defer conn.Close()
	// Time is up or you left: closing takes the card away.
	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-ctx.Done():
			conn.Close()
		case <-done:
		}
	}()
	if dl, ok := ctx.Deadline(); ok {
		conn.SetDeadline(dl)
	}
	if json.NewEncoder(conn).Encode(map[string]string{"token": app.Token, "project": project, "tool": tool, "detail": detail, "session": session}) != nil {
		return false, false
	}
	var reply struct {
		Answer string `json:"answer"`
	}
	line, _ := bufio.NewReader(conn).ReadBytes('\n')
	if json.Unmarshal(line, &reply) != nil || (reply.Answer != "allow" && reply.Answer != "deny") {
		return false, false
	}
	return reply.Answer == "allow", true
}
