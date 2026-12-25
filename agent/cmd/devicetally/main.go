// Command devicetally is the DeviceTally agent: Claude Code hooks call it, and it uploads usage
// to your own DeviceTally server.
package main

import (
	"bufio"
	"bytes"
	"context"
	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/alert"
	"devicetally/agent/internal/health"
	"devicetally/agent/internal/netx"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"devicetally/agent/internal/filter"
	"devicetally/agent/internal/hooks"
	"devicetally/agent/internal/local"
	"devicetally/agent/internal/permissions"
	"devicetally/agent/internal/schedule"
	"devicetally/agent/internal/spawn"
	"devicetally/agent/internal/state"
	"devicetally/agent/internal/syncer"
	"devicetally/agent/internal/update"
)

// Version is set at build time: -ldflags "-X main.Version=1.2.3".
var Version = "0.1.0"

const usage = `DeviceTally: AI coding usage, agent status and storage on this computer

  devicetally                         Today at a glance: usage, agents, disk, tracking
  devicetally usage [days]            Tokens by tool, model and project (default: 30 days)
  devicetally agents [--watch]        What Claude Code and Codex are doing now
  devicetally agents --detail [--git] ... and what each did in its current task: tools, files, tests,
                                      looks stuck, files another session edits too (--git: branch, changes)
  devicetally permissions [--days N]  What Claude Code keeps asking permission for (default: 7 days)
  devicetally permissions allow|remove <rule> [--project <dir>] [--force]
                                      Stop being asked: add the rule to your settings (or take it out)
  devicetally context                 What your agents load before you type: instructions, skills,
                                      subagents, MCP servers, hooks (read here, never uploaded)
  devicetally drift [--days N]        How your sessions went, day by day: tool errors, reads per edit, interrupts
  devicetally storage                 What takes space, and how much can be freed safely
  devicetally storage trash <path>    Move one listed cache to the Trash
  devicetally clean [--yes]           Move the caches that rebuild themselves to the Trash (asks first)
  devicetally status                  Connection, last sync, hooks

Setting up
  devicetally local                   Use DeviceTally on this computer only (no server)
  devicetally enroll <server> <code>  Connect to your DeviceTally server (code from Devices -> Add device)
  devicetally sync                    Upload new usage now
  devicetally pause | resume          Stop / restart tracking on this computer
  devicetally update [--rollback]     Install the latest release (verified), or undo the last update
                                      (--plain on a Mac: the build without DeviceTally's signature)
  devicetally uninstall               Remove the hooks and this computer's local data
  devicetally request pause|uninstall|disconnect [--minutes N] [--reason TEXT]
                                      Ask your admin, when your server requires approval
                                      (pause and uninstall then take the approval: --token T)
  devicetally version

Plan limits, alerts and the audit log
  devicetally statusline on | off     Use DeviceTally as Claude Code's statusline (keeps yours showing)
  devicetally alert send --event done|needs_you|long|limit|test [--channels telegram,ntfy,...]
                                      Send an alert to your own channels (set up in the app)
  devicetally approve on | off        Answer Claude Code's permission requests from your phone while away
  devicetally reply on | off          Let agents that stop be told what to do next: by a reply to their message
                                      in your Telegram chat, from the app, or with
  devicetally tell <project> "…"      ... from any terminal, without going to the agent's window
  devicetally approve here on | off   ... or from a card on this computer, without going to the terminal
  devicetally audit [--verify]        What was paused, removed or changed here, with its chain check
  devicetally audit add --actor user|admin|app|tracker --action WORD [--detail JSON]

Notices for anything else (shown by the DeviceTally app on this computer; nothing is uploaded)
  devicetally notify <text> [--title T] [--status N] [--took SECONDS]
                                      Show a notice. With --status: "<text> finished", or "failed" unless 0
  devicetally shell-hook on|off|status [--over SECONDS]
                                      zsh: a notice when a command that ran long finishes (default:
                                      30 s), unless its terminal is in front. One line in ~/.zshrc

Add --json to usage, agents, permissions, context, storage, clean, status, audit or devicetally alone for output scripts can read.
`

