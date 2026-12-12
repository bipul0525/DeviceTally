package main

// The terminal side of DeviceTally: `devicetally` on its own, usage, agents and clean. Every command
// prints for people, and takes --json for scripts (the app uses that).

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"runtime"
	"strings"
	"time"

	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/local"
	"devicetally/agent/internal/netx"
	"devicetally/agent/internal/spawn"
	"devicetally/agent/internal/state"
	"devicetally/agent/internal/storage"
)

func printJSON(v any) error { return json.NewEncoder(os.Stdout).Encode(v) }

// localUsage counts this computer's usage over days from the transcripts. In local mode other tools
// come from the saved tokscale totals, refreshed in the background when old; on a joined computer
// the server tracks them (as its admin chose), so they're left out here.
func localUsage(days int) map[string]any {
	other := local.ToolDays{}
	if local.On() {
		if b, err := os.ReadFile(toolsCache()); err == nil {
			json.Unmarshal(b, &other)
		}
		if info, err := os.Stat(toolsCache()); err != nil || time.Since(info.ModTime()) > 15*time.Minute {
			spawn.Detached("local-tools")
		}
	}
	return local.Overview(state.ClaudeDirs(), other, days, time.Now())
}

// serverCost asks the server what this computer's usage cost ("today", "7d", "30d"); -1 when not
// connected, not reachable within a few seconds, or when the server has no cost for it (no usage
// there yet, or models it has no prices for): $0.00 would mislead.
func serverCost(rng string) float64 {
	st, err := state.Load()
	if err != nil || st.DeviceKey == "" || local.On() || st.FailingSince != 0 {
		return -1 // not connected, or known not to answer: don't wait for it
	}
	c := client(st)
	c.HTTP = netx.Client(3 * time.Second)
	s, err := c.Summary(rng)
	if err != nil {
		return -1
	}
	if f, ok := s["cost"].(float64); ok && f > 0 {
		return f
	}
	return -1
}

// dailyTokens is an overview's tokens per day, oldest first.
func dailyTokens(o map[string]any) []int64 {
	d, _ := o["daily"].([]map[string]any)
	out := make([]int64, len(d))
	for i, day := range d {
		out[i], _ = day["tokens"].(int64)
	}
	return out
}

// todayTokens is the last day of an overview's daily series.
func todayTokens(o map[string]any) int64 {
	if d, ok := o["daily"].([]map[string]any); ok && len(d) > 0 {
		t, _ := d[len(d)-1]["tokens"].(int64)
		return t
	}
	return 0
}

func totalTokens(o map[string]any) int64 {
	t, _ := o["totals"].(map[string]any)["tokens"].(int64)
	return t
}

// overview is `devicetally` on its own: today at a glance. Read on this computer only, so it shows
// at once and works offline (cost, from the server, is in devicetally usage).
func overview(args []string) error {
	asJSON := hasFlag(&args, "--json")
	week := localUsage(7)
	today := todayTokens(week)
	sessions := activity.List(activity.Dir(state.Dir()))
	home, _ := os.UserHomeDir()
	free, total, _ := storage.Disk(home)
	mode, track := tracking()
	if asJSON {
		return printJSON(map[string]any{
			"today_tokens": today, "week_tokens": totalTokens(week),
			"agents": recent(sessions, time.Now()), "disk_free": free, "disk_total": total, "mode": mode, "tracking": track,
		})
	}
	host, _ := os.Hostname()
	fmt.Printf("%s %s\n\n", bold("DeviceTally"), dim("· "+host))
	fmt.Printf("  %s  %s tokens\n", pad("Today", 9), tokens(today))
	fmt.Printf("  %s  %s tokens  %s\n", pad("7 days", 9), tokens(totalTokens(week)), paint("38;5;33", spark(dailyTokens(week))))
	lines := agentLines(recent(sessions, time.Now()), time.Now(), 5, nil)
	if len(lines) == 0 {
		lines = []string{dim("none working")}
	}
	for i, l := range lines {
		label := ""
		if i == 0 {
			label = "Agents"
		}
		fmt.Printf("  %s  %s\n", pad(label, 9), l)
	}
	if total > 0 {
		used := 100 - free*100/total
		d := fmt.Sprintf("%s free of %s (%d%% used)", gb(free), gb(total), used)
		if used >= 90 {
			d = red(d)
		}
		fmt.Printf("  %s  %s  %s\n", pad("Disk", 9), bar(float64(used)/100, 12, true), d)
	}
	fmt.Printf("  %s  %s\n\n", pad("Tracking", 9), track)
	fmt.Println(dim("  More: devicetally usage · agents · storage · clean · status · help"))
	return nil
}

