package main

// `devicetally statusline`: Claude Code's statusline command. It saves the plan limits Claude Code
// passes it (limits.json) and prints the person's own statusline, or a short one of its own.
// It runs on every statusline refresh, so it stays local and quick: no network.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"devicetally/agent/internal/hooks"
	"devicetally/agent/internal/state"
)

type limitWindow struct {
	Used     float64 `json:"used"`
	ResetsAt int64   `json:"resets_at,omitempty"`
}

type limitsFile struct {
	At       int64        `json:"at"`
	FiveHour *limitWindow `json:"five_hour,omitempty"`
	SevenDay *limitWindow `json:"seven_day,omitempty"`
}

func limitsPath() string             { return filepath.Join(state.Dir(), "limits.json") }
func statusPreviousPath() string     { return filepath.Join(state.Dir(), "statusline-previous.json") }
func settingsPath(dir string) string { return filepath.Join(dir, "settings.json") }

func statuslineCmd(args []string) error {
	if len(args) == 0 {
		statusline(os.Stdin, os.Stdout, time.Now())
		return nil
	}
	switch args[0] {
	case "on":
		return statuslineOn()
	case "off":
		return statuslineOff()
	}
	return fmt.Errorf("usage: devicetally statusline [on|off]")
}

// statusline reads Claude Code's statusline JSON (code.claude.com/docs/en/statusline).
func statusline(in io.Reader, out io.Writer, now time.Time) {
	b, _ := io.ReadAll(io.LimitReader(in, 4<<20))
	type window struct {
		Used     *float64        `json:"used_percentage"`
		ResetsAt json.RawMessage `json:"resets_at"`
	}
	var s struct {
		Model struct {
			DisplayName string `json:"display_name"`
		} `json:"model"`
		TranscriptPath string `json:"transcript_path"`
		RateLimits     struct {
			FiveHour *window `json:"five_hour"`
			SevenDay *window `json:"seven_day"`
		} `json:"rate_limits"`
	}
	json.Unmarshal(b, &s)
	conv := func(w *window) *limitWindow {
		if w == nil || w.Used == nil {
			return nil
		}
		return &limitWindow{Used: *w.Used, ResetsAt: epochMs(w.ResetsAt)}
	}
	l := limitsFile{At: now.UnixMilli(), FiveHour: conv(s.RateLimits.FiveHour), SevenDay: conv(s.RateLimits.SevenDay)}
	if l.FiveHour != nil || l.SevenDay != nil {
		state.WriteJSON(limitsPath(), l)
	}
	if prev := previousStatusLine(settingsPath(claudeDirOf(s.TranscriptPath))); prev != "" {
		if o, err := runShell(prev, b); err == nil || len(o) > 0 {
			out.Write(o)
			return
		}
	}
	parts := []string{}
	if s.Model.DisplayName != "" {
		parts = append(parts, s.Model.DisplayName)
	}
	for _, w := range []struct {
		name string
		w    *limitWindow
	}{{"5h", l.FiveHour}, {"7d", l.SevenDay}} {
		if w.w != nil {
			parts = append(parts, fmt.Sprintf("%s %d%%", w.name, int(math.Round(w.w.Used))))
		}
	}
	if len(parts) == 0 {
		parts = []string{"DeviceTally"}
	}
	fmt.Fprintln(out, strings.Join(parts, " · "))
}

// epochMs reads a time as Claude Code gives it (Unix seconds; also ms or an ISO string) in ms.
func epochMs(raw json.RawMessage) int64 {
	var v any
	if json.Unmarshal(raw, &v) != nil {
		return 0
	}
	switch t := v.(type) {
	case float64:
		if t > 1e12 {
			return int64(t)
		}
		return int64(t * 1000)
	case string:
		if f, err := strconv.ParseFloat(t, 64); err == nil {
			return epochMs(json.RawMessage(strconv.FormatFloat(f, 'f', -1, 64)))
		}
		if tm, err := time.Parse(time.RFC3339, t); err == nil {
			return tm.UnixMilli()
		}
	}
	return 0
}

// previousStatusLine is the person's own statusline command for a settings file, if any.
func previousStatusLine(settings string) string {
	prev := map[string]map[string]any{}
	if b, err := os.ReadFile(statusPreviousPath()); err == nil {
		json.Unmarshal(b, &prev)
	}
	p, ok := prev[settings]
	if !ok && len(prev) == 1 {
		for _, v := range prev {
			p = v
		}
	}
	if c, _ := p["command"].(string); c != "" && (p["type"] == nil || p["type"] == "command") {
		return c
	}
	return ""
}

// runShell runs a command line the way Claude Code runs statusline commands, with input on stdin.
func runShell(command string, input []byte) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var cmd *exec.Cmd
	if runtime.GOOS != "windows" {
		cmd = exec.CommandContext(ctx, "sh", "-c", command)
	} else if bash, err := exec.LookPath("bash"); err == nil {
		cmd = exec.CommandContext(ctx, bash, "-c", command)
	} else {
		cmd = exec.CommandContext(ctx, "cmd", "/C", command)
	}
	cmd.Stdin = bytes.NewReader(input)
	return cmd.Output()
}

// hookExe is the command Claude Code should run: the installed copy, else this binary.
func hookExe() string {
	if p := installedPath(); fileExists(p) {
		return p
	}
	exe, _ := os.Executable()
	return exe
}

// restoreStatusLines puts back each settings file's own statusline (or none) where DeviceTally's is.
func restoreStatusLines() error {
	prev := map[string]map[string]any{}
	if b, err := os.ReadFile(statusPreviousPath()); err == nil {
		json.Unmarshal(b, &prev)
	}
	for _, d := range state.ClaudeDirs() {
		p := settingsPath(d)
		if _, err := hooks.RestoreStatusLine(p, prev[p]); err != nil {
			return err
		}
	}
	os.Remove(statusPreviousPath())
	return nil
}

func statuslineOn() error {
	prev := map[string]map[string]any{}
	if b, err := os.ReadFile(statusPreviousPath()); err == nil {
		json.Unmarshal(b, &prev)
	}
	exe := hookExe()
	for _, d := range state.ClaudeDirs() {
		p := settingsPath(d)
		old, wasOurs, err := hooks.SetStatusLine(p, exe)
		if err != nil {
			return err
		}
		if !wasOurs {
			if old != nil {
				prev[p] = old
			} else {
				delete(prev, p)
			}
		}
	}
	if err := state.WriteJSON(statusPreviousPath(), prev); err != nil {
		return err
	}
	logAudit("user", "statusline_on", nil)
	fmt.Println("Statusline on: DeviceTally now sees Claude Code's plan limits. Your own statusline still shows.")
	return nil
}

func statuslineOff() error {
	if err := restoreStatusLines(); err != nil {
		return err
	}
	os.Remove(filepath.Join(state.Dir(), "limits.json")) // no stale limits once the feed is off
	logAudit("user", "statusline_off", nil)
	fmt.Println("Statusline off: Claude Code's statusline is back as it was.")
	return nil
}
