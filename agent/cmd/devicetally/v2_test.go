package main

import (
	"bufio"
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/alert"
	"devicetally/agent/internal/audit"
	"devicetally/agent/internal/hooks"
	"devicetally/agent/internal/state"
)

// home gives the test its own state folder and Claude config folder.
func home(t *testing.T) (stateDir, claudeDir string) {
	stateDir, claudeDir = t.TempDir(), t.TempDir()
	t.Setenv("DEVICETALLY_HOME", stateDir)
	t.Setenv("CLAUDE_CONFIG_DIR", claudeDir)
	return
}

func fixture(t *testing.T) []byte {
	b, err := os.ReadFile("../../../fixtures/statusline.json")
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestStatuslineSavesPlanLimitsAndPrintsALine(t *testing.T) {
	dir, _ := home(t)
	var out bytes.Buffer
	statusline(bytes.NewReader(fixture(t)), &out, time.UnixMilli(1738420000000))
	if out.String() != "Opus · 5h 63% · 7d 31%\n" {
		t.Fatalf("%q", out.String())
	}
	b, _ := os.ReadFile(filepath.Join(dir, "limits.json"))
	var l map[string]any
	json.Unmarshal(b, &l)
	want := map[string]any{"at": 1738420000000.0, "five_hour": map[string]any{"used": 62.5, "resets_at": 1738425600000.0}, "seven_day": map[string]any{"used": 31.0, "resets_at": 1738857600000.0}}
	if !jsonEqual(l, want) {
		t.Fatalf("limits.json: %s", b)
	}
	// No plan limits (an API key, or before the first answer): nothing written, no numbers shown.
	os.Remove(filepath.Join(dir, "limits.json"))
	out.Reset()
	statusline(strings.NewReader(`{"model":{"display_name":"Sonnet"},"rate_limits":{"five_hour":{}}}`), &out, time.Now())
	if out.String() != "Sonnet\n" || fileExists(filepath.Join(dir, "limits.json")) {
		t.Fatalf("%q", out.String())
	}
	if epochMs(json.RawMessage(`"2025-02-01T16:00:00Z"`)) != 1738425600000 || epochMs(json.RawMessage(`1738425600000`)) != 1738425600000 {
		t.Fatal("resets_at as ISO or ms")
	}
}

func TestStatuslineOnKeepsYourOwnStatusline(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses sh")
	}
	_, claude := home(t)
	settings := filepath.Join(claude, "settings.json")
	os.WriteFile(settings, []byte(`{"statusLine":{"type":"command","command":"printf mine"},"model":"opus"}`), 0o600)
	capture(t, statuslineOn)
	capture(t, statuslineOn) // twice: the saved one is still the person's own
	m := read(t, settings)
	if cmd := m["statusLine"].(map[string]any)["command"].(string); !strings.HasSuffix(cmd, `" statusline`) {
		t.Fatal(cmd)
	}
	var out bytes.Buffer
	statusline(bytes.NewReader(fixture(t)), &out, time.Now())
	if out.String() != "mine" {
		t.Fatalf("runs the person's own statusline: %q", out.String())
	}
	capture(t, statuslineOff)
	if m := read(t, settings); m["statusLine"].(map[string]any)["command"] != "printf mine" || m["model"] != "opus" {
		t.Fatalf("restored: %v", m)
	}
	list, _ := audit.Read(state.Dir())
	if len(list) != 3 || list[2].Action != "statusline_off" {
		t.Fatalf("audit: %+v", list)
	}
}

func read(t *testing.T, p string) map[string]any {
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	m := map[string]any{}
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatal(err)
	}
	return m
}

func jsonEqual(a, b any) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}