func main() {
	if len(os.Args) < 2 || os.Args[1] == "--json" {
		if err := overview(os.Args[1:]); err != nil {
			fmt.Fprintln(os.Stderr, "devicetally:", err)
			os.Exit(1)
		}
		return
	}
	var err error
	switch os.Args[1] {
	case "help", "-h", "--help":
		fmt.Print(usage)
	case "hook":
		hook() // never fails visibly: Claude Code must not be affected
		return
	case "approve-hook":
		approveHook(os.Stdin, os.Stdout) // blocking, but returns at once unless you're away
		return
	case "reply-hook":
		if replyHook(os.Stdin, os.Stderr) { // in the background: Claude Code waits for nothing
			os.Exit(2) // wakes Claude Code with what was written
		}
		return
	case "reply-give":
		giveHook(os.Stdin, os.Stdout) // Claude Code waits for it: milliseconds
		return
	case "listen":
		err = listenCmd()
	case "telegram-chats": // for the app's "Find chat"
		var chats []alert.Chat
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if chats, err = alert.Chats(ctx, alert.Load(state.Dir()).Telegram.Token); err == nil {
			json.NewEncoder(os.Stdout).Encode(chats)
		}
	case "tell":
		err = tellCmd(os.Args[2:])
	case "reply":
		err = replyCmd(os.Args[2:])
	case "statusline":
		err = statuslineCmd(os.Args[2:])
	case "alert":
		err = alertCmd(os.Args[2:])
	case "approve":
		err = approveCmd(os.Args[2:])
	case "audit":
		err = auditCmd(os.Args[2:])
	case "request":
		err = requestCmd(os.Args[2:])
	case "codex-notify":
		codexNotify() // run by Codex after each finished turn
		return
	case "notify":
		err = notifyCmd(os.Args[2:])
	case "shell-hook":
		err = shellHookCmd(os.Args[2:])
	case "sync":
		err = syncCmd()
	case "enroll":
		err = enroll(os.Args[2:])
	case "local":
		err = localSetup(len(os.Args) > 2 && os.Args[2] == "--keep-connection")
	case "local-tools":
		err = localTools()
	case "usage":
		err = usageCmd(os.Args[2:])
	case "storage":
		err = storageCmd(os.Args[2:])
	case "agents":
		err = agentsCmd(os.Args[2:])
	case "context":
		err = contextCmd(os.Args[2:])
	case "drift":
		err = driftCmd(os.Args[2:])
	case "permissions":
		err = permissionsCmd(os.Args[2:])
	case "clean":
		err = cleanCmd(os.Args[2:])
	case "status":
		err = status(len(os.Args) > 2 && os.Args[2] == "--json")
	case "pause":
		err = pauseCmd(os.Args[2:])
	case "resume":
		err = setPaused(false, nil, "user")
	case "uninstall":
		err = uninstallCmd(os.Args[2:])
	case "update":
		err = updateCmd(len(os.Args) > 2 && os.Args[2] == "--rollback", len(os.Args) > 2 && os.Args[2] == "--plain")
	case "version":
		fmt.Println(Version)
	default:
		fmt.Fprintf(os.Stderr, "devicetally: no command %q\n\n%s", os.Args[1], usage)
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "devicetally:", err)
		os.Exit(1)
	}
}

// hook runs inside Claude Code. It only does local work (~1 ms) and starts a detached sync.
func hook() {
	defer func() { recover() }()
	var in struct {
		Event          string `json:"hook_event_name"`
		SessionID      string `json:"session_id"`
		PromptID       string `json:"prompt_id"`
		TranscriptPath string `json:"transcript_path"`
	}
	b, _ := io.ReadAll(io.LimitReader(os.Stdin, 4<<20))
	json.Unmarshal(b, &in)
	// What this session is doing now, for the app's menu-bar status dot.
	var h activity.Hook
	json.Unmarshal(b, &h)
	h.App = hostApp()
	now := time.Now().UnixMilli()
	s := activity.Record(activity.Dir(state.Dir()), h, now)
	if in.Event == "SessionEnd" && sessionID.MatchString(in.SessionID) {
		os.Remove(waitingFile(in.SessionID)) // its reply hook has nobody to wake any more
	}
	if in.Event == "PermissionRequest" { // what keeps being asked (`devicetally permissions`): the rule only
		permissions.Record(state.Dir(), b, s.Project, s.Cwd, now)
	}
	if in.Event == "Notification" || in.Event == "PermissionRequest" || local.On() {
		return // local mode: nothing to upload; usage is read from the transcripts directly
	}
	if in.Event == "UserPromptSubmit" {
		e := syncer.Event{PromptID: in.PromptID, SessionID: in.SessionID, Account: syncer.CurrentAccount(claudeDirOf(in.TranscriptPath)), TS: time.Now().UnixMilli()}
		line, _ := json.Marshal(e)
		os.MkdirAll(state.Dir(), 0o700)
		if f, err := os.OpenFile(state.EventsFile(), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
			f.Write(append(line, '\n'))
			f.Close()
		}
		return
	}
	spawn.Detached("sync")
}

// hostApp is the app Claude Code runs in, from the hook's environment, so the app can bring its
// window forward: on macOS the bundle id every app passes to what it starts (com.apple.Terminal,
// com.microsoft.VSCode), elsewhere the terminal's own name.
func hostApp() string {
	if id := os.Getenv("__CFBundleIdentifier"); id != "" && runtime.GOOS == "darwin" {
		return id
	}
	return os.Getenv("TERM_PROGRAM")
}

