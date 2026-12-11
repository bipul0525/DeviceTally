package main

// Approvals: when the server's settings for this computer have require_approval, pausing and
// uninstalling (which is also how the app disconnects) need the admin's approval, carried by a
// token the server signs. Without a server the person decides; either way it's audit-logged.

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"strings"
	"time"

	"devicetally/agent/internal/filter"
	"devicetally/agent/internal/local"
	"devicetally/agent/internal/netx"
	"devicetally/agent/internal/state"
	"devicetally/agent/internal/syncer"
)

// approval is a token's payload. exp is Unix ms (seconds are accepted too).
type approval struct {
	ID      string `json:"id"`
	Device  string `json:"device"`
	Action  string `json:"action"`
	Minutes int    `json:"minutes"`
	Exp     int64  `json:"exp"`
}

// verifyToken checks an approval token: base64url(JSON payload) + "." + base64url(signature).
//
// THE SIGNATURE IS Ed25519 OVER THE ASCII BYTES OF THE BASE64URL PAYLOAD SEGMENT, exactly as it
// appears in the token (the text before the "."), not over the decoded JSON. Base64url without
// padding is expected; padding is tolerated. pub is the server's public key (32 bytes, base64).
func verifyToken(pub, token, device string, actions []string, now time.Time) (*approval, error) {
	key, err := decodeB64(pub)
	if err != nil || len(key) != ed25519.PublicKeySize {
		return nil, errors.New("the server's signing key is not valid")
	}
	payload, sigText, ok := strings.Cut(strings.TrimSpace(token), ".")
	sig, err := decodeB64(sigText)
	if !ok || err != nil || !ed25519.Verify(ed25519.PublicKey(key), []byte(payload), sig) {
		return nil, errors.New("the approval token isn't signed by your server")
	}
	raw, err := decodeB64(payload)
	var a approval
	if err != nil || json.Unmarshal(raw, &a) != nil {
		return nil, errors.New("the approval token is damaged")
	}
	exp := a.Exp
	if exp < 1e12 {
		exp *= 1000
	}
	switch {
	case a.Device != device:
		return nil, errors.New("the approval is for another computer")
	case !contains(actions, a.Action):
		return nil, fmt.Errorf("the approval is for %q, not %s", a.Action, actions[0])
	case now.UnixMilli() > exp:
		return nil, errors.New("the approval has expired: ask again with `devicetally request`")
	}
	return &a, nil
}

