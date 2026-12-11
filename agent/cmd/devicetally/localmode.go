package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"

	"devicetally/agent/internal/hooks"
	"devicetally/agent/internal/local"
	"devicetally/agent/internal/schedule"
	"devicetally/agent/internal/spawn"
	"devicetally/agent/internal/state"
	"devicetally/agent/internal/tools"
)

// localSetup is "Just this computer": installs the tracker and Claude Code's hooks (for agent
// status) with no server. Usage is counted on this computer; nothing is uploaded.
//
// keep (--keep-connection, from the one-line installs): on a computer joined to a server, only update
// the tracker and put it on PATH, keeping the connection. Without it, `local` switches to this
// computer only, as the app's "Just this computer" does.
func localSetup(keep bool) error {
	exe, err := install()
	if err != nil {
		return err
	}
	if st, err := state.Load(); keep && err == nil && st.DeviceKey != "" && !local.On() {
		onPath(exe)
		fmt.Printf("✓ DeviceTally is already set up here, connected to %s. Type devicetally in a new terminal.\n", st.Server)
		return nil
	}
	if err := os.WriteFile(local.Marker(), []byte("DeviceTally runs without a server on this computer.\n"), 0o600); err != nil {
		return err
	}
	for _, d := range state.ClaudeDirs() {
		if _, err := hooks.Install(filepath.Join(d, "settings.json"), exe); err != nil {
			return err
		}
	}
	hooks.InstallCodex(codexConfig(), exe)
	schedule.Remove()             // was joined: its 5-minute check-in has nothing to do now
	spawn.Detached("local-tools") // other AI tools' history, in the background
	fmt.Println("✓ DeviceTally is set up on this computer. Monitoring is on.")
	if where := onPath(exe); where != "" {
		fmt.Println("  Type devicetally in a new terminal to see today at a glance.")
	} else {
		fmt.Println("  Run it as " + exe + " (no folder on your PATH could hold a link).")
	}
	return nil
}

func toolsCache() string { return filepath.Join(state.Dir(), "local-tools.json") }

// localTools refreshes other AI tools' daily totals (tokscale, downloaded from npm and checked
// against its pinned fingerprint). Run in the background; usage reads the saved result.
func localTools() error {
	seen := tools.Detect()
	out := local.ToolDays{}
	if len(seen) > 0 {
		bin, err := tools.Ensure("")
		if err != nil {
			return err
		}
		days, err := tools.Daily(bin, seen, "")
		if err != nil {
			return err
		}
		for _, d := range days {
			for _, r := range d.Rows {
				if out[d.Day] == nil {
					out[d.Day] = map[string]map[string]int64{}
				}
				if out[d.Day][r.Tool] == nil {
					out[d.Day][r.Tool] = map[string]int64{}
				}
				out[d.Day][r.Tool][r.Model] += r.In + r.Out + r.CacheRead + r.CacheWrite
			}
		}
	}
	b, _ := json.Marshal(out)
	tmp := toolsCache() + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, toolsCache())
}

// usageCmd prints this computer's usage over the last days (default 30) for people, or as JSON with
// --json (the server's /overview). `usage summary <1|7|30>` is always JSON (the server's /summary):
// the app reads both. Other tools come from the last background refresh.
func usageCmd(args []string) error {
	asJSON := hasFlag(&args, "--json")
	summary := len(args) > 0 && args[0] == "summary"
	if summary {
		args = args[1:]
	}
	days := 30
	if len(args) > 0 {
		n, err := strconv.Atoi(args[0])
		if err != nil || n < 1 || n > 3660 {
			return fmt.Errorf("usage: devicetally usage [days] [--json] (days from 1 to 3660)")
		}
		days = n
	}
	o := localUsage(days)
	switch {
	case summary:
		return printJSON(local.Summary(o))
	case asJSON:
		return printJSON(o)
	}
	usageHuman(o, days)
	return nil
}