// tracking says how this computer is set up, in one line.
func tracking() (mode, text string) {
	st, err := state.Load()
	switch {
	case local.On():
		return "local", "on · just this computer (nothing leaves it)"
	case err != nil || st.DeviceKey == "":
		return "none", "not set up: run " + bold("devicetally local") + " (this computer only) or devicetally enroll <server> <code>"
	case st.Paused:
		return "server", yellow("paused") + " · devicetally resume to turn it back on"
	}
	t := "on · " + netx.HostOf(st.Server)
	if !st.LastSync.IsZero() {
		t += " · last sync " + span(time.Since(st.LastSync)) + " ago"
	}
	if st.FailingSince != 0 {
		t += " · " + red("not reaching the server") + " (devicetally status)"
	}
	return "server", t
}

// recent keeps the sessions worth showing: working (3 h at most: older ones crashed), and waiting or
// done in the last day, as the app's Agent status does.
func recent(list []activity.Session, now time.Time) []activity.Session {
	var out []activity.Session
	for _, s := range list {
		age := now.Sub(time.UnixMilli(s.Since))
		if (s.State == "working" && age < 3*time.Hour) || ((s.State == "waiting" || s.State == "done") && age < 24*time.Hour) {
			out = append(out, s)
		}
	}
	return out
}

// agentLines: one line per session, most urgent first, at most max; with details (by session id),
// a second line under each Claude Code session saying what it did in its current task, and
// warnings in yellow when it looks stuck or another session edits its files.
func agentLines(list []activity.Session, now time.Time, max int, details map[string]*activity.Detail) []string {
	rank := map[string]int{"waiting": 0, "working": 1, "done": 2}
	ordered := append([]activity.Session(nil), list...)
	for i := 1; i < len(ordered); i++ { // stable: newest first within a state
		for j := i; j > 0 && rank[ordered[j].State] < rank[ordered[j-1].State]; j-- {
			ordered[j], ordered[j-1] = ordered[j-1], ordered[j]
		}
	}
	if len(ordered) > max {
		ordered = ordered[:max]
	}
	width := 0
	for _, s := range ordered {
		width = max2(width, len([]rune(place(s))))
	}
	var out []string
	for _, s := range ordered {
		since := time.UnixMilli(s.Since)
		var mark, when string
		switch s.State {
		case "waiting":
			mark, when = red("! needs you"), "for "+span(now.Sub(since))
		case "working":
			start := since
			if s.Started > 0 {
				start = time.UnixMilli(s.Started)
			}
			mark, when = yellow("● working  "), span(now.Sub(start))
		default:
			mark, when = green("✓ done     "), span(now.Sub(since))+" ago"
		}
		prompt := ""
		if s.Prompt != "" {
			if p, _ := activity.Typed(s.Prompt); p != "" { // older files hold markup and generated messages
				prompt = "  " + dim("“"+short(p, 44)+"”")
			}
		}
		out = append(out, fmt.Sprintf("%s  %s  %s%s", mark, pad(place(s), width), when, prompt))
		if d := details[s.ID]; d != nil {
			if l := detailLine(d); l != "" {
				out = append(out, "             "+dim(l))
			}
			for _, w := range warnings(d) {
				out = append(out, "             "+yellow(w))
			}
		}
	}
	return out
}

