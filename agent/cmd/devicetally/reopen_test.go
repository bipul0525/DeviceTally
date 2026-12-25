package main

import (
	"crypto/sha256"
	"devicetally/agent/internal/filter"
	"devicetally/agent/internal/state"
	"devicetally/agent/internal/syncer"
	"devicetally/agent/internal/update"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

// macWithApp is a home folder with the app installed at `version` and set to open at login, and
// what the app noted about its updates ("" = no such file). `opened` counts how often it is opened.
func macWithApp(t *testing.T, version, updates string) (home, app string, opened *int) {
	t.Helper()
	home = t.TempDir()
	for k, v := range map[string]string{"HOME": home, "USERPROFILE": home, "DEVICETALLY_HOME": filepath.Join(home, ".devicetally")} {
		t.Setenv(k, v)
	}
	app = filepath.Join(home, "Applications", "Tom & Co", "DeviceTally.app")
	write := func(p, text string) {
		os.MkdirAll(filepath.Dir(p), 0o700)
		if err := os.WriteFile(p, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(app, "Contents", "Info.plist"), "<dict>\n\t<key>CFBundleShortVersionString</key>\n\t<string>"+version+"</string>\n</dict>")
	write(filepath.Join(home, "Library", "LaunchAgents", "DeviceTally.plist"),
		"<dict><key>Label</key><string>DeviceTally</string><key>ProgramArguments</key><array><string>"+
			filepath.ToSlash(filepath.Join(home, "Applications"))+"/Tom &amp; Co/DeviceTally.app/Contents/MacOS/devicetally-app</string></array></dict>")
	if updates != "" {
		write(filepath.Join(home, "Library", "Application Support", "dev.devicetally.app", "updates.json"), updates)
	}
	opened = new(int)
	run, open, wait, ask := appRuns, openApp, settle, asked
	t.Cleanup(func() { appRuns, openApp, settle, asked = run, open, wait, ask })
	settle = 0
	appRuns = func() bool { return false }
	asked = func(*state.State) string { return "" }
	openApp = func(p string) error {
		if filepath.FromSlash(p) != app {
			t.Errorf("opened %q, want %q", p, app)
		}
		*opened++
		return nil
	}
	return home, app, opened
}

// The app was updated and the new version never started (launchd ended it): it is opened again.
// The server is asked what the admin wants only when nothing on this computer says to open it.
func TestReopensAnAppItsUpdateClosed(t *testing.T) {
	for _, c := range []struct {
		name, version, updates, asked string
		want, asks                    int
	}{
		{"updated, never came back", "2.7.0", `{"updated_to":"2.7.0"}`, "2.8.0", 1, 0},
		{"it came back, and somebody quit it since", "2.7.0", `{"updated_to":""}`, "", 0, 1},
		{"the update was not installed", "2.6.0", `{"updated_to":"2.7.0"}`, "", 0, 1},
		{"updated from 1.x, which kept no notes", "2.7.0", "", "", 1, 0},
		{"1.x itself, quit", "1.6.3", "", "", 0, 1},
		{"the admin asked for a newer version", "2.7.0", `{"updated_to":""}`, "2.8.0", 1, 1},
		{"the admin asked for the one it has", "2.7.0", `{"updated_to":""}`, "2.7.0", 0, 1},
		{"notes that can't be read", "2.7.0", `{`, "", 0, 1},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, _, opened := macWithApp(t, c.version, c.updates)
			asks := 0
			asked = func(*state.State) string { asks++; return c.asked }
			// What Devices is told beforehand is what then happens.
			if disk, reopens := appState(c.asked); disk != c.version || reopens != (c.want == 1) {
				t.Fatalf("reported %q on disk and reopens=%v, want %q and %v", disk, reopens, c.version, c.want == 1)
			}
			reopenApp(&state.State{})
			if *opened != c.want || asks != c.asks {
				t.Fatalf("opened %d times and asked the server %d times, want %d and %d", *opened, asks, c.want, c.asks)
			}
		})
	}
}

