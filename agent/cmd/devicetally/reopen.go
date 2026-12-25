package main

// Bringing the DeviceTally app back on a Mac. Up to 2.6 an update could close it for good: opened at
// login, the app is launchd's job, and when a job exits launchd ends what it left behind, the new
// version it had just started included. DeviceTally and its notices were gone until the next login.
// On a computer joined to a server the tracker runs every 5 minutes whatever the app does, and
// updates itself, so it looks.

import (
	"devicetally/agent/internal/local"
	"devicetally/agent/internal/state"
	"devicetally/agent/internal/syncer"
	"devicetally/agent/internal/update"
	"encoding/json"
	"html"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"time"
)

// For each version the app is opened for (see tries).
const reopenTries = 3

// Tests use their own.
var (
	appRuns = appRunning
	openApp = func(app string) error {
		cmd := exec.Command("/usr/bin/open", "-g", app) // -g: not brought to the front
		cmd.Env = plainEnv()
		return cmd.Run()
	}
	settle = 10 * time.Second
	// asked is the version the admin's app asked this computer to update to ("" = none, or a
	// computer without a server): one small request.
	asked = func(st *state.State) string {
		if st.DeviceKey == "" || local.On() {
			return ""
		}
		cfg, err := client(st).Config()
		if err != nil {
			return ""
		}
		return askedFor(cfg, st.DeviceID)
	}
)

// reopenApp opens the app in the background when an update closed it, or when the admin asked for a
// version newer than the one here and the app, which fetches it, isn't open. Only an app that opens
// at login. One that came back from its update and was quit by somebody stays closed until the
// admin's DeviceTally asks for a newer version.
//
// It comes first in a sync and asks the server itself: what follows can wait on the system (macOS
// asks about a project folder when a new tracker first reads one, and holds the sync until
// somebody answers).
func reopenApp(st *state.State) {
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	app := appAtLogin(home)
	onDisk := appVersion(app)
	if onDisk == "" || appRuns() {
		return
	}
	n := readTries(onDisk)
	want := reopenFor(home, onDisk, n, func() string { return asked(st) })
	if want == "" {
		return
	}
	time.Sleep(settle) // it may be between its two versions right now
	if appRuns() {
		return
	}
	n.For[want]++
	if state.WriteJSON(triesFile(), n) != nil {
		return // uncounted, an app that can't start would be opened for ever
	}
	if openApp(app) == nil {
		logAudit("tracker", "reopen_app", map[string]string{"version": want})
	}
}

// reopenFor is the version the closed app (onDisk) is opened for, "" to leave it closed: its own
// when its update closed it, else a newer one the admin asked for. Each has its tries (n). The
// admin's word is asked for only when nothing on this computer says to open the app, or that had
// its tries.
func reopenFor(home, onDisk string, n tries, asked func() string) string {
	notes, _ := os.ReadFile(filepath.Join(home, "Library", "Application Support", "dev.devicetally.app", "updates.json"))
	if closedByUpdate(onDisk, notes) && n.For[onDisk] < reopenTries {
		return onDisk
	}
	if a := asked(); update.Newer(a, onDisk) && n.For[a] < reopenTries {
		return a
	}
	return ""
}

// appState is what the health report says of the app that opens at login: its version on disk
// ("" = no such app), and whether the tracker opens it within 5 minutes when it is closed (asked:
// the version the admin's app asked this computer to update to). Devices words its line by these,
// and must not promise an opening that is not going to happen.
func appState(asked string) (onDisk string, reopens bool) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", false
	}
	onDisk = appVersion(appAtLogin(home))
	return onDisk, onDisk != "" && reopenFor(home, onDisk, readTries(onDisk), func() string { return asked }) != ""
}

// tries counts the openings of the app that is on disk (version Disk), by the version each was
// made for: its own, when an update closed it, or a newer one the admin asked for. Three each
// (reopenTries): an app that can't start must not be opened for ever, and a later request for a
// newer version still gets its chances.
//
// In a file of its own: a tracker older than 2.7 that shares state.json (the copy a locked
// computer's hooks run) saves that without fields it doesn't know.
type tries struct {
	Disk string         `json:"disk"`
	For  map[string]int `json:"for"`
}

func triesFile() string { return filepath.Join(state.Dir(), "reopen.json") }

// readTries is the count for the app that is on disk now. Another version there starts anew: tries
// made to get it updated say nothing about the update that then closed it.
func readTries(onDisk string) tries {
	var n tries
	b, _ := os.ReadFile(triesFile())
	json.Unmarshal(b, &n)
	if n.Disk != onDisk || n.For == nil {
		n = tries{Disk: onDisk, For: map[string]int{}}
	}
	return n
}

// closedByUpdate reports whether the app on disk (version onDisk) is one that its own update left
// closed. notes: what the app remembers of its updates; `updated_to` is written when an update is
// installed and cleared once the new version has been up for 20 seconds (at its start, up to
// 2.6). 1.x kept no notes, and every later version writes them in its first minute.
func closedByUpdate(onDisk string, notes []byte) bool {
	var m struct {
		To string `json:"updated_to"`
	}
	json.Unmarshal(notes, &m)
	return m.To == onDisk || notes == nil && update.Newer(onDisk, "1.99.99")
}

// plainEnv is the environment the app is opened with: what a program started at login has, more
// or less. `open` hands its own to the app, and a sync that a Claude Code hook started has that
// terminal's (its CLAUDE_CONFIG_DIR, proxy and certificate settings, keys), which the app and
// everything it starts would then run with until the next login.
func plainEnv() []string {
	env := []string{"PATH=/usr/bin:/bin:/usr/sbin:/sbin"}
	for _, k := range []string{"HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "SSH_AUTH_SOCK", "__CF_USER_TEXT_ENCODING", "DEVICETALLY_HOME"} {
		if v, ok := os.LookupEnv(k); ok {
			env = append(env, k+"="+v)
		}
	}
	return env
}

var (
	loginItem = regexp.MustCompile(`<string>([^<]+\.app)/Contents/MacOS/devicetally-app</string>`)
	shortVers = regexp.MustCompile(`<key>CFBundleShortVersionString</key>\s*<string>([^<]+)</string>`)
)

// appAtLogin is the app this Mac opens at login ("" = none: that is off, or there is no app).
func appAtLogin(home string) string {
	return find(loginItem, filepath.Join(home, "Library", "LaunchAgents", "DeviceTally.plist"))
}

// appVersion is the version of the app on disk ("" = no app there); after an update that isn't
// always the one running.
func appVersion(app string) string {
	if app == "" {
		return "" // not a file below the folder this happens to run in
	}
	return find(shortVers, filepath.Join(app, "Contents", "Info.plist"))
}

func find(re *regexp.Regexp, file string) string {
	b, _ := os.ReadFile(file)
	if m := re.FindSubmatch(b); m != nil {
		return html.UnescapeString(string(m[1]))
	}
	return ""
}

// askedFor is the version the admin's app asked this computer to update to ("" = none).
func askedFor(cfg *syncer.Config, device string) string {
	var row struct {
		For string `json:"update_for"`
	}
	if cfg != nil {
		for _, r := range cfg.Settings {
			if r.Scope == "device" && r.ScopeID == device {
				json.Unmarshal(r.JSON, &row)
			}
		}
	}
	return row.For
}