// warnings: "! looks stuck: Bash · npm test failed 4 times in a row", "! also being edited by api: src/db.ts".
func warnings(d *activity.Detail) []string {
	var out []string
	if s := d.Stuck; s != nil {
		switch s.Reason {
		case "same_failure":
			out = append(out, fmt.Sprintf("! looks stuck: %s failed %d times in a row", s.What, s.Count))
		case "loop":
			out = append(out, fmt.Sprintf("! looks stuck: %s %d times, nothing edited since", s.What, s.Count))
		case "silent":
			out = append(out, "! looks stuck: nothing written for "+span(time.Since(time.UnixMilli(s.Since))))
		}
	}
	by := map[string][]string{}
	var with []string
	for _, c := range d.Conflicts {
		if by[c.With] == nil {
			with = append(with, c.With)
		}
		by[c.With] = append(by[c.With], c.Path)
	}
	for _, w := range with {
		out = append(out, "! also being edited by "+w+": "+strings.Join(by[w], ", "))
	}
	return out
}

// proofText says what backs a "done": "tests passed", "tests ran before 3 edits", "tests failed: npm test".
func proofText(p activity.Proof) string {
	switch p.Tests {
	case "passed":
		return "tests passed"
	case "stale":
		return "tests ran before " + plural(p.EditsAfter, "edit")
	case "failed":
		return "tests failed: " + p.Command
	}
	return ""
}

// detailLine is a task in one line: "Bash 41 · Edit 12 · Read 9 · 3 files · skills: dataviz · 2 subagents · todo 3/6".
func detailLine(d *activity.Detail) string {
	var parts []string
	for i, t := range d.Tools {
		if i == 3 {
			break
		}
		parts = append(parts, fmt.Sprintf("%s %d", t.Name, t.Count))
	}
	if n := len(d.Files); n > 0 {
		parts = append(parts, plural(n, "file"))
	}
	if len(d.Skills) > 0 {
		parts = append(parts, "skills: "+strings.Join(d.Skills, ", "))
	}
	agents := 0
	for _, a := range d.Subagents {
		agents += a.Count
	}
	if agents > 0 {
		parts = append(parts, plural(agents, "subagent"))
	}
	if len(d.MCP) > 0 {
		parts = append(parts, "MCP: "+d.MCP[0].Server)
	}
	if t := d.Todos; t != nil {
		parts = append(parts, fmt.Sprintf("todo %d/%d", t.Done, t.Done+t.Doing+t.Todo))
	}
	if d.ContextTokens > 0 {
		parts = append(parts, "context about "+tokens(d.ContextTokens))
	}
	if p := proofText(d.Proof); p != "" {
		parts = append(parts, p)
	}
	if g := d.Git; g != nil {
		parts = append(parts, fmt.Sprintf("%s: %d changed, %d new", g.Branch, g.Changed, g.Untracked))
	}
	return strings.Join(parts, " · ")
}

func plural(n int, word string) string {
	if n == 1 {
		return "1 " + word
	}
	return fmt.Sprintf("%d %ss", n, word)
}