// What the admin's app asked this computer for is in its own settings row.
func TestAskedFor(t *testing.T) {
	rows := func(mine string) *syncer.Config {
		cfg := &syncer.Config{Settings: []filter.ScopedSettings{{Scope: "device", ScopeID: "other", JSON: json.RawMessage(`{"update_for":"9.0.0"}`)}}}
		if mine != "" {
			cfg.Settings = append(cfg.Settings, filter.ScopedSettings{Scope: "device", ScopeID: "d1", JSON: json.RawMessage(mine)})
		}
		return cfg
	}
	for _, c := range []struct {
		cfg  *syncer.Config
		want string
	}{{rows(`{"update_now":5,"update_for":"2.8.0"}`), "2.8.0"}, {rows(`{"update_now":5}`), ""}, {rows(""), ""}, {nil, ""}} {
		if got := askedFor(c.cfg, "d1"); got != c.want {
			t.Errorf("asked for %q, want %q", got, c.want)
		}
	}
}

// Left alone, and nobody asked about it: an app that runs, one between its two versions, one that
// isn't opened at login, one whose login item is all that is left of it.
func TestReopenLeavesARunningAppAlone(t *testing.T) {
	home, app, opened := macWithApp(t, "2.7.0", `{"updated_to":""}`)
	asks := 0
	asked = func(*state.State) string { asks++; return "2.8.0" }
	appRuns = func() bool { return true }
	reopenApp(&state.State{})
	if asks != 0 {
		t.Fatalf("asked the server %d times about an app that runs", asks)
	}
	looks := 0
	appRuns = func() bool { looks++; return looks > 1 } // it starts while the tracker waits
	reopenApp(&state.State{})
	appRuns = func() bool { return false }
	os.Remove(filepath.Join(app, "Contents", "Info.plist")) // the app went to the Trash
	reopenApp(&state.State{})
	os.Remove(filepath.Join(home, "Library", "LaunchAgents", "DeviceTally.plist"))
	reopenApp(&state.State{})
	if *opened != 0 || asks != 1 {
		t.Fatalf("opened %d times and asked %d times, want 0 and 1", *opened, asks)
	}
}

// A version that can't start is not opened for ever; the next one gets its own chances. The count
// is the tracker's own file, not the state every tracker version rewrites.
func TestReopenGivesUp(t *testing.T) {
	home, app, opened := macWithApp(t, "2.7.0", `{"updated_to":"2.7.0"}`)
	reopens := func() bool { _, r := appState(""); return r } // what Devices is told
	reopenApp(&state.State{})
	if !reopens() {
		t.Fatal("no more openings promised after one")
	}
	for range 5 {
		reopenApp(&state.State{})
	}
	if *opened != reopenTries {
		t.Fatalf("opened %d times, want %d", *opened, reopenTries)
	}
	if reopens() {
		t.Fatal("an opening is still promised after the tries are spent")
	}
	os.WriteFile(filepath.Join(app, "Contents", "Info.plist"), []byte("<key>CFBundleShortVersionString</key><string>2.7.1</string>"), 0o600)
	os.WriteFile(filepath.Join(home, "Library", "Application Support", "dev.devicetally.app", "updates.json"), []byte(`{"updated_to":"2.7.1"}`), 0o600)
	if disk, r := appState(""); disk != "2.7.1" || !r {
		t.Fatalf("a new version on disk: reported %q, reopens=%v", disk, r)
	}
	reopenApp(&state.State{})
	if *opened != reopenTries+1 {
		t.Fatalf("opened %d times, want %d", *opened, reopenTries+1)
	}
}

