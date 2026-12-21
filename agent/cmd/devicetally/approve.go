package main

// Approve without going to the terminal (opt-in): one blocking PermissionRequest hook that asks
// the person where they are, and answers Claude Code with Allow or Deny. At the computer: a card
// from the DeviceTally app (approve here). Away: their phone (approve). Everything else about the
// hooks stays async and never blocks Claude Code.

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"time"

	"devicetally/agent/internal/alert"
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
	// channels.json belongs to the app: change only this switch, keep everything else as it is.
	c := map[string]any{}
	if b, err := os.ReadFile(alert.Path(state.Dir())); err == nil {
		json.Unmarshal(b, &c)
	}
	c[key] = on
	if err := state.WriteJSON(alert.Path(state.Dir()), c); err != nil {
		return err
	}
	// One hook serves both switches: it stays while either is on.
	exe := hookExe()
	for _, d := range state.ClaudeDirs() {
		var err error
		if c["approve"] == true || c["approve_here"] == true {
			_, err = hooks.InstallApprove(settingsPath(d), exe)
		} else {
			_, err = hooks.UninstallApprove(settingsPath(d))
		}
		if err != nil {
			return err
		}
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

// approveWait is how long the phone has to answer (the hook's timeout is 130 s).
var approveWait = 120 * time.Second

// awayNow: the app rewrites the away marker every 10 s while you're away; an older one is left
// from an app that quit meanwhile, and you may well be back at the terminal.
func awayNow(marker string) bool {
	fi, err := os.Stat(marker)
	return err == nil && time.Since(fi.ModTime()) < time.Minute
}

// approveHook answers a PermissionRequest (code.claude.com/docs/en/hooks#permissionrequest). It
// prints nothing, so the terminal asks as usual, unless someone answered in time: on the app's card
// (at the computer, approve here on) or on the phone (away, phone approvals on).
func approveHook(in io.Reader, out io.Writer) {
	defer func() { recover() }()
	away := awayNow(filepath.Join(state.Dir(), "away"))
	c := alert.Load(state.Dir())
	here := c.ApproveHere && !away
	if !here && !(away && c.Approve && c.CanAsk()) {
		return
	}
	var req struct {
		ToolName  string          `json:"tool_name"`
		ToolInput json.RawMessage `json:"tool_input"`
		Cwd       string          `json:"cwd"`
	}
	b, _ := io.ReadAll(io.LimitReader(in, 4<<20))
	if json.Unmarshal(b, &req) != nil || req.ToolName == "" || req.ToolName == "AskUserQuestion" {
		return // a question needs answers typed in, not a button
	}
	host, _ := os.Hostname()
	project := filepath.Base(req.Cwd)
	if req.Cwd == "" {
		project = "Claude Code"
	}
	ctx, cancel := context.WithTimeout(context.Background(), approveWait)
	defer cancel()
	var allow, ok bool
	from := "the phone"
	if here {
		from = "the DeviceTally card"
		allow, ok = askApp(ctx, state.Dir(), project, req.ToolName, describeInput(req.ToolInput))
	} else {
		allow, ok = alert.Ask(ctx, c, fmt.Sprintf("? %s · Claude wants to use %s\n%s\n%s", project, req.ToolName, describeInput(req.ToolInput), host))
	}
	if !ok {
		return
	}
	decision := map[string]any{"behavior": "deny", "message": "Denied from " + from + " (DeviceTally)"}
	if allow {
		decision = map[string]any{"behavior": "allow"}
		if req.ToolName == "ExitPlanMode" && len(req.ToolInput) > 0 {
			decision["updatedInput"] = req.ToolInput // this tool's allow needs its input back
		}
	}
	json.NewEncoder(out).Encode(map[string]any{"hookSpecificOutput": map[string]any{"hookEventName": "PermissionRequest", "decision": decision}})
}

// describeInput is the part of a tool call a person decides on: the command, file or address.
func describeInput(raw json.RawMessage) string {
	var in map[string]any
	json.Unmarshal(raw, &in)
	for _, k := range []string{"command", "file_path", "notebook_path", "url", "pattern", "path"} {
		if s, ok := in[k].(string); ok && s != "" {
			return short(s, 300)
		}
	}
	return short(string(raw), 300)
}

// askApp asks the DeviceTally app on this computer, which shows a card with Allow and Deny. The app
// listens on this computer only and names its port and a token for this run in app.json. answered
// is false when the app isn't running, on "Use the terminal", on timeout or on any error: the
// terminal asks as usual. Closing the connection (this process ending, as when the terminal was
// answered first) takes the card away.
func askApp(ctx context.Context, dir, project, tool, detail string) (allow, answered bool) {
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
	if dl, ok := ctx.Deadline(); ok {
		conn.SetDeadline(dl)
	}
	if json.NewEncoder(conn).Encode(map[string]string{"token": app.Token, "project": project, "tool": tool, "detail": detail}) != nil {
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