// codexNotify records a finished Codex turn for the menu-bar Agent status. Codex passes a JSON
// argument: {"type":"agent-turn-complete","thread-id":…,"cwd":…}.
func codexNotify() {
	defer func() { recover() }()
	if len(os.Args) < 3 {
		return
	}
	var in struct {
		Type   string `json:"type"`
		Thread string `json:"thread-id"`
		Cwd    string `json:"cwd"`
	}
	json.Unmarshal([]byte(os.Args[len(os.Args)-1]), &in)
	if in.Type != "agent-turn-complete" {
		return
	}
	id := in.Thread
	if id == "" {
		id = "codex"
	}
	activity.Record(activity.Dir(state.Dir()), activity.Hook{Event: "Stop", SessionID: "codex-" + id, Cwd: in.Cwd, Tool: "codex"}, time.Now().UnixMilli())
}

func codexConfig() string {
	if d := os.Getenv("CODEX_HOME"); d != "" {
		return filepath.Join(d, "config.toml")
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".codex", "config.toml")
}

// claudeDirOf finds the config folder from a transcript path (<dir>/projects/<project>/<session>.jsonl).
func claudeDirOf(transcript string) string {
	if i := strings.LastIndex(filepath.ToSlash(transcript), "/projects/"); i > 0 {
		return transcript[:i]
	}
	return state.ClaudeDirs()[0]
}

func client(st *state.State) *syncer.Client {
	return &syncer.Client{Server: st.Server, Key: st.DeviceKey, Version: Version}
}

func syncCmd() error {
	lock, ok := state.TryLock()
	if !ok {
		state.MarkDirty() // the running sync will go round once more
		return nil
	}
	defer lock.Unlock()
	// A sync that hangs (one sat for minutes on a dead connection, holding the lock) gives up, so
	// the next one can run.
	watchdog := time.AfterFunc(4*time.Minute, func() {
		lock.Unlock()
		os.Exit(1)
	})
	if st, err := state.Load(); err == nil {
		reopenApp(st) // first: what follows can wait on the system
	}
	// Keep the hooks current (adds ones introduced by an update, e.g. Notification); no-op otherwise.
	// Locked (hooks in Claude Code's system-wide settings): the user-level copies would run twice.
	locked := hooks.ManagedHasOurs(hooks.ManagedPath())
	if exe := installedPath(); fileExists(exe) {
		if st, err := state.Load(); err == nil && (st.DeviceKey != "" || local.On()) {
			for _, d := range state.ClaudeDirs() {
				if locked {
					hooks.Uninstall(filepath.Join(d, "settings.json"))
				} else {
					p := filepath.Join(d, "settings.json")
					had := !fileExists(p) || hooks.UserHasOurs(p)
					if _, err := hooks.Install(p, exe); err == nil && !had {
						health.AddEvent(state.Dir(), health.Event{At: time.Now().UnixMilli(), Kind: "hooks", Text: "Claude Code tracking hooks were removed from " + p + "; DeviceTally put them back"})
					}
					hooks.RefreshApprove(p, exe)
					if hooks.ReplyIn(p) {
						hooks.InstallReply(p, exe)
					}
				}
			}
			hooks.InstallCodex(codexConfig(), exe)
			onPath(exe) // `devicetally` in a terminal; also for installs made before it was linked
			if home, err := os.UserHomeDir(); err == nil {
				sampleDisk(home) // today's free space, for the Storage trend (once a day)
			}
		}
	}
	activity.Prune(activity.Dir(state.Dir()), time.Now().UnixMilli())
	if local.On() {
		return nil // just this computer: nothing to upload
	}
	for {
		st, err := state.Load()
		if err != nil {
			return err
		}
		if st.DeviceKey == "" {
			return fmt.Errorf("not enrolled: run `devicetally enroll <server-url> <code>`")
		}
		if st.Paused && st.PausedUntil > 0 && time.Now().UnixMilli() >= st.PausedUntil {
			if err := setPaused(false, nil, "tracker"); err != nil { // the approved pause is over
				return err
			}
			st, _ = state.Load()
		}
		c := client(st)
		cfg, err := syncer.Run(st, c, state.ClaudeDirs())
		if err == nil {
			noteConfig(st, cfg)
			// Other AI tools never block Claude Code's sync; their error is kept separately.
			st.ToolsError = ""
			if terr := syncer.RunTools(st, c, cfg); terr != nil {
				st.ToolsError = terr.Error()
			}
			// Always scheduled on a joined computer: every 5 minutes it checks in, so the computer
			// shows as online (and reports whether the app runs) even when the app is closed.
			scheduleTools(st, true)
		}
		st.LastSync = time.Now()
		noteOutage(st, err)
		noteHosts(st)
		writeHealth(st, locked)
		if err == nil {
			reportHealth(c, st, askedFor(cfg, st.DeviceID))
			uploadAudit(c, st)
		}
		if err != nil {
			st.LastError = err.Error()
		} else {
			st.LastError = ""
		}
		st.Save()
		if err != nil {
			return err
		}
		if !state.TakeDirty() {
			// Four minutes of its own: the release's file can take two to arrive, and under load
			// the background job needs another to check it (measured: a minute at load 200).
			watchdog.Reset(4 * time.Minute)
			autoUpdate(st)
			return nil
		}
	}
}