func TestApproveHookAsksThePhoneOnlyWhenAway(t *testing.T) {
	dir, claude := home(t)
	settings := filepath.Join(claude, "settings.json")
	exe := installedPath()
	os.MkdirAll(filepath.Dir(exe), 0o700)
	os.WriteFile(exe, nil, 0o700)
	hooks.Install(settings, exe)
	var data string
	var silent atomic.Bool // the phone doesn't answer
	tg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		switch {
		case strings.HasSuffix(r.URL.Path, "/sendMessage"):
			data = strings.Split(strings.Split(string(b), `"callback_data":"`)[1], `"`)[0] // Allow
		case strings.HasSuffix(r.URL.Path, "/getUpdates") && silent.Load():
			io.WriteString(w, `{"ok":true,"result":[]}`)
			return
		case strings.HasSuffix(r.URL.Path, "/getUpdates"):
			io.WriteString(w, `{"ok":true,"result":[{"update_id":1,"callback_query":{"id":"c","data":"`+data+`","message":{"chat":{"id":42}}}}]}`)
			return
		}
		io.WriteString(w, `{"ok":true,"result":{"message_id":1}}`)
	}))
	defer tg.Close()
	alert.TelegramAPI = tg.URL
	os.WriteFile(alert.Path(dir), []byte(`{"telegram":{"token":"T","chat":"42"},"extra":1}`), 0o600)

	capture(t, func() error { return approveCmd([]string{"on"}) })
	capture(t, func() error { _, err := hooks.Install(settings, exe); return err }) // a sync refreshing the async hooks
	b, _ := os.ReadFile(settings)
	if strings.Count(string(b), "approve-hook") != 1 || strings.Count(string(b), `hook PermissionRequest`) != 1 {
		t.Fatalf("both kinds of hook, once each:\n%s", b)
	}
	if c := read(t, alert.Path(dir)); c["approve"] != true || c["extra"] != 1.0 {
		t.Fatalf("channels.json: %v", c)
	}

	in := `{"hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"npm publish"},"cwd":"/home/me/web-app"}`
	var out bytes.Buffer
	awayPoll = 20 * time.Millisecond
	// At the computer the window asks; the hook only waits to see whether you leave.
	was := approveWait
	approveWait = 200 * time.Millisecond
	approveHook(strings.NewReader(in), &out)
	if out.Len() != 0 {
		t.Fatal("not away: no answer")
	}
	approveWait = was
	os.WriteFile(filepath.Join(dir, "away"), nil, 0o600)
	approveHook(strings.NewReader(in), &out)
	if strings.TrimSpace(out.String()) != `{"hookSpecificOutput":{"decision":{"behavior":"allow"},"hookEventName":"PermissionRequest"}}` {
		t.Fatalf("%q", out.String())
	}

	// At the computer with "approve here" on: the app's card answers (a stand-in app here).
	os.Remove(filepath.Join(dir, "away"))
	capture(t, func() error { return approveCmd([]string{"here", "on"}) })
	ln, _ := net.Listen("tcp", "127.0.0.1:0")
	defer ln.Close()
	os.WriteFile(filepath.Join(dir, "app.json"), []byte(fmt.Sprintf(`{"port":%d,"token":"tok"}`, ln.Addr().(*net.TCPAddr).Port)), 0o600)
	answers := []string{"deny", "terminal"}
	asked := make(chan string, 2)
	go func() {
		for _, a := range answers {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			line, _ := bufio.NewReader(conn).ReadString('\n')
			asked <- line
			fmt.Fprintf(conn, "{\"answer\":%q}\n", a)
			conn.Close()
		}
	}()
	out.Reset()
	approveHook(strings.NewReader(in), &out)
	if got := <-asked; !strings.Contains(got, `"token":"tok"`) || !strings.Contains(got, `"detail":"npm publish"`) || !strings.Contains(got, `"project":"web-app"`) {
		t.Fatalf("asked the app: %s", got)
	}
	if !strings.Contains(out.String(), `"behavior":"deny"`) || !strings.Contains(out.String(), "DeviceTally card") {
		t.Fatalf("card's Deny: %q", out.String())
	}
	out.Reset()
	approveHook(strings.NewReader(in), &out)
	if <-asked; out.Len() != 0 {
		t.Fatalf("Use the terminal: no answer, got %q", out.String())
	}
	ln.Close() // the app quit: at once, no answer
	start := time.Now()
	approveHook(strings.NewReader(in), &out)
	if out.Len() != 0 || time.Since(start) > time.Second {
		t.Fatal("app not running: no answer, at once")
	}
	// The card names the project the session is known by, not the subfolder the agent is in for
	// this one command.
	ln3, _ := net.Listen("tcp", "127.0.0.1:0")
	defer ln3.Close()
	os.WriteFile(filepath.Join(dir, "app.json"), []byte(fmt.Sprintf(`{"port":%d,"token":"tok"}`, ln3.Addr().(*net.TCPAddr).Port)), 0o600)
	named := make(chan string, 1)
	go func() {
		if conn, err := ln3.Accept(); err == nil {
			line, _ := bufio.NewReader(conn).ReadString('\n')
			named <- line
			fmt.Fprintln(conn, `{"answer":"terminal"}`)
			conn.Close()
		}
	}()
	activity.Record(activity.Dir(dir), activity.Hook{Event: "UserPromptSubmit", SessionID: "s9", Cwd: "/home/me/web-app"}, 1000)
	out.Reset()
	approveHook(strings.NewReader(`{"hook_event_name":"PermissionRequest","session_id":"s9","tool_name":"Bash","tool_input":{"command":"cargo test"},"cwd":"/home/me/web-app/app/src-tauri"}`), &out)
	if got := <-named; !strings.Contains(got, `"project":"web-app"`) {
		t.Fatalf("the card's project after a cd: %s", got)
	}
	// The request follows you. Away, so the phone is asked (it doesn't answer); then you're back:
	// the phone's wait ends and the card asks.
	ln2, _ := net.Listen("tcp", "127.0.0.1:0")
	defer ln2.Close()
	os.WriteFile(filepath.Join(dir, "app.json"), []byte(fmt.Sprintf(`{"port":%d,"token":"tok"}`, ln2.Addr().(*net.TCPAddr).Port)), 0o600)
	go func() {
		if conn, err := ln2.Accept(); err == nil {
			bufio.NewReader(conn).ReadString('\n')
			fmt.Fprintln(conn, `{"answer":"allow"}`)
			conn.Close()
		}
	}()
	silent.Store(true)
	os.WriteFile(filepath.Join(dir, "away"), nil, 0o600)
	time.AfterFunc(150*time.Millisecond, func() { os.Remove(filepath.Join(dir, "away")) })
	out.Reset()
	start = time.Now()
	approveHook(strings.NewReader(in), &out)
	if !strings.Contains(out.String(), `"behavior":"allow"`) || time.Since(start) < 150*time.Millisecond {
		t.Fatalf("away then back: the card answers after the phone was asked: %q", out.String())
	}
	// A hook installed by an older version (130 s in the settings) is refreshed by a sync's upkeep.
	b, _ = os.ReadFile(settings)
	os.WriteFile(settings, []byte(strings.Replace(string(b), fmt.Sprint(hooks.ApproveTimeout), "130", 1)), 0o600)
	hooks.RefreshApprove(settings, exe)
	if hooks.ApproveTimeoutIn(settings) != hooks.ApproveTimeout {
		t.Fatal("older approve hook brought up to date")
	}
	// The phone switch off: the hook stays for the card; both off: it goes.
	capture(t, func() error { return approveCmd([]string{"off"}) })
	if b, _ = os.ReadFile(settings); strings.Count(string(b), "approve-hook") != 1 {
		t.Fatalf("approve off, here still on, keeps the hook:\n%s", b)
	}
	capture(t, func() error { return approveCmd([]string{"here", "off"}) })

	capture(t, func() error { return approveCmd([]string{"off"}) })
	b, _ = os.ReadFile(settings)
	if strings.Contains(string(b), "approve-hook") || !hooks.UserHasOurs(settings) {
		t.Fatalf("approve off keeps the async hooks:\n%s", b)
	}
}

