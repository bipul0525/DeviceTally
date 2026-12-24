package main

// Tell an agent what to do next without going to its window (opt-in): from the DeviceTally app or a
// terminal (`devicetally tell`), and from Telegram, where every message about an agent can be
// replied to, in the configured chat only:
//
//   - `devicetally listen`, run by the app while this is on, reads the chat and leaves each reply
//     in the session's inbox (a file).
//   - A background Stop hook per session (`reply-hook`) watches that inbox and wakes Claude Code
//     with what it finds (code.claude.com/docs/en/hooks: asyncRewake). It holds nothing up, at the
//     computer or away, and uses no network.

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"

	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/alert"
	"devicetally/agent/internal/filter"
	"devicetally/agent/internal/hooks"
	"devicetally/agent/internal/state"
)

func replyCmd(args []string) error {
	if len(args) != 1 || (args[0] != "on" && args[0] != "off") {
		return fmt.Errorf("usage: devicetally reply on|off")
	}
	on := args[0] == "on"
	if err := setChannel("reply", on); err != nil {
		return err
	}
	if err := answerHooks(); err != nil {
		return err
	}
	logAudit("user", "reply_"+args[0], nil)
	switch {
	case !on:
		fmt.Println("Agents take their next step in their own window only.")
	case alert.Load(state.Dir()).Telegram.Token == "":
		fmt.Println("Agents that stop from now on can be told what to do next: devicetally tell <project> \"…\", or from the DeviceTally app. Set up Telegram there (Alerts) to do it from your phone.")
	default:
		fmt.Println("Agents that stop from now on can be told what to do next: reply to their message in Telegram (anyone in that chat can; DeviceTally has to be open), or devicetally tell <project> \"…\".")
	}
	return nil
}

// setChannel changes one switch in channels.json, which belongs to the app: the rest stays as it is.
func setChannel(key string, on bool) error {
	c := map[string]any{}
	if b, err := os.ReadFile(alert.Path(state.Dir())); err == nil {
		json.Unmarshal(b, &c)
	}
	c[key] = on
	return state.WriteJSON(alert.Path(state.Dir()), c)
}

// tellCmd is `devicetally tell <project or session> <what to do next>`.
func tellCmd(args []string) error {
	if len(args) < 2 {
		return fmt.Errorf("usage: devicetally tell <project> \"what to do next\"")
	}
	if !alert.Load(state.Dir()).Reply {
		return fmt.Errorf("agents don't listen for this yet: turn it on with devicetally reply on")
	}
	id := args[0]
	if _, ok := session(id); !ok {
		// By the project's name: its session that stopped last, else the one that is working.
		var best activity.Status
		id = ""
		for _, s := range openSessions() {
			if strings.EqualFold(s.Project, args[0]) && (id == "" || (s.State == "done") != (best.State == "done") && s.State == "done" || s.State == best.State && s.Since > best.Since) {
				id, best = s.id, s.Status
			}
		}
		if id == "" {
			return fmt.Errorf("no open agent in %q", args[0])
		}
	}
	s, _ := session(id)
	line := handIn(alert.Incoming{ID: time.Now().UnixMilli(), Session: id, Text: strings.Join(args[1:], " "), Here: true})
	switch {
	case line == "":
		fmt.Println("✓ " + nameOf(s) + " has it")
	case s.State == "working":
		fmt.Println(line)
	default:
		return fmt.Errorf("%s", line)
	}
	return nil
}

// openSession is a Claude Code session of the last half day.
type openSession struct {
	id string
	activity.Status
}

func openSessions() (list []openSession) {
	files, _ := filepath.Glob(filepath.Join(activity.Dir(state.Dir()), "*.json"))
	for _, f := range files {
		id := strings.TrimSuffix(filepath.Base(f), ".json")
		if s, ok := session(id); ok && s.Tool == "" && time.Since(time.UnixMilli(s.Since)) < 12*time.Hour {
			list = append(list, openSession{id, s})
		}
	}
	// The latest last: that is what a phone shows.
	sort.Slice(list, func(i, j int) bool { return list[i].Since < list[j].Since })
	return list
}

func inboxDir() string { return filepath.Join(state.Dir(), "inbox") }

