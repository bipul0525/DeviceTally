package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"devicetally/agent/internal/state"
)

// A notice for anything, not only an agent: `devicetally notify` hands a title and a line to the
// DeviceTally app on this computer, which shows it where its other notices show (under the notch
// on a Mac). Nothing goes to a server. `devicetally shell-hook zsh` prints a hook that calls it
// when a command that ran long finishes.

// notice is what the app is asked to show. What: "ok" (finished), "failed" or "note".
type notice struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	What  string `json:"what"`
	// Front: the app the command ran in (macOS bundle identifier). The app shows nothing while
	// that app is the one in front: you are looking at it.
	Front string `json:"front,omitempty"`
}

// satIn is true for commands a person sits in until they leave them: their end is no news.
// The first word decides, after variable assignments and sudo-like prefixes.
func satIn(cmd string) bool {
	words := strings.Fields(cmd)
	for len(words) > 0 && (strings.Contains(words[0], "=") || words[0] == "sudo" || words[0] == "time" || words[0] == "nohup" || words[0] == "command" || words[0] == "exec") {
		words = words[1:]
	}
	if len(words) == 0 {
		return true
	}
	switch filepath.Base(words[0]) {
	case "vim", "nvim", "vi", "nano", "emacs", "hx", "helix", "code", "less", "more", "man", "bat", "top", "htop", "btop",
		"ssh", "mosh", "tmux", "screen", "zellij", "fg", "claude", "codex", "opencode", "gemini", "aider", "kimi",
		"lazygit", "tig", "k9s", "fzf", "watch", "psql", "mysql", "sqlite3", "redis-cli", "irb", "ipython", "devicetally":
		return true
	case "python", "python3", "node", "bun", "deno", "ruby", "bash", "zsh", "sh", "fish":
		return len(words) == 1 // the prompt of the language itself
	case "git":
		// The ones that open an editor or a pager.
		return len(words) > 1 && strings.Contains(" commit rebase log diff show add ", " "+words[1]+" ")
	}
	return false
}

// tookText is a duration as the app's notices say it: "48 s", "7 min", "2 h".
func tookText(seconds int64) string {
	switch {
	case seconds < 60:
		return fmt.Sprintf("%d s", seconds)
	case seconds < 3600:
		return fmt.Sprintf("%d min", (seconds+30)/60)
	}
	return fmt.Sprintf("%d h", (seconds+1800)/3600)
}

// commandNotice is the notice for a command that ended with status after took seconds in dir.
func commandNotice(cmd string, status int, took int64, dir string) notice {
	n := notice{What: "ok", Title: short(cmd, 60) + " finished"}
	parts := []string{}
	if base := filepath.Base(dir); dir != "" && base != "." && base != string(filepath.Separator) {
		parts = append(parts, "in "+base)
	}
	if status != 0 {
		n.What, n.Title = "failed", short(cmd, 60)+" failed"
		parts = append(parts, fmt.Sprintf("exit %d", status))
	}
	if took > 0 {
		parts = append(parts, "took "+tookText(took))
	}
	n.Body = strings.Join(parts, " · ")
	return n
}

var (
	errNoApp  = errors.New("the DeviceTally app isn't running on this computer (it shows the notice)")
	errOldApp = errors.New("this DeviceTally app is older than 2.5 and can't show it: update the app")
)

// tellApp hands the notice to the app on this computer (see askApp for how it is found). shown is
// false when the app chose not to show it: quiet hours, or the command's own window is in front.
func tellApp(dir string, n notice) (shown bool, err error) {
	var app struct {
		Port  int    `json:"port"`
		Token string `json:"token"`
		// Whether the app takes notices (2.5 and later say so). An older one would take the
		// line for a permission prompt and put up Allow and Deny.
		Notify bool `json:"notify"`
	}
	b, err := os.ReadFile(filepath.Join(dir, "app.json"))
	if err != nil || json.Unmarshal(b, &app) != nil || app.Port == 0 {
		return false, errNoApp
	}
	if !app.Notify {
		return false, errOldApp
	}
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", app.Port), 300*time.Millisecond)
	if err != nil {
		return false, errNoApp
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(3 * time.Second))
	if err := json.NewEncoder(conn).Encode(map[string]any{"token": app.Token, "notify": n}); err != nil {
		return false, err
	}
	var reply struct {
		Shown *bool `json:"shown"`
	}
	line, _ := bufio.NewReader(conn).ReadBytes('\n')
	if json.Unmarshal(line, &reply) != nil || reply.Shown == nil {
		return false, errOldApp
	}
	return *reply.Shown, nil
}