// writeHealth records tracking gaps for the app's check-in (see internal/health).
func writeHealth(st *state.State, locked bool) {
	if st.Seen == nil {
		st.Seen = map[string]int64{}
	}
	removed := health.TrackRemoved(st.Offsets, st.Seen, time.Now())
	h := health.Health{At: time.Now().UnixMilli(), Hooks: "missing", Removed: removed, Agent: Version}
	if locked {
		h.Hooks = "locked"
	} else {
		for _, d := range state.ClaudeDirs() {
			if hooks.UserHasOurs(filepath.Join(d, "settings.json")) {
				h.Hooks = "user"
			}
		}
	}
	home, _ := os.UserHomeDir()
	h.ConfigDirs = health.ConfigDirs(home)
	health.Write(state.Dir(), h, health.Read(state.Dir()).Removed)
}

// reportHealth sends the tracker's side of the health report: hooks, removed transcripts, its
// version, whether tracking is paused and whether the DeviceTally app is running. Best effort.
// asked: the version the admin's app asked this computer to update to ("" = none).
func reportHealth(c *syncer.Client, st *state.State, asked string) {
	var r map[string]any
	b, _ := json.Marshal(health.Read(state.Dir()))
	json.Unmarshal(b, &r)
	if r == nil {
		r = map[string]any{}
	}
	r["from"] = "tracker"
	r["agent"] = Version
	r["paused"] = st.Paused
	r["app_running"] = appRunning()
	// A closed app: the version that is installed (the app's own report says the one that last
	// ran), and whether this tracker opens it (reopen.go). Sent when empty too: the server keeps
	// what it isn't told anew.
	r["app_on_disk"], r["reopens"] = appState(asked)
	// Someone pointed the server's name at nowhere in the hosts file (uploads route around it).
	r["server_blocked"] = netx.Blocked(netx.HostOf(st.Server))
	lines, changed := netx.HostsLines(netx.HostOf(st.Server))
	r["hosts_lines"] = lines
	if len(lines) > 0 {
		r["hosts_changed_at"] = changed
	}
	// This computer's lookup was blocked some other way (DNS, a redirect) and uploads used 1.1.1.1.
	r["dns_routed"] = netx.Routed()
	r["proxy"] = proxyInUse()
	// The last 15: the server keeps at most 16 KB of health per computer.
	ev := health.Events(state.Dir())
	if len(ev) > 15 {
		ev = ev[len(ev)-15:]
	}
	r["events"] = ev
	c.Health(r)
}

// proxyInUse is the HTTPS proxy set for the tracker, without any password in it ("" if none).
func proxyInUse() string {
	for _, k := range []string{"HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"} {
		if v := os.Getenv(k); v != "" {
			if u, err := url.Parse(v); err == nil && u.User != nil {
				u.User = nil
				return u.String()
			}
			return v
		}
	}
	return ""
}

// noteOutage remembers when uploads started failing and why. When they work again, an outage of
// over 15 minutes is saved as an event, so the admin sees why the computer went silent.
func noteOutage(st *state.State, err error) {
	now := time.Now().UnixMilli()
	if err != nil {
		if st.FailingSince == 0 {
			st.FailingSince = now
		}
		st.FailReason = netx.Reason(err)
		return
	}
	if st.FailingSince != 0 && now-st.FailingSince > 15*60_000 {
		d := time.Duration(now-st.FailingSince) * time.Millisecond
		health.AddEvent(state.Dir(), health.Event{At: st.FailingSince, Kind: "silent", Text: fmt.Sprintf("Couldn't reach the server for %s: %s", d.Round(time.Minute), st.FailReason)})
	}
	st.FailingSince, st.FailReason = 0, ""
}

// noteHosts saves an event when hosts-file lines naming the server appear, change or go away.
func noteHosts(st *state.State) {
	lines, changed := netx.HostsLines(netx.HostOf(st.Server))
	if strings.Join(lines, "\n") == strings.Join(st.HostsLines, "\n") {
		return
	}
	text := "Hosts file lines for the DeviceTally server were removed"
	if len(lines) > 0 {
		text = "Hosts file (" + netx.HostsPath + ") edited to send the DeviceTally server elsewhere: " + strings.Join(lines, " | ")
	}
	health.AddEvent(state.Dir(), health.Event{At: changed, Kind: "hosts", Text: text})
	st.HostsLines = lines
}