// An app that would not stay up after its update is still opened for a newer version the admin
// asks for later, three times for each, and the server is asked only once the app's own tries
// are used up.
func TestTheAdminsRequestStillCountsAfterTheTriesAreSpent(t *testing.T) {
	_, _, opened := macWithApp(t, "2.7.0", `{"updated_to":"2.7.0"}`)
	want, asks := "", 0
	asked = func(*state.State) string { asks++; return want }
	for range 3 {
		reopenApp(&state.State{})
	}
	if *opened != 3 || asks != 0 {
		t.Fatalf("opened %d times and asked %d times, want 3 and 0", *opened, asks)
	}
	reopenApp(&state.State{}) // its tries are spent, and the admin asked for nothing newer
	if *opened != 3 || asks != 1 {
		t.Fatalf("opened %d times and asked %d times, want 3 and 1", *opened, asks)
	}
	for i, c := range []struct {
		asked  string
		before bool // an opening is promised before the runs
		opened int
	}{{"2.7.1", true, 6}, {"2.7.2", true, 9}, {"2.7.1", false, 9}, {"2.7.0", false, 9}, {"", false, 9}} {
		want = c.asked
		if _, r := appState(c.asked); r != c.before {
			t.Fatalf("step %d: reopens=%v before, want %v", i, r, c.before)
		}
		for range 5 {
			reopenApp(&state.State{})
		}
		if _, r := appState(c.asked); *opened != c.opened || r {
			t.Fatalf("step %d: opened %d times, reopens=%v after; want %d and false", i, *opened, r, c.opened)
		}
	}
}

// Tries made to get an app updated say nothing about the update that then closes it: with the new
// version on disk the count starts anew.
func TestTriesForARequestDoNotCountAgainstTheUpdate(t *testing.T) {
	home, app, opened := macWithApp(t, "2.6.0", `{"updated_to":""}`)
	asked = func(*state.State) string { return "2.7.0" }
	for range 5 {
		reopenApp(&state.State{})
	}
	if _, r := appState("2.7.0"); *opened != 3 || r {
		t.Fatalf("opened %d times, reopens=%v; want 3 and false", *opened, r)
	}
	// At the next login the old version updates itself, and macOS ends the new one.
	os.WriteFile(filepath.Join(app, "Contents", "Info.plist"), []byte("<key>CFBundleShortVersionString</key><string>2.7.0</string>"), 0o600)
	os.WriteFile(filepath.Join(home, "Library", "Application Support", "dev.devicetally.app", "updates.json"), []byte(`{"updated_to":"2.7.0"}`), 0o600)
	if disk, r := appState("2.7.0"); disk != "2.7.0" || !r {
		t.Fatalf("after the update: reported %q, reopens=%v", disk, r)
	}
	for range 5 {
		reopenApp(&state.State{})
	}
	if *opened != 6 {
		t.Fatalf("opened %d times, want 6", *opened)
	}
}

// No app that opens at login (another system, the login item turned off): nothing to report.
func TestNoAppAtLoginReportsNone(t *testing.T) {
	home, _, _ := macWithApp(t, "2.7.0", `{"updated_to":"2.7.0"}`)
	os.Remove(filepath.Join(home, "Library", "LaunchAgents", "DeviceTally.plist"))
	if disk, r := appState("2.8.0"); disk != "" || r {
		t.Fatalf("reported %q on disk, reopens=%v", disk, r)
	}
}

// The app is opened with what a login gives it, not with the variables of the terminal a hook ran
// in: `open` hands its environment on.
func TestTheAppIsOpenedWithAPlainEnvironment(t *testing.T) {
	t.Setenv("HOME", "/Users/tom")
	t.Setenv("CLAUDE_CONFIG_DIR", "/Users/tom/work/.claude")
	t.Setenv("HTTPS_PROXY", "http://proxy:8080")
	t.Setenv("SOME_API_KEY", "secret")
	got := map[string]string{}
	for _, kv := range plainEnv() {
		k, v, _ := strings.Cut(kv, "=")
		got[k] = v
	}
	if got["HOME"] != "/Users/tom" || got["PATH"] != "/usr/bin:/bin:/usr/sbin:/sbin" {
		t.Fatalf("HOME %q, PATH %q", got["HOME"], got["PATH"])
	}
	for _, k := range []string{"CLAUDE_CONFIG_DIR", "HTTPS_PROXY", "SOME_API_KEY"} {
		if _, ok := got[k]; ok {
			t.Errorf("%s was handed to the app", k)
		}
	}
}