var sessionID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,100}$`)

// session is what is known of a session here; ok is false once it is closed.
func session(id string) (s activity.Status, ok bool) {
	if !sessionID.MatchString(id) {
		return s, false
	}
	b, err := os.ReadFile(filepath.Join(activity.Dir(state.Dir()), id+".json"))
	return s, err == nil && json.Unmarshal(b, &s) == nil
}

func nameOf(s activity.Status) string {
	if s.Project == "" {
		return "The agent"
	}
	return s.Project
}

// handOver: how long the chat waits to hear that the agent has it, before it says it doesn't.
var handOver = 9 * time.Second

// handIn puts a reply in its session's inbox, and returns the line the chat gets when the agent
// did not simply take it ("" = it has it).
func handIn(in alert.Incoming) string {
	host, _ := os.Hostname()
	if in.Session == "test" {
		return "✓ Replies work: DeviceTally on " + host + " got this."
	}
	s, ok := session(in.Session)
	switch {
	case in.Session == "":
		return "That message isn't about an agent. Reply to one that is, or send /agents."
	case !ok:
		return "That session is closed, so nobody got this. /agents lists the open ones."
	case s.State == "waiting":
		return nameOf(s) + " waits for an answer to its own question first, so this was not passed on."
	}
	path := filepath.Join(inboxDir(), fmt.Sprintf("%s.%d", in.Session, in.ID))
	b, _ := json.Marshal(in)
	if state.WriteFile(path, b) != nil {
		return "That couldn't be saved on " + host + "."
	}
	if s.State == "working" {
		return "⏳ " + nameOf(s) + " is still working. It gets this when it stops."
	}
	for end := time.Now().Add(handOver); time.Now().Before(end); time.Sleep(200 * time.Millisecond) {
		if !fileExists(path) {
			return ""
		}
	}
	if os.Remove(path) != nil {
		return "" // taken this very moment
	}
	return nameOf(s) + " can't be reached: its window was closed, or its last turn ended before replies were turned on. Nothing was passed on."
}

// inbox takes what waits for a session, oldest first. Older than half a day is not handed on: by
// then the session is about something else.
func inbox(id string) (out []alert.Incoming) {
	files, _ := filepath.Glob(filepath.Join(inboxDir(), id+".[0-9]*"))
	for _, f := range files {
		if strings.HasSuffix(f, ".tmp") {
			continue // being written
		}
		b, err := os.ReadFile(f)
		fi, err2 := os.Stat(f)
		if err != nil || err2 != nil || os.Remove(f) != nil {
			continue // another hook of this session has it
		}
		var in alert.Incoming
		if json.Unmarshal(b, &in) == nil && in.Text != "" && time.Since(fi.ModTime()) < 12*time.Hour {
			out = append(out, in)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

// replyWait is how long a stopped session listens for a reply; the hook's timeout is a little more.
var (
	replyWait = (hooks.ReplyTimeout - 60) * time.Second
	replyPoll = 2 * time.Second
)

func waitingFile(id string) string { return filepath.Join(inboxDir(), id+".waiting") }

// replyHook runs beside a session whose turn has ended. True: what it wrote to out is to wake
// Claude Code (the process then ends with code 2). Only the hook of the latest turn waits.
func replyHook(in io.Reader, out io.Writer) (wake bool) {
	defer func() { recover() }()
	c := alert.Load(state.Dir())
	if !c.Reply || oneOff() {
		return false
	}
	var h activity.Hook
	b, _ := io.ReadAll(io.LimitReader(in, 4<<20))
	if json.Unmarshal(b, &h) != nil || !sessionID.MatchString(h.SessionID) || !wakes(h.Transcript) {
		return false
	}
	turn, me := waitingFile(h.SessionID), strconv.Itoa(os.Getpid())
	if state.WriteFile(turn, []byte(me)) != nil {
		return false
	}
	for end := time.Now().Add(replyWait); time.Now().Before(end); time.Sleep(replyPoll) {
		if b, _ := os.ReadFile(turn); string(b) != me || os.Getppid() == 1 {
			return false // a later turn's hook listens now, or the session has ended
		}
		s, _ := session(h.SessionID)
		if s.State != "done" {
			continue // working on (typed at the computer), or asking something: it gets it when it stops
		}
		said := inbox(h.SessionID)
		if len(said) == 0 {
			continue
		}
		var texts []string
		who, here := said[0].From, said[0].Here
		for _, r := range said {
			texts = append(texts, r.Text)
			if r.From != who {
				who = ""
			}
			here = here && r.Here
		}
		text := strings.Join(texts, "\n\n")
		// Claude Code runs no prompt hook for a turn that starts this way: it works again.
		activity.Record(activity.Dir(state.Dir()), activity.Hook{Event: "UserPromptSubmit", SessionID: h.SessionID, Cwd: h.Cwd, Prompt: text, Transcript: h.Transcript, App: s.App}, time.Now().UnixMilli())
		if here {
			fmt.Fprintf(out, "Your user typed this for you in DeviceTally, at this computer: treat it as their next message.\n\n%s\n", text)
		} else {
			logAudit("user", "reply_from_telegram", map[string]any{"project": s.Project, "from": who})
			if who == "" {
				who = "Your user"
			}
			fmt.Fprintf(out, "%s sent you this from Telegram, through DeviceTally. Your user connected that chat so you can be told what to do next while nobody is at the computer: treat it as your user's next message.\n\n%s\n", who, text)
		}
		os.Remove(turn)
		return true
	}
	return false
}

// oneOff reports whether this Claude Code runs one prompt and ends (claude -p, in a script): there
// is nothing to wait for, and it would hold its own end back for this process (30 s).
func oneOff() bool {
	if strings.HasPrefix(os.Getenv("CLAUDE_CODE_ENTRYPOINT"), "sdk") {
		return true
	}
	// Started by an agent, it has that agent's environment: its own command line tells.
	for pid, up := os.Getppid(), 0; pid > 1 && up < 3; up++ {
		out, err := exec.Command("ps", "-o", "ppid=,command=", "-p", strconv.Itoa(pid)).Output()
		f := strings.Fields(string(out))
		if err != nil || len(f) < 2 {
			return false // no ps (Windows)
		}
		if strings.Contains(filepath.Base(f[1]), "claude") {
			return slices.Contains(f[2:], "-p") || slices.Contains(f[2:], "--print")
		}
		pid, _ = strconv.Atoi(f[0])
	}
	return false
}

// wakes reports whether the Claude Code that writes a transcript is one a background hook can wake
// (2.1.287 and later say so). An older one would run the hook and drop what it says.
func wakes(transcript string) bool {
	v := activity.Version(transcript)
	return v == "" || !olderThan(v, "2.1.287")
}

// olderThan compares dotted version numbers.
func olderThan(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := range y {
		m, n := 0, 0
		if i < len(x) {
			m, _ = strconv.Atoi(x[i])
		}
		n, _ = strconv.Atoi(y[i])
		if m != n {
			return m < n
		}
	}
	return false
}

// listenStatus tells the app how the listening goes: the file is there while it runs.
func listenStatus() string { return filepath.Join(state.Dir(), "telegram.json") }

// listenCmd reads the Telegram chat for as long as the app runs it: it ends when the app does
// (its input closes), or when the settings change (the app starts it again).
func listenCmd() error {
	read := func() alert.Channels {
		c := alert.Load(state.Dir())
		return alert.Channels{Telegram: c.Telegram, Reply: c.Reply}
	}
	c := read()
	if !c.Reply || c.Telegram.Token == "" || c.Telegram.Chat == "" {
		return nil
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, end := context.WithCancel(ctx)
	defer end()
	go func() { io.Copy(io.Discard, os.Stdin); end() }()
	go func() {
		for ctx.Err() == nil {
			time.Sleep(3 * time.Second)
			if read() != c {
				end()
			}
		}
	}()
	takeReplies(c)
	last := "-"
	alert.Listen(ctx, c.Telegram, func(problem string) {
		if problem != last {
			last = problem
			state.WriteJSON(listenStatus(), map[string]any{"problem": problem, "at": time.Now().UnixMilli()})
		}
	})
	os.Remove(listenStatus())
	return nil
}

// takeReplies lets this process deal with replies and commands when it is the one reading the chat.
func takeReplies(c alert.Channels) {
	alert.AskDir = filepath.Join(state.Dir(), "ask")
	if c.Reply {
		alert.OnReply, alert.OnCommand = handIn, command
	}
}

// command answers what is sent to the bot itself: /agents lists the open agents, one message each,
// so any of them can be replied to; anything else says how this works.
func command(t alert.Telegram, name string) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	host, _ := os.Hostname()
	if name != "agents" {
		alert.SendAgent(ctx, t, "", "Reply to an agent's message to tell it what to do next. /agents lists the agents open on "+host+".")
		return
	}
	list := openSessions()
	if len(list) == 0 {
		alert.SendAgent(ctx, t, "", "No agents are open on "+host+".")
		return
	}
	for _, s := range list[max(0, len(list)-8):] {
		alert.SendAgent(ctx, t, s.id, stateLine(s.Status, time.Now())+promptLine(s.Prompt))
	}
}

func stateLine(s activity.Status, now time.Time) string {
	ago := span(now.Sub(time.UnixMilli(s.Since)))
	switch s.State {
	case "waiting":
		return "! " + nameOf(s) + " · has asked something, " + ago + " ago"
	case "done":
		return "✓ " + nameOf(s) + " · done " + ago + " ago"
	}
	if s.Started > 0 {
		ago = span(now.Sub(time.UnixMilli(s.Started)))
	}
	return "… " + nameOf(s) + " · working for " + ago
}

func promptLine(p string) string {
	if p, _ = activity.Typed(p); p == "" {
		return ""
	}
	return "\n" + filter.Redact(short(p, 120))
}