// appRunning reports whether the DeviceTally app is running on this computer.
func appRunning() bool {
	if runtime.GOOS == "windows" {
		out, _ := exec.Command("tasklist", "/FI", "IMAGENAME eq devicetally-app.exe", "/NH").Output()
		return strings.Contains(strings.ToLower(string(out)), "devicetally-app")
	}
	if runtime.GOOS == "darwin" {
		// -a: its own ancestors count (the app starts a sync itself after Lock and Unlock, and
		// macOS's pgrep leaves them out otherwise). -U: this user's, since on a shared Mac somebody
		// else's app says nothing about this one's. The system's pgrep, not one that is first on
		// a terminal's PATH and reads these letters differently.
		mine := []string{"-U", strconv.Itoa(os.Getuid()), "-x", "devicetally-app"}
		err := exec.Command("/usr/bin/pgrep", append([]string{"-a"}, mine...)...).Run()
		var exit *exec.ExitError
		if errors.As(err, &exit) && exit.ExitCode() > 1 { // not "none found": a pgrep without -a
			err = exec.Command("/usr/bin/pgrep", mine...).Run()
		}
		return err == nil
	}
	return exec.Command("pgrep", "-x", "devicetally-app").Run() == nil
}

// scheduleTools keeps the 5-minute background sync installed: other AI tools have no hooks, and
// the check-in keeps the computer online while the app is closed.
func scheduleTools(st *state.State, want bool) {
	if os.Getenv("DEVICETALLY_NO_SCHEDULE") != "" { // tests
		return
	}
	// Checked every sync, not trusted from state: macOS upgrades and cleaners can remove the job.
	// An earlier version's job: replaced, not "put back". By the installed tracker only: a copy kept
	// from another version (a locked computer's hooks run one) would put its own job back each time.
	stale := want && installedRuns() && schedule.Stale(installedPath())
	if want == st.ToolsScheduled && want == schedule.Installed() && !stale {
		return
	}
	var err error
	if want {
		if st.ToolsScheduled && !stale {
			health.AddEvent(state.Dir(), health.Event{At: time.Now().UnixMilli(), Kind: "schedule", Text: "The 5-minute background check-in was removed; DeviceTally put it back"})
		}
		err = schedule.Install(installedPath())
	} else {
		err = schedule.Remove()
	}
	if err == nil {
		st.ToolsScheduled = want
	} else {
		st.ToolsError = err.Error()
		if want {
			st.ToolsScheduled = false // the job may be out by now: the next sync puts it in again
		}
	}
}

func installedPath() string {
	name := "devicetally"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	return filepath.Join(state.Dir(), "bin", name)
}

// installedRuns reports whether this program is the installed tracker.
func installedRuns() bool {
	exe, err := os.Executable()
	if err != nil {
		return false
	}
	a, errA := os.Stat(exe)
	b, errB := os.Stat(installedPath())
	return errA == nil && errB == nil && os.SameFile(a, b)
}

// How many looks in a row may fail to get the signed tracker of a new release (update.ErrLater)
// before the plain build is taken.
const laterTries = 7

// autoUpdate checks for a newer release at most once a day, unless the device's settings turn it off.
// Only the installed tracker does: another copy (the one a locked computer's hooks run, which keeps
// the version it was locked with; a build that is being tried) would find the release newer than
// itself every day and put a download over a tracker that is current.
//
// When the release's signed tracker cannot be had just now (update.ErrLater) the next look is in
// an hour, when the server may have the file, then in 2, 4, 8, 16 and 24: a file that never comes
// is not fetched all day on a slow line. After seven such looks, three days at the least, the
// eighth takes the plain build when the signed one fails again, as before 2.7: no tracker may be
// left behind for good. Looks are counted, not days: a Mac that slept through a weekend after one
// broken download has tried once.
func autoUpdate(st *state.State) {
	if !installedRuns() || time.Since(st.LastUpdateTry) < 24*time.Hour {
		return
	}
	st.LastUpdateTry = time.Now()
	st.Save()
	cfg, err := client(st).Config()
	if err != nil || cfg.ReleaseRepo == "" || !filter.Resolve(cfg.Settings, "", st.DeviceID, "").AutoUpdate {
		return
	}
	rel, err := latestRelease(st, cfg)
	if err != nil {
		return
	}
	later := max(st.UpdateLater, 0)
	st.UpdateLater = 0 // a look that does not end in ErrLater ends the count
	if update.Newer(rel.Version, Version) {
		signed, err := update.Install(rel, installedPath())
		if errors.Is(err, update.ErrLater) {
			if later < laterTries {
				st.LastUpdateTry = time.Now().Add(min(time.Hour<<later, 24*time.Hour) - 24*time.Hour)
			} else {
				rel.App = ""
				signed, err = update.Install(rel, installedPath())
			}
			if err != nil {
				st.UpdateLater = later + 1 // kept when the plain build failed too: the next look tries both again
			}
		}
		if err == nil {
			logAudit("tracker", "update", updated(rel.Version, signed))
		}
	}
	if later != 0 || st.UpdateLater != 0 {
		// Into what the file holds now, not this sync's copy from before the download: a pause may
		// have been saved meanwhile, and after an uninstall or a new enrolment it is not this one's.
		if now, err := state.Load(); err == nil && now.DeviceKey == st.DeviceKey {
			now.UpdateLater, now.LastUpdateTry = st.UpdateLater, st.LastUpdateTry
			now.Save()
		}
	}
}