func TestAlertTextIsShort(t *testing.T) {
	for m, want := range map[alert.Message]string{
		{Event: "done", Project: "web-app", TookS: 1080, Prompt: "<ide_opened_file>x</ide_opened_file>fix the login", Computer: "mac"}: "✓ web-app · done in 18 min\nfix the login\nmac",
		{Event: "needs_you", Project: "mobile", WaitingS: 180, Computer: "mac"}:                                                        "! mobile needs you · waiting 3 min\nmac",
		{Event: "test", Computer: "mac"}: "DeviceTally test\nmac",
	} {
		if got := alertText(m); got != want {
			t.Errorf("%q, want %q", got, want)
		}
	}
	home(t)
	if err := alertCmd([]string{"send", "--event", "test"}); err == nil || !strings.Contains(err.Error(), "no alert channels") {
		t.Fatal(err)
	}
}

// fakeServer answers the approval endpoints with a key of its own.
func fakeServer(t *testing.T, pub ed25519.PublicKey, token *string) *httptest.Server {
	polls := 0
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/config":
			json.NewEncoder(w).Encode(map[string]any{"server_pubkey": base64.StdEncoding.EncodeToString(pub),
				"settings": []any{map[string]any{"scope": "device", "scope_id": "d1", "json": map[string]any{"require_approval": true}}}})
		case "/api/v1/requests":
			io.WriteString(w, `{"id":"r1"}`)
		case "/api/v1/requests/r1":
			if polls++; polls < 2 {
				io.WriteString(w, `{"status":"pending"}`)
				return
			}
			json.NewEncoder(w).Encode(map[string]string{"status": "approved", "token": *token})
		case "/api/v1/audit":
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(s.Close)
	return s
}