func decodeB64(s string) ([]byte, error) {
	s = strings.TrimRight(s, "=")
	if b, err := base64.RawURLEncoding.DecodeString(s); err == nil {
		return b, nil
	}
	return base64.RawStdEncoding.DecodeString(s)
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// serverConfig fetches the server's config for this computer, remembering whether it needs
// approvals and pinning the server's signing key the first time it's seen.
func serverConfig(st *state.State) (*syncer.Config, error) {
	c := client(st)
	c.HTTP = netx.Client(10 * time.Second)
	cfg, err := c.Config()
	if err != nil {
		return nil, err
	}
	noteConfig(st, cfg)
	return cfg, st.Save()
}

func noteConfig(st *state.State, cfg *syncer.Config) {
	st.RequireApproval = filter.Resolve(cfg.Settings, "", st.DeviceID, "").RequireApproval
	if st.ServerPubkey == "" {
		st.ServerPubkey = cfg.ServerPubkey
	}
	// Which Claude account is signed in, and whether the admin approved it (else nothing of it is sent).
	st.AccountUUID, st.AccountEmail, st.AccountStatus = "", "", ""
	for _, d := range state.ClaudeDirs() {
		if a := syncer.CurrentAccount(d); a != nil {
			st.AccountUUID, st.AccountEmail, st.AccountStatus = a.UUID, a.Email, "pending"
			for _, known := range cfg.Accounts {
				if known.UUID == a.UUID {
					st.AccountStatus = known.Status
				}
			}
			break
		}
	}
}

// approvalNeeded says whether this computer must ask its admin first. When the server can't be
// reached, the last answer it gave holds; a key the server no longer accepts (the computer was
// disconnected there) needs nothing more.
func approvalNeeded(st *state.State) bool {
	if local.On() || st.DeviceKey == "" {
		return false
	}
	if _, err := serverConfig(st); err != nil {
		var se *syncer.StatusError
		if errors.As(err, &se) && (se.Code == 401 || se.Code == 403) {
			return false
		}
	}
	return st.RequireApproval
}

// approvedBy verifies a token against the pinned server key (a changed key is refused).
func approvedBy(st *state.State, token string, actions ...string) (*approval, error) {
	if st.DeviceKey == "" {
		return nil, errors.New("not connected to a server, so there is no approval to check")
	}
	if cfg, err := serverConfig(st); err == nil && cfg.ServerPubkey != "" && cfg.ServerPubkey != st.ServerPubkey {
		return nil, errors.New("the server's signing key changed since this computer first saw it; refusing the approval (reconnect with `devicetally enroll` if the server was rebuilt)")
	}
	if st.ServerPubkey == "" {
		return nil, errors.New("the server has no signing key for approvals (update the server)")
	}
	return verifyToken(st.ServerPubkey, token, st.DeviceID, actions, time.Now())
}

// tokenFlag reads `--token T` for pause and uninstall.
func tokenFlag(name string, args []string) (string, error) {
	fs := flag.NewFlagSet(name, flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	token := fs.String("token", "", "")
	if err := fs.Parse(args); err != nil || fs.NArg() > 0 {
		return "", fmt.Errorf("usage: devicetally %s [--token TOKEN]", name)
	}
	return *token, nil
}

// gate returns the approval for action (nil when none is needed) or why it can't go ahead.
func gate(st *state.State, action, token string) (*approval, error) {
	if token != "" {
		actions := []string{action}
		if action == "uninstall" {
			actions = append(actions, "disconnect") // the app disconnects by uninstalling
		}
		return approvedBy(st, token, actions...)
	}
	if approvalNeeded(st) {
		return nil, fmt.Errorf("this computer needs your admin's approval to %s: run `devicetally request %s [--reason TEXT]`", action, action)
	}
	return nil, nil
}

func pauseCmd(args []string) error {
	token, err := tokenFlag("pause", args)
	if err != nil {
		return err
	}
	st, err := state.Load()
	if err != nil {
		return err
	}
	a, err := gate(st, "pause", token)
	if err != nil {
		return err
	}
	return setPaused(true, a, "user")
}

func uninstallCmd(args []string) error {
	token, err := tokenFlag("uninstall", args)
	if err != nil {
		return err
	}
	st, err := state.Load()
	if err != nil {
		return err
	}
	a, err := gate(st, "uninstall", token)
	if err != nil {
		return err
	}
	return uninstall(a)
}

// requestPoll is how often the server is asked for the answer, and requestWait for how long.
var requestPoll, requestWait = 3 * time.Second, 10 * time.Minute

// requestCmd is `devicetally request pause|uninstall|disconnect [--minutes N] [--reason TEXT]`.
func requestCmd(args []string) error {
	if len(args) == 0 || !contains([]string{"pause", "uninstall", "disconnect"}, args[0]) {
		return fmt.Errorf("usage: devicetally request pause|uninstall|disconnect [--minutes N] [--reason TEXT]")
	}
	action := args[0]
	fs := flag.NewFlagSet("request", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	minutes := fs.Int("minutes", 0, "")
	reason := fs.String("reason", "", "")
	if err := fs.Parse(args[1:]); err != nil {
		return err
	}
	st, err := state.Load()
	if err != nil {
		return err
	}
	if local.On() || st.DeviceKey == "" {
		return fmt.Errorf("no server to ask: on this computer only, run `devicetally %s` yourself", map[string]string{"pause": "pause", "uninstall": "uninstall", "disconnect": "uninstall"}[action])
	}
	c := client(st)
	id, err := c.Request(action, *minutes, *reason)
	if err != nil {
		return err
	}
	logAudit("user", "request", map[string]any{"request": id, "action": action, "minutes": *minutes, "reason": *reason})
	fmt.Printf("Asked your admin to approve: %s. Waiting for the answer (Ctrl-C stops waiting; the request stays open)…\n", action)
	for start := time.Now(); time.Since(start) < requestWait; time.Sleep(requestPoll) {
		status, token, err := c.RequestStatus(id)
		if err != nil {
			continue // a network hiccup: ask again
		}
		switch status {
		case "approved":
			a, err := approvedBy(st, token, action)
			if err != nil {
				return err
			}
			fmt.Println(green("✓") + " Approved.")
			if action == "pause" {
				return setPaused(true, a, "user")
			}
			return uninstall(a)
		case "denied":
			logAudit("tracker", "request_denied", map[string]any{"request": id, "action": action})
			return fmt.Errorf("your admin said no")
		case "expired":
			return fmt.Errorf("the request expired without an answer; ask again")
		}
	}
	return fmt.Errorf("no answer yet; the request stays open in the DeviceTally app (Devices). Ask again later")
}

// detail is what an action's audit entry records about its approval (nil: none was needed).
func (a *approval) detail() any {
	if a == nil {
		return nil
	}
	return map[string]any{"request": a.ID, "minutes": a.Minutes}
}