// updated is an update's entry for the audit log. On a Mac it names the build that went in: the
// plain one means that the release's signed tracker was not taken, and macOS will ask about the
// project folders again. Other systems have the one build.
func updated(to string, signed bool) map[string]string {
	d := map[string]string{"from": Version, "to": to}
	if runtime.GOOS == "darwin" {
		d["build"] = "plain"
		if signed {
			d["build"] = "signed"
		}
	}
	return d
}

// latestRelease prefers the server's cached copy and falls back to GitHub.
func latestRelease(st *state.State, cfg *syncer.Config) (*update.Release, error) {
	if cfg.AgentLatest != "" {
		return update.FromServer(st.Server, cfg.AgentLatest), nil
	}
	return update.Latest(cfg.ReleaseRepo)
}

func updateCmd(rollback, plain bool) error {
	if rollback {
		if err := update.Rollback(installedPath()); err != nil {
			return err
		}
		logAudit("user", "update", map[string]any{"from": Version, "rollback": true})
		fmt.Println("Restored the previous version.")
		return nil
	}
	st, err := state.Load()
	if err != nil {
		return err
	}
	cfg, err := client(st).Config()
	if err != nil {
		return err
	}
	if cfg.ReleaseRepo == "" {
		return fmt.Errorf("your server does not name a release repo (RELEASE_REPO); update by replacing the binary at %s", installedPath())
	}
	rel, err := latestRelease(st, cfg)
	if err != nil {
		return err
	}
	if !update.Newer(rel.Version, Version) {
		fmt.Println("Already up to date:", Version)
		return nil
	}
	if plain {
		rel.App = "" // the way out when the signed tracker never comes; a count of failed looks ends at the next one
	}
	signed, err := update.Install(rel, installedPath())
	if errors.Is(err, update.ErrLater) {
		return fmt.Errorf("%w; run `devicetally update` again in a few minutes, or `devicetally update --plain` for the build without DeviceTally's signature (macOS then asks about your project folders again)", err)
	}
	if err != nil {
		return err
	}
	logAudit("user", "update", updated(rel.Version, signed))
	fmt.Printf("Updated %s -> %s (verified). Undo with `devicetally update --rollback`.\n", Version, rel.Version)
	return nil
}

func enroll(args []string) error {
	if len(args) != 2 {
		return fmt.Errorf("usage: devicetally enroll <server-url> <code>")
	}
	server, code := strings.TrimRight(args[0], "/"), strings.ToUpper(args[1])
	// Already connected to this server with a working key (e.g. the command was run twice)?
	if st, err := state.Load(); err == nil && st.DeviceKey != "" && strings.TrimRight(st.Server, "/") == server && keyWorks(st) {
		fmt.Println("✓ This computer is already connected to " + strings.TrimPrefix(server, "https://") + ". Nothing to do.")
		return nil
	}
	exe, err := install()
	if err != nil {
		return err
	}

	body := map[string]any{"code": code, "os": runtime.GOOS, "arch": runtime.GOARCH, "agent_version": Version}
	// Joining the same server again: prove it's the same computer, so the server keeps its device
	// (history, sessions) instead of adding a duplicate. The upload position carries on from there.
	if prev, err := state.Load(); err == nil && prev.DeviceID != "" && prev.DeviceKey != "" && strings.TrimRight(prev.Server, "/") == server {
		body["previous"] = map[string]string{"device_id": prev.DeviceID, "device_key": prev.DeviceKey}
	}
	if a := syncer.CurrentAccount(state.ClaudeDirs()[0]); a != nil {
		if ask(fmt.Sprintf("Track Claude account %s?", a.Email)) {
			body["account"] = a
		}
	}
	b, _ := json.Marshal(body)
	res, err := netx.Client(15*time.Second).Post(server+"/api/v1/enroll", "application/json", bytes.NewReader(b))
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("couldn't connect (%s): the code is wrong, already used or expired (codes work once, for 15 minutes). Make a new one in the DeviceTally app: Devices → Add device", res.Status)
	}
	var out struct {
		DeviceID  string `json:"device_id"`
		DeviceKey string `json:"device_key"`
		Name      string `json:"device_name"`
	}
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil {
		return err
	}

	st, err := state.Load()
	if err != nil {
		return err
	}
	// A new device on the server (another server, or the old one no longer proven): upload the whole
	// history to it. The same device kept: carry on where uploads stopped.
	if out.DeviceID != st.DeviceID {
		st.Offsets, st.Seen, st.ToolsHash, st.ToolsFull, st.AuditSeq = map[string]int64{}, nil, "", nil, 0
	}
	if strings.TrimRight(st.Server, "/") != server {
		st.ServerPubkey = "" // another server: pin its key at first sight
	}
	st.Server, st.DeviceID, st.DeviceKey, st.Paused = server, out.DeviceID, out.DeviceKey, false
	os.Remove(local.Marker()) // was "just this computer": from now on usage uploads, history included
	if err := st.Save(); err != nil {
		return err
	}
	for _, d := range state.ClaudeDirs() {
		if _, err := hooks.Install(filepath.Join(d, "settings.json"), exe); err != nil {
			return err
		}
	}
	onPath(exe)
	logAudit("user", "enroll", map[string]string{"server": server})
	if out.Name == "" {
		out.Name = "This device"
	}
	// Check the new key works and check in (seconds), then upload the history in the background:
	// importing a large history first left "Connecting..." on screen for many minutes.
	fmt.Print("Connecting...")
	if !keyWorks(st) {
		fmt.Print("\r\033[K")
		return fmt.Errorf("connected, but the server didn't answer just now; usage will upload when it does (check with `devicetally status`)")
	}
	reportHealth(client(st), st, "")
	spawn.Detached("sync") // the history, then every 5 minutes (background job)
	fmt.Print("\r\033[K✓ " + out.Name + " is connected. Monitoring is on.\n")
	return nil
}