// No login item: nothing is read in the folder a sync happens to run in (a project's own
// Contents/Info.plist must not pass for the app).
func TestNoAppIsNoVersion(t *testing.T) {
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "Contents"), 0o700)
	os.WriteFile(filepath.Join(dir, "Contents", "Info.plist"), []byte("<key>CFBundleShortVersionString</key><string>9.9.9</string>"), 0o600)
	t.Chdir(dir)
	if v := appVersion(""); v != "" {
		t.Fatalf("version %q of no app", v)
	}
}

// A try that can't be counted is not made: uncounted, it would be made for ever.
func TestReopenNeedsItsCount(t *testing.T) {
	home, _, opened := macWithApp(t, "2.7.0", `{"updated_to":"2.7.0"}`)
	if err := os.MkdirAll(filepath.Join(home, ".devicetally", "reopen.json", "in the way"), 0o700); err != nil {
		t.Fatal(err)
	}
	reopenApp(&state.State{})
	if *opened != 0 {
		t.Fatalf("opened %d times without a count", *opened)
	}
}

// Another copy of the tracker (the one a locked computer's hooks run, a build being tried) leaves
// updating to the installed one: it would find every release newer than itself, day after day.
func TestOnlyTheInstalledTrackerUpdatesItself(t *testing.T) {
	home := t.TempDir()
	t.Setenv("DEVICETALLY_HOME", home)
	st := &state.State{}
	autoUpdate(st)
	if !st.LastUpdateTry.IsZero() {
		t.Fatal("a tracker that is not the installed one looked for an update")
	}
	if runtime.GOOS != "windows" { // a link there needs rights a test doesn't have
		exe, err := os.Executable()
		if err != nil {
			t.Fatal(err)
		}
		os.MkdirAll(filepath.Dir(installedPath()), 0o700)
		if err := os.Symlink(exe, installedPath()); err != nil {
			t.Fatal(err)
		}
		if !installedRuns() {
			t.Fatal("the installed tracker, reached through a link, did not know itself")
		}
		autoUpdate(st) // no server in this state: it looks and finds nothing
		if st.LastUpdateTry.IsZero() {
			t.Fatal("the installed tracker did not look for an update")
		}
	}
}