// notifyCmd is `devicetally notify [--title T] [--status N] [--took SECONDS] <text>`.
func notifyCmd(args []string) error {
	fs := flag.NewFlagSet("notify", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	title := fs.String("title", "", "")
	status := fs.Int("status", -1, "")
	took := fs.Int64("took", 0, "")
	// From the shell hook: say nothing when it can't be shown, skip commands a person sits in and
	// ones stopped with Ctrl-C, and show nothing while the terminal is the app in front.
	fromShell := fs.Bool("from-shell", false, "")
	if err := fs.Parse(flagsFirst(args, "title", "status", "took")); err != nil || fs.NArg() == 0 {
		return fmt.Errorf("usage: devicetally notify <text> [--title T] [--status N] [--took SECONDS]\n" +
			"  devicetally notify \"Backup finished\"\n" +
			"  make build; devicetally notify --status $? \"make build\"")
	}
	text := strings.Join(fs.Args(), " ")
	var n notice
	switch {
	case *status >= 0:
		dir, _ := os.Getwd()
		n = commandNotice(text, *status, *took, dir)
	case *title != "":
		n = notice{What: "note", Title: short(*title, 80), Body: short(text, 160)}
	default:
		n = notice{What: "note", Title: short(text, 80)}
	}
	if *fromShell {
		// 130 and 143: stopped by Ctrl-C or a kill, so you were there.
		if satIn(text) || *status == 130 || *status == 143 {
			return nil
		}
		n.Front = os.Getenv("__CFBundleIdentifier")
	}
	shown, err := tellApp(state.Dir(), n)
	if *fromShell {
		return nil
	}
	if err != nil {
		return err
	}
	if !shown {
		fmt.Println("Not shown: quiet hours are on in DeviceTally (Alerts).")
	}
	return nil
}

// flagsFirst moves the flags in args (those named in valued take the next word as their value)
// before the other words, so they may be written after the text too. Everything after "--" is text.
func flagsFirst(args []string, valued ...string) []string {
	var flags, words []string
	for i := 0; i < len(args); i++ {
		a := args[i]
		if a == "--" {
			words = append(words, args[i+1:]...)
			break
		}
		if !strings.HasPrefix(a, "-") || a == "-" {
			words = append(words, a)
			continue
		}
		flags = append(flags, a)
		name := strings.TrimLeft(a, "-")
		for _, v := range valued {
			if name == v && i+1 < len(args) {
				i++
				flags = append(flags, args[i])
			}
		}
	}
	return append(append(flags, "--"), words...)
}

// The zsh hook: remembers when a command starts, and when one that ran `over` seconds or more
// ends, hands it to `devicetally notify` in the background (which decides what is worth showing).
const zshHook = `# DeviceTally: a notice when a command that ran %[1]d s or more finishes.
# (devicetally shell-hook zsh; to stop it, take its line out of ~/.zshrc)
zmodload zsh/datetime 2>/dev/null
__devicetally_preexec() { __devicetally_cmd=$1; __devicetally_at=$EPOCHSECONDS }
__devicetally_precmd() {
  local st=$?
  [[ -n $__devicetally_at ]] || return 0
  local took=$(( EPOCHSECONDS - __devicetally_at )) cmd=$__devicetally_cmd
  unset __devicetally_at __devicetally_cmd
  (( took >= %[1]d )) || return 0
  (%[2]s notify --from-shell --status $st --took $took -- "$cmd" &) >/dev/null 2>&1
  return 0
}
autoload -Uz add-zsh-hook
add-zsh-hook preexec __devicetally_preexec
add-zsh-hook precmd __devicetally_precmd
`

// shellHookCmd is `devicetally shell-hook zsh [--over SECONDS]`: prints the hook, to be evaluated
// by the shell; and `devicetally shell-hook on|off|status`, which puts that line in ~/.zshrc, takes
// it out, or says whether it is there.
func shellHookCmd(args []string) error {
	fs := flag.NewFlagSet("shell-hook", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	over := fs.Int("over", 30, "")
	asJSON := fs.Bool("json", false, "")
	if err := fs.Parse(flagsFirst(args, "over")); err != nil || fs.NArg() != 1 || *over < 1 {
		return fmt.Errorf("usage: devicetally shell-hook on|off|status [--over SECONDS]   (zsh: one line in ~/.zshrc)\n" +
			"       devicetally shell-hook zsh [--over SECONDS]             (prints the hook itself)\n" +
			"  In another shell: <command>; devicetally notify --status $? \"<command>\"")
	}
	// The tracker's full path, so the hook works where its folder is not on PATH: the installed
	// one (it stays where it is across updates; the app runs its own copy from inside the app).
	self := installedPath()
	if _, err := os.Stat(self); err != nil {
		if self, err = os.Executable(); err != nil {
			self = "devicetally"
		}
	}
	rc := zshrc()
	switch fs.Arg(0) {
	case "zsh":
		fmt.Printf(zshHook, *over, shellQuote(self))
	case "on":
		if err := setShellHook(rc, hookLine(self, *over)); err != nil {
			return err
		}
		fmt.Printf("On: a notice when a command that ran %d s or more finishes. Open a new terminal for it to start.\n(One line in %s; devicetally shell-hook off takes it out.)\n", *over, rc)
	case "off":
		if err := setShellHook(rc, ""); err != nil {
			return err
		}
		fmt.Println("Off. Terminals that are open keep it until they are closed.")
	case "status":
		on, secs := shellHookStatus(rc)
		if *asJSON {
			return printJSON(map[string]any{"on": on, "over": secs, "file": rc})
		}
		if on {
			fmt.Printf("On: commands that ran %d s or more (%s)\n", secs, rc)
		} else {
			fmt.Println("Off")
		}
	default:
		return fmt.Errorf("devicetally shell-hook: on, off, status or zsh")
	}
	return nil
}

// zshrc is zsh's startup file for interactive shells: .zshrc in ZDOTDIR, else in the home folder.
// ZDOTDIR is usually set in ~/.zshenv, which the app (it runs this command for the switch in
// Alerts) never read: zsh itself is asked, and this process's own ZDOTDIR is only the fallback.
func zshrc() string {
	home, _ := os.UserHomeDir()
	dir := os.Getenv("ZDOTDIR")
	if zsh, err := exec.LookPath("zsh"); err == nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		// (Not interactive: it reads .zshenv and nothing else, so a slow .zshrc is not run.)
		if out, err := exec.CommandContext(ctx, zsh, "-c", `print -rn -- "${ZDOTDIR:-}"`).Output(); err == nil {
			dir = strings.TrimSpace(string(out))
		}
	}
	if dir == "" || !filepath.IsAbs(dir) {
		dir = home
	}
	return filepath.Join(dir, ".zshrc")
}

// hookMark ends DeviceTally's line in ~/.zshrc: how it is found again.
const hookMark = "# DeviceTally: a notice when a long command finishes"

// hookLine is that line. It does nothing once the tracker is gone (after an uninstall by hand).
func hookLine(self string, over int) string {
	q := shellQuote(self)
	return fmt.Sprintf(`if [ -x %s ]; then eval "$(%s shell-hook zsh --over %d)"; fi %s`, q, q, over, hookMark)
}

// setShellHook puts line in the file as DeviceTally's only line there (or takes that line out
// when line is ""), leaving every other line as it was. The file is written in place: it may be
// a link into a folder of dotfiles.
func setShellHook(rc, line string) error {
	b, err := os.ReadFile(rc)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	var out []string
	for _, l := range strings.Split(string(b), "\n") {
		if !strings.Contains(l, hookMark) {
			out = append(out, l)
		}
	}
	text := strings.Join(out, "\n")
	if line != "" {
		if text != "" && !strings.HasSuffix(text, "\n") {
			text += "\n"
		}
		text += line + "\n"
	}
	if text == string(b) {
		return nil
	}
	if text == "" && err != nil {
		return nil // no file and nothing to put in it
	}
	return os.WriteFile(rc, []byte(text), 0o644)
}

// shellHookStatus says whether the line is in the file, and from how many seconds it tells.
func shellHookStatus(rc string) (on bool, over int) {
	b, _ := os.ReadFile(rc)
	for _, l := range strings.Split(string(b), "\n") {
		if strings.Contains(l, hookMark) && !strings.HasPrefix(strings.TrimSpace(l), "#") {
			over = 30
			if i := strings.Index(l, "--over "); i >= 0 {
				fmt.Sscanf(l[i+len("--over "):], "%d", &over)
			}
			return true, over
		}
	}
	return false, 0
}

// shellQuote quotes s for a POSIX shell.
func shellQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}