// keyWorks reports whether the saved device key is still accepted (not disconnected).
func keyWorks(st *state.State) bool {
	req, _ := http.NewRequest("GET", strings.TrimRight(st.Server, "/")+"/api/v1/config", nil)
	req.Header.Set("Authorization", "Bearer "+st.DeviceKey)
	res, err := netx.Client(10 * time.Second).Do(req)
	if err != nil {
		return false
	}
	res.Body.Close()
	return res.StatusCode == http.StatusOK
}

// install copies the running binary into the agent folder, so hooks keep working if the download moves.
func install() (string, error) {
	src, err := os.Executable()
	if err != nil {
		return "", err
	}
	name := "devicetally"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	dst := filepath.Join(state.Dir(), "bin", name)
	if s, _ := filepath.EvalSymlinks(src); s == dst {
		return dst, nil
	}
	b, err := os.ReadFile(src)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o700); err != nil {
		return "", err
	}
	tmp := dst + ".new"
	if err := os.WriteFile(tmp, b, 0o700); err != nil {
		return "", err
	}
	return dst, os.Rename(tmp, dst)
}

func ask(q string) bool {
	if fi, _ := os.Stdin.Stat(); fi == nil || fi.Mode()&os.ModeCharDevice == 0 {
		return true // not interactive (piped installer): default yes
	}
	fmt.Print(q + " [Y/n] ")
	l, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	l = strings.ToLower(strings.TrimSpace(l))
	return l == "" || l == "y" || l == "yes"
}