// A release's signed tracker that cannot be had is asked for again after 1, 2, 4, 8, 16, 24 and 24
// hours; only the look after those seven takes the plain build, and keeps its count when that
// fails too.
func TestTheSignedTrackerIsWaitedFor(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("only a Mac's tracker comes from the app's update file")
	}
	t.Setenv("DEVICETALLY_HOME", t.TempDir())
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	os.MkdirAll(filepath.Dir(installedPath()), 0o700)
	link := func() { // makes this program "the installed tracker"
		os.Remove(installedPath())
		if err := os.Symlink(exe, installedPath()); err != nil {
			t.Fatal(err)
		}
	}
	link()
	plain := []byte("plain tracker")
	sum := sha256.Sum256(plain)
	latest, looks, sums := "9.9.9", 0, true
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/v1/config":
			looks++
			fmt.Fprintf(w, `{"device_id":"d1","settings":[],"release_repo":"me/devicetally","agent_latest":%q}`, latest)
		case r.URL.Path == "/dl/checksums.txt" && sums:
			fmt.Fprintf(w, "%s  %s\n", hex.EncodeToString(sum[:]), update.AssetName(runtime.GOOS, runtime.GOARCH))
		case r.URL.Path == "/dl/checksums.txt", strings.HasSuffix(r.URL.Path, ".app.tar.gz"):
			w.WriteHeader(http.StatusBadGateway) // the server could not get it from GitHub
		default:
			w.Write(plain)
		}
	}))
	defer srv.Close()
	st := &state.State{Server: srv.URL, DeviceKey: "k", DeviceID: "d1"}
	installed := func() string { b, _ := os.ReadFile(installedPath()); return string(b) }
	before := installed()
	due := func() { st.LastUpdateTry = time.Now().Add(-25 * time.Hour) }
	next := func() time.Duration { return 24*time.Hour - time.Since(st.LastUpdateTry) }

	for n, hours := range []time.Duration{1, 2, 4, 8, 16, 24, 24} {
		due()
		autoUpdate(st)
		if d := next() - hours*time.Hour; st.UpdateLater != n+1 || d < -5*time.Minute || d > 5*time.Minute || installed() != before {
			t.Fatalf("look %d that broke off: counted %d, next look in %v (want %d h), tracker replaced: %v", n+1, st.UpdateLater, next(), hours, installed() != before)
		}
	}
	autoUpdate(st) // not due yet
	if looks != 7 {
		t.Fatalf("looked %d times, want 7", looks)
	}
	if saved, err := state.Load(); err != nil || saved.UpdateLater != 7 {
		t.Fatalf("saved: %v, counted %d", err, saved.UpdateLater)
	}

	// The eighth look takes the plain build. When that fails too the count stays, so the next
	// look does not start seven more.
	sums = false
	due()
	autoUpdate(st)
	if st.UpdateLater != 8 || next() < 23*time.Hour || installed() != before {
		t.Fatalf("plain build failed too: counted %d, next look in %v, tracker replaced: %v", st.UpdateLater, next(), installed() != before)
	}
	sums = true
	due()
	autoUpdate(st)
	if st.UpdateLater != 0 || installed() != "plain tracker" {
		t.Fatalf("after seven looks: counted %d, installed %q", st.UpdateLater, installed())
	}
	if _, err := os.Stat(installedPath() + ".update"); err == nil {
		t.Fatal("the download was left behind")
	}

	// A count that ended some other way (the app brought the tracker) is forgotten, so that the
	// next release starts its own.
	link()
	latest = Version
	due()
	st.UpdateLater = 5
	autoUpdate(st)
	if st.UpdateLater != 0 {
		t.Fatal("a count for a release that is no longer newer was kept")
	}
	if saved, err := state.Load(); err != nil || saved.UpdateLater != 0 {
		t.Fatalf("saved: %v, counted %d", err, saved.UpdateLater)
	}
}

// A look saves its count into what state.json holds by then, not over it: a pause that was saved
// while the download ran is kept, and after an uninstall nothing comes back.
func TestALookKeepsWhatWasSavedMeanwhile(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("a link there needs rights a test doesn't have")
	}
	t.Setenv("DEVICETALLY_HOME", t.TempDir())
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	latest, meanwhile := Version, func() {}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/config" {
			meanwhile() // another command, in the middle of the download
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		if latest == Version {
			meanwhile() // or of a look that finds nothing newer
		}
		fmt.Fprintf(w, `{"device_id":"d1","settings":[],"release_repo":"me/devicetally","agent_latest":%q}`, latest)
	}))
	defer srv.Close()
	look := func(count int, then func()) *state.State {
		os.MkdirAll(filepath.Dir(installedPath()), 0o700)
		os.Remove(installedPath())
		if err := os.Symlink(exe, installedPath()); err != nil { // this program is "the installed tracker"
			t.Fatal(err)
		}
		st := &state.State{Server: srv.URL, DeviceKey: "k", DeviceID: "d1", UpdateLater: count, LastUpdateTry: time.Now().Add(-25 * time.Hour)}
		meanwhile = then
		autoUpdate(st)
		return st
	}
	pause := func() {
		if err := setPaused(true, nil, "user"); err != nil {
			t.Error(err)
		}
	}

	look(3, pause) // the release is no longer newer: the count ends
	if saved, err := state.Load(); err != nil || !saved.Paused || saved.UpdateLater != 0 {
		t.Fatalf("a pause during a look that ended a count: %v, paused %v, counted %d", err, saved.Paused, saved.UpdateLater)
	}
	look(3, func() { os.RemoveAll(state.Dir()) }) // as uninstall does
	if _, err := os.Stat(filepath.Join(state.Dir(), "state.json")); err == nil {
		t.Fatal("state.json came back after an uninstall")
	}
	if runtime.GOOS != "darwin" {
		return // only a Mac's tracker comes from the app's update file, which can be "later"
	}
	latest = "9.9.9"
	st := look(0, pause)
	saved, err := state.Load()
	if err != nil || !saved.Paused || saved.UpdateLater != 1 || !saved.LastUpdateTry.Equal(st.LastUpdateTry) {
		t.Fatalf("a pause during a download that broke off: %v, paused %v, counted %d, next look %v (want %v)", err, saved.Paused, saved.UpdateLater, saved.LastUpdateTry, st.LastUpdateTry)
	}
}