func max2(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// place names a session: its project, else its tool.
func place(s activity.Session) string {
	if s.Project != "" {
		return s.Project
	}
	if s.Tool == "codex" {
		return "Codex"
	}
	return "Claude Code"
}

// agentsCmd: what Claude Code and Codex are doing now; --watch redraws every 2 seconds; --detail adds
// what each Claude Code session did in its current task, from its transcript (--git: and the state
// of the git work tree it runs in).
func agentsCmd(args []string) error {
	asJSON := hasFlag(&args, "--json")
	watch := hasFlag(&args, "--watch") || hasFlag(&args, "-w")
	detail := hasFlag(&args, "--detail")
	git := hasFlag(&args, "--git")
	dir := activity.Dir(state.Dir())
	for {
		now := time.Now()
		list := recent(activity.List(dir), now)
		var details map[string]*activity.Detail
		if detail {
			details = map[string]*activity.Detail{}
			for i, d := range activity.Details(list, now) {
				if d != nil && git {
					cwd := list[i].Cwd
					if cwd == "" {
						cwd = activity.Cwd(list[i].Transcript)
					}
					d.Git = activity.GitStatus(cwd)
				}
				details[list[i].ID] = d
			}
		}
		if asJSON {
			type session struct {
				activity.Session
				Detail *activity.Detail `json:"detail,omitempty"`
			}
			out := []session{}
			for _, s := range list {
				out = append(out, session{s, details[s.ID]})
			}
			if err := printJSON(out); err != nil || !watch {
				return err
			}
		} else {
			if watch && color {
				fmt.Print("\x1b[H\x1b[2J") // clear the screen
			}
			lines := agentLines(list, now, 50, details)
			if len(lines) == 0 {
				fmt.Println("No agent is working, waiting or recently done.")
			}
			for _, l := range lines {
				fmt.Println(l)
			}
			if !watch {
				return nil
			}
			fmt.Println(dim("\nUpdates every 2 seconds. Ctrl+C to stop."))
		}
		time.Sleep(2 * time.Second)
	}
}

// usageHuman prints a usage overview for people.
func usageHuman(o map[string]any, days int) {
	title := fmt.Sprintf("Last %d days on this computer", days)
	if days == 1 {
		title = "Today on this computer"
	}
	fmt.Println(bold(title))
	t, _ := o["totals"].(map[string]any)
	n := func(k string) int64 { v, _ := t[k].(int64); return v }
	parts := []string{tokens(n("tokens")) + " tokens"}
	if r := n("turns"); r > 0 {
		parts = append(parts, fmt.Sprintf("%d replies", r))
	}
	if s, ok := t["sessions"].(int); ok && s > 0 {
		parts = append(parts, fmt.Sprintf("%d sessions", s))
	}
	if a := n("active_seconds"); a > 0 {
		parts = append(parts, span(time.Duration(a)*time.Second)+" active")
	}
	fmt.Println("  " + strings.Join(parts, " · "))
	if per := dailyTokens(o); len(per) >= 2 && len(per) <= 90 {
		peak, at := int64(0), 0
		for i, v := range per {
			if v > peak {
				peak, at = v, i
			}
		}
		if peak > 0 {
			d, _ := o["daily"].([]map[string]any)
			day, _ := d[at]["day"].(string)
			if t, err := time.Parse("2006-01-02", day); err == nil {
				day = t.Format("Jan 2")
			}
			fmt.Printf("  %s  %s\n", paint("38;5;33", spark(per)), dim(fmt.Sprintf("per day · busiest %s, %s tokens", day, tokens(peak))))
		}
	}
	by, _ := o["by"].(map[string]any)
	total := n("tokens")
	for _, g := range []struct{ key, title string }{{"tool", "Tools"}, {"model", "Models"}, {"project", "Projects"}} {
		items, _ := by[g.key].([]local.Item)
		if len(items) == 0 {
			continue
		}
		if len(items) > 5 {
			items = items[:5]
		}
		width := 0
		for _, it := range items {
			width = max2(width, len([]rune(label(it, g.key))))
		}
		fmt.Printf("\n  %s\n", bold(g.title))
		for _, it := range items {
			share, fill := "", 0.0
			if total > 0 {
				share, fill = fmt.Sprintf("%3d%%", it.Tokens*100/total), float64(it.Tokens)/float64(total)
			}
			fmt.Printf("    %s  %7s  %s  %s\n", pad(label(it, g.key), width), tokens(it.Tokens), dim(share), paint("38;5;33", bar(fill, 16, false)))
		}
	}
	// Last, so everything counted here shows at once: the server can take a few seconds.
	if rng := map[int]string{1: "today", 7: "7d", 30: "30d"}[days]; rng != "" {
		if c := serverCost(rng); c >= 0 {
			// The server's days and what was uploaded, so it gets a line of its own.
			fmt.Printf("\n  %s\n", dim(fmt.Sprintf("Cost on your server (uploaded usage, its timezone): $%.2f", c)))
		}
	}
}

// label names an item: a project by its last part (github.com/me/app → app).
func label(it local.Item, group string) string {
	l := it.Label
	if l == "" {
		l = it.Key
	}
	if group == "project" {
		if i := strings.LastIndex(l, "/"); i >= 0 && i < len(l)-1 {
			l = l[i+1:]
		}
	}
	return l
}

// cleanCmd moves the caches that rebuild themselves to the Trash, after showing them and asking
// (--yes: don't ask, for scripts).
func cleanCmd(args []string) error {
	asJSON := hasFlag(&args, "--json")
	yes := hasFlag(&args, "--yes") || hasFlag(&args, "-y")
	if len(args) > 0 {
		return errors.New("usage: devicetally clean [--yes] [--json]")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	if !asJSON {
		fmt.Println(dim("Looking for caches that rebuild themselves…"))
	}
	var pick []storage.Item
	var bytes uint64
	for _, it := range storage.Scan(home, runtime.GOOS, storage.FullAccess(home, runtime.GOOS)) {
		if it.Risk == "safe" && it.Trash {
			pick = append(pick, it)
			bytes += it.Bytes
		}
	}
	if len(pick) == 0 {
		if asJSON {
			return printJSON(map[string]any{"moved": []string{}, "failed": []any{}, "bytes": 0})
		}
		fmt.Println("Nothing to clear: no cache that rebuilds itself takes space.")
		return nil
	}
	if !asJSON {
		width := 0
		for _, it := range pick {
			width = max2(width, len([]rune(it.Name)))
		}
		for _, it := range pick {
			fmt.Printf("  %9s  %s  %s\n", gb(it.Bytes), pad(it.Name, width), dim(it.About))
		}
		fmt.Printf("\n%s in %d places. They are made again when needed.\n", bold(gb(bytes)), len(pick))
	}
	if !yes {
		if asJSON || !interactive() {
			return errors.New("nothing moved: run again with --yes to move these to the Trash")
		}
		fmt.Print("Move them to the Trash? [y/N] ")
		answer, _ := bufio.NewReader(os.Stdin).ReadString('\n')
		if a := strings.ToLower(strings.TrimSpace(answer)); a != "y" && a != "yes" {
			fmt.Println("Nothing moved.")
			return nil
		}
	}
	type failed struct {
		Path   string `json:"path"`
		Reason string `json:"reason"`
	}
	var moved []string
	var fails []failed
	var freed uint64
	for _, it := range pick {
		if _, err := storage.Trash(home, it.Path); err != nil {
			fails = append(fails, failed{it.Path, err.Error()})
			continue
		}
		moved = append(moved, it.Path)
		freed += it.Bytes
	}
	if asJSON {
		if moved == nil {
			moved = []string{}
		}
		if fails == nil {
			fails = []failed{}
		}
		return printJSON(map[string]any{"moved": moved, "failed": fails, "bytes": freed})
	}
	if len(moved) > 0 {
		fmt.Println(green("✓") + fmt.Sprintf(" Moved %d (%s) to the %s. Empty it to free the space; until then you can put things back.", len(moved), gb(freed), trashName()))
	}
	for _, f := range fails {
		fmt.Printf("%s %s: %s\n", red("✗"), f.Path, f.Reason)
	}
	return nil
}

func trashName() string {
	if runtime.GOOS == "windows" {
		return "Recycle Bin"
	}
	return "Trash"
}