func status(asJSON bool) error {
	st, err := state.Load()
	if err != nil {
		return err
	}
	if asJSON {
		h := health.Read(state.Dir())
		mode, _ := tracking()
		return printJSON(map[string]any{
			"mode": mode, "server": st.Server, "device": st.DeviceID, "version": Version, "paused": st.Paused,
			"last_sync": st.LastSync, "last_error": st.LastError, "failing_since": st.FailingSince, "fail_reason": st.FailReason,
			"hooks": h.Hooks, "check_in": schedule.Installed(), "app_running": appRunning(), "tools_tracked": st.ToolsTracked,
			"account": map[string]string{"uuid": st.AccountUUID, "email": st.AccountEmail, "status": st.AccountStatus},
		})
	}
	if local.On() {
		fmt.Println("Mode:       just this computer (no server; nothing is uploaded)")
		return nil
	}
	if st.DeviceKey == "" {
		fmt.Println("Not enrolled.")
		return nil
	}
	var pending int64
	for p, off := range st.Offsets {
		if fi, err := os.Stat(p); err == nil && fi.Size() > off {
			pending += fi.Size() - off
		}
	}
	fmt.Printf("Server:     %s\nDevice:     %s\nAgent:      %s\nTracking:   %s\n", st.Server, st.DeviceID, Version, map[bool]string{true: "paused", false: "on"}[st.Paused])
	if st.AccountStatus != "" && st.AccountStatus != "approved" {
		fmt.Printf("Account:    %s is %s on the server: its usage is NOT uploaded until your admin approves it (Devices → Accounts)\n", st.AccountEmail, st.AccountStatus)
	}
	if st.LastSync.IsZero() {
		fmt.Println("Last sync:  never")
	} else {
		fmt.Println("Last sync: ", st.LastSync.Format(time.RFC1123))
	}
	if st.LastError != "" {
		fmt.Println("Last error:", st.LastError)
	}
	fmt.Printf("Waiting:    %d KB in %d transcripts tracked\n", pending/1024, len(st.Offsets))
	h := health.Read(state.Dir())
	fmt.Printf("Hooks:      %s\n", map[string]string{"locked": "in Claude Code's system-wide settings (locked)", "user": "installed", "missing": "MISSING: Claude Code isn't reporting to DeviceTally", "": "unknown"}[h.Hooks])
	fmt.Printf("Check-in:   %s\n", map[bool]string{true: "every 5 minutes (background job installed)", false: "background job NOT installed: only when Claude Code runs"}[schedule.Installed()])
	fmt.Printf("App:        %s\n", map[bool]string{true: "running", false: "not running"}[appRunning()])
	if st.FailingSince != 0 {
		fmt.Printf("Not reaching the server since %s: %s\n", time.UnixMilli(st.FailingSince).Format("Jan 2 15:04"), st.FailReason)
	}
	if netx.Blocked(netx.HostOf(st.Server)) {
		fmt.Printf("Blocked:    the hosts file (%s) sends %s nowhere; DeviceTally routes around it, but remove that line\n", netx.HostsPath, netx.HostOf(st.Server))
	}
	if len(st.ToolsTracked) > 0 {
		fmt.Printf("Other tools: tracking %s (synced every 5 minutes)\n", strings.Join(st.ToolsTracked, ", "))
	} else if len(st.ToolsSeen) > 0 {
		fmt.Printf("Other tools: %s found, not tracked (turn on in the DeviceTally app: Settings, Other AI tools)\n", strings.Join(st.ToolsSeen, ", "))
	}
	if st.ToolsError != "" {
		fmt.Println("Tools error:", st.ToolsError)
	}
	return nil
}

// setPaused pauses or resumes tracking; a pause with an approval ends after its minutes.
func setPaused(p bool, a *approval, actor string) error {
	st, err := state.Load()
	if err != nil {
		return err
	}
	st.PausedUntil = 0
	if a != nil && a.Minutes > 0 {
		st.PausedUntil = time.Now().Add(time.Duration(a.Minutes) * time.Minute).UnixMilli()
	}
	if st.Paused != p {
		logAudit(actor, map[bool]string{true: "pause", false: "resume"}[p], a.detail())
		text := "Tracking resumed"
		if p {
			text = "Tracking paused (devicetally pause)"
		}
		health.AddEvent(state.Dir(), health.Event{At: time.Now().UnixMilli(), Kind: "paused", Text: text})
	}
	st.Paused = p
	if err := st.Save(); err != nil {
		return err
	}
	if p && st.PausedUntil > 0 {
		fmt.Printf("Paused until %s. Nothing from this device is uploaded until then.\n", time.UnixMilli(st.PausedUntil).Format("15:04"))
	} else if p {
		fmt.Println("Paused. Nothing from this device is uploaded until `devicetally resume`.")
	} else {
		fmt.Println("Tracking resumed.")
	}
	return nil
}

func uninstall(a *approval) error {
	// Logged and sent to the server first: the log goes with the rest of the local data.
	logAudit("user", "uninstall", a.detail())
	if st, err := state.Load(); err == nil && st.DeviceKey != "" && !local.On() {
		uploadAudit(client(st), st)
	}
	restoreStatusLines()
	for _, d := range state.ClaudeDirs() {
		p := filepath.Join(d, "settings.json")
		hooks.UninstallApprove(p)
		hooks.UninstallReply(p)
		if changed, err := hooks.Uninstall(p); err != nil {
			return err
		} else if changed {
			fmt.Println("Hooks removed from", p, "(backup saved next to it)")
		}
	}
	if changed, _ := hooks.UninstallCodex(codexConfig()); changed {
		fmt.Println("Agent status removed from", codexConfig())
	}
	offPath(installedPath())
	// The line for long commands in ~/.zshrc, if it was turned on (it does nothing without the
	// tracker, but it is ours to take out).
	if on, _ := shellHookStatus(zshrc()); on && setShellHook(zshrc(), "") == nil {
		fmt.Println("Long-command notices removed from", zshrc())
	}
	schedule.Remove()
	if err := os.RemoveAll(state.Dir()); err != nil {
		return err
	}
	fmt.Println("Removed", state.Dir()+". Disconnect this device in the DeviceTally app (Devices) to finish.")
	return nil
}

func fileExists(p string) bool { _, err := os.Stat(p); return err == nil }