func sign(priv ed25519.PrivateKey, a approval) string {
	b, _ := json.Marshal(a)
	payload := base64.RawURLEncoding.EncodeToString(b)
	return payload + "." + base64.RawURLEncoding.EncodeToString(ed25519.Sign(priv, []byte(payload)))
}

func TestPauseNeedsTheAdminsSignedApproval(t *testing.T) {
	home(t)
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	exp := time.Now().Add(time.Hour).UnixMilli()
	token := sign(priv, approval{ID: "r1", Device: "d1", Action: "pause", Minutes: 30, Exp: exp})
	s := fakeServer(t, pub, &token)
	(&state.State{Server: s.URL, DeviceID: "d1", DeviceKey: "k"}).Save()

	if _, err := capture(t, func() error { return pauseCmd(nil) }); err == nil || !strings.Contains(err.Error(), "devicetally request pause") {
		t.Fatalf("refused without an approval: %v", err)
	}
	st, _ := state.Load()
	if _, err := gate(st, "uninstall", ""); err == nil {
		t.Fatal("uninstall is refused too")
	}
	requestPoll = time.Millisecond
	out, err := capture(t, func() error { return requestCmd([]string{"pause", "--minutes", "30", "--reason", "demo"}) })
	if err != nil || !strings.Contains(out, "Asked your admin") {
		t.Fatal(out, err)
	}
	st, _ = state.Load()
	if !st.Paused || st.PausedUntil < time.Now().Add(29*time.Minute).UnixMilli() || st.ServerPubkey == "" {
		t.Fatalf("paused for 30 minutes: %+v", st)
	}
	list, _ := audit.Read(state.Dir())
	if len(list) != 2 || list[0].Action != "request" || list[1].Action != "pause" || !strings.Contains(string(list[1].Detail), `"request":"r1"`) {
		t.Fatalf("audit: %+v", list)
	}

	// What a token must be: signed by the pinned key, for this computer and action, not expired.
	key := base64.StdEncoding.EncodeToString(pub)
	now := time.Now()
	if _, err := verifyToken(key, token, "d1", []string{"pause"}, now); err != nil {
		t.Fatal(err)
	}
	_, other, _ := ed25519.GenerateKey(rand.Reader)
	for name, tok := range map[string]string{
		"another computer": sign(priv, approval{ID: "r1", Device: "d2", Action: "pause", Exp: exp}),
		"another action":   sign(priv, approval{ID: "r1", Device: "d1", Action: "uninstall", Exp: exp}),
		"expired":          sign(priv, approval{ID: "r1", Device: "d1", Action: "pause", Exp: now.Add(-time.Minute).Unix()}),
		"another key":      sign(other, approval{ID: "r1", Device: "d1", Action: "pause", Exp: exp}),
		"edited payload":   base64.RawURLEncoding.EncodeToString([]byte(`{"id":"r1","device":"d1","action":"pause","exp":9999999999999}`)) + token[strings.Index(token, "."):],
	} {
		if _, err := verifyToken(key, tok, "d1", []string{"pause"}, now); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	// The server's key changing later is refused, even with a token that key signed.
	st.ServerPubkey = base64.StdEncoding.EncodeToString(other.Public().(ed25519.PublicKey))
	st.Save()
	if _, err := approvedBy(st, token, "pause"); err == nil || !strings.Contains(err.Error(), "key changed") {
		t.Fatal(err)
	}
}

func TestAuditCommandsAndUpload(t *testing.T) {
	home(t)
	if out, err := capture(t, func() error {
		return auditCmd([]string{"add", "--actor", "app", "--action", "alerts", "--detail", `{"project":"web-app"}`})
	}); err != nil || out != "1\n" {
		t.Fatal(out, err)
	}
	if _, err := capture(t, func() error { return auditCmd([]string{"add", "--actor", "me", "--action", "x"}) }); err == nil {
		t.Fatal("actor is one of user, admin, app, tracker")
	}
	out, err := capture(t, func() error { return auditCmd([]string{"--json"}) })
	if err != nil || !strings.Contains(out, `"verified":true`) || !strings.Contains(out, `"action":"alerts"`) {
		t.Fatal(out, err)
	}
	b, _ := os.ReadFile(audit.LogPath(state.Dir()))
	os.WriteFile(audit.LogPath(state.Dir()), bytes.Replace(b, []byte("web-app"), []byte("other"), 1), 0o600)
	if _, err := capture(t, func() error { return auditCmd([]string{"--verify"}) }); err == nil || !strings.Contains(err.Error(), "entry 1") {
		t.Fatal("an edited log fails --verify", err)
	}

	// Upload: an older server (404) is left alone; a newer one gets what it lacks.
	got := 0
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("authorization") != "Bearer k" {
			t.Error("device key")
		}
		var body struct {
			Pubkey  string        `json:"pubkey"`
			Entries []audit.Entry `json:"entries"`
		}
		json.NewDecoder(r.Body).Decode(&body)
		got = len(body.Entries)
		json.NewEncoder(w).Encode(map[string]int64{"last_seq": body.Entries[len(body.Entries)-1].Seq})
	}))
	defer s.Close()
	st := &state.State{Server: s.URL, DeviceKey: "k"}
	logAudit("user", "pause", nil)
	uploadAudit(client(st), st)
	if st.AuditSeq != 2 || got != 2 {
		t.Fatal(st.AuditSeq, got)
	}
	old := fakeServer(t, nil, new(string))
	st2 := &state.State{Server: old.URL, DeviceKey: "k"}
	uploadAudit(client(st2), st2)
	if st2.AuditSeq != 0 {
		t.Fatal("404: nothing marked as sent")
	}
}

func TestStaleAwayMarkerIsIgnored(t *testing.T) {
	p := filepath.Join(t.TempDir(), "away")
	if awayNow(p) {
		t.Fatal("no marker: not away")
	}
	os.WriteFile(p, nil, 0o600)
	if !awayNow(p) {
		t.Fatal("fresh marker: away")
	}
	old := time.Now().Add(-2 * time.Minute)
	os.Chtimes(p, old, old)
	if awayNow(p) {
		t.Fatal("a marker the app stopped refreshing must not send prompts to the phone")
	}
}
