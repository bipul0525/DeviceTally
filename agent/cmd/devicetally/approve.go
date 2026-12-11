package main

// Approve from the phone (opt-in): one blocking PermissionRequest hook that, only while the person
// is away, asks their phone and answers Claude Code with Allow or Deny. Everything else about the
// hooks stays async and never blocks Claude Code.

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"devicetally/agent/internal/alert"
	"devicetally/agent/internal/hooks"
	"devicetally/agent/internal/state"
)

func approveCmd(args []string) error {
	if len(args) != 1 || (args[0] != "on" && args[0] != "off") {
		return fmt.Errorf("usage: devicetally approve on|off")
	}
	on := args[0] == "on"
	exe := hookExe()
	for _, d := range state.ClaudeDirs() {
		var err error
		if on {
			_, err = hooks.InstallApprove(settingsPath(d), exe)
		} else {
			_, err = hooks.UninstallApprove(settingsPath(d))
		}
		if err != nil {
			return err
		}
	}
	// channels.json belongs to the app: change only "approve", keep everything else as it is.
	c := map[string]any{}
	if b, err := os.ReadFile(alert.Path(state.Dir())); err == nil {
		json.Unmarshal(b, &c)
	}
	c["approve"] = on
	if err := state.WriteJSON(alert.Path(state.Dir()), c); err != nil {
		return err
	}
	logAudit("user", "approve_"+args[0], nil)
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
// prints nothing, so the terminal asks as usual, unless the person is away, phone approvals are on
// and the phone answered in time.
func approveHook(in io.Reader, out io.Writer) {
	defer func() { recover() }()
	if !awayNow(filepath.Join(state.Dir(), "away")) {
		return
	}
	c := alert.Load(state.Dir())
	if !c.Approve || !c.CanAsk() {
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
	text := fmt.Sprintf("? %s · Claude wants to use %s\n%s\n%s", project, req.ToolName, describeInput(req.ToolInput), host)
	ctx, cancel := context.WithTimeout(context.Background(), approveWait)
	defer cancel()
	allow, ok := alert.Ask(ctx, c, text)
	if !ok {
		return
	}
	decision := map[string]any{"behavior": "deny", "message": "Denied from the phone (DeviceTally)"}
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