// At a terminal nothing counts looks: `devicetally update` says what can be done when the signed
// tracker cannot be had, and --plain takes the checksum-verified build at once.
func TestUpdateByHandCanTakeThePlainBuild(t *testing.T) {
	t.Setenv("DEVICETALLY_HOME", t.TempDir())
	os.MkdirAll(filepath.Dir(installedPath()), 0o700)
	if err := os.WriteFile(installedPath(), []byte("old tracker"), 0o700); err != nil {
		t.Fatal(err)
	}
	plain := []byte("plain tracker")
	sum := sha256.Sum256(plain)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/v1/config":
			fmt.Fprint(w, `{"device_id":"d1","settings":[],"release_repo":"me/devicetally","agent_latest":"9.9.9"}`)
		case r.URL.Path == "/dl/checksums.txt":
			fmt.Fprintf(w, "%s  %s\n", hex.EncodeToString(sum[:]), update.AssetName(runtime.GOOS, runtime.GOARCH))
		case strings.HasSuffix(r.URL.Path, ".app.tar.gz"):
			w.WriteHeader(http.StatusBadGateway) // every time: this server's release has no Mac app
		default:
			w.Write(plain)
		}
	}))
	defer srv.Close()
	if err := (&state.State{Server: srv.URL, DeviceKey: "k", DeviceID: "d1"}).Save(); err != nil {
		t.Fatal(err)
	}
	installed := func() string { b, _ := os.ReadFile(installedPath()); return string(b) }
	if runtime.GOOS == "darwin" { // only a Mac's tracker comes from the app's update file
		err := updateCmd(false, false)
		if !errors.Is(err, update.ErrLater) || !strings.Contains(err.Error(), "`devicetally update --plain`") || installed() != "old tracker" {
			t.Fatalf("without --plain: %v, installed %q", err, installed())
		}
	}
	if err := updateCmd(false, true); err != nil || installed() != "plain tracker" {
		t.Fatalf("with --plain: %v, installed %q", err, installed())
	}
}

// The audit log names the build only where there are two: on Windows and Linux every update is
// the one build, and "plain" would read as a fallback there.
func TestOnlyAMacsUpdateNamesItsBuild(t *testing.T) {
	d := updated("9.9.9", false)
	if _, named := d["build"]; named != (runtime.GOOS == "darwin") || d["from"] != Version || d["to"] != "9.9.9" {
		t.Fatalf("an update's entry on %s: %v", runtime.GOOS, d)
	}
	if runtime.GOOS == "darwin" && (d["build"] != "plain" || updated("9.9.9", true)["build"] != "signed") {
		t.Fatalf("a Mac's entries: %v, %v", d, updated("9.9.9", true))
	}
}
