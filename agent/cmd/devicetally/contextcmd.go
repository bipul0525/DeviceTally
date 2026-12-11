package main

// devicetally context: what Claude Code and Codex load before you type. Read on this computer and
// shown only here (in the terminal and the app); nothing of it is uploaded.

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"devicetally/agent/internal/activity"
	"devicetally/agent/internal/agentctx"
	"devicetally/agent/internal/hooks"
	"devicetally/agent/internal/state"
)

func contextCmd(args []string) error {
	asJSON := hasFlag(&args, "--json")
	if len(args) > 0 {
		return errors.New("usage: devicetally context [--json]")
	}
	home, _ := os.UserHomeDir()
	r := agentctx.Scan(agentctx.Options{
		Home: home, ClaudeDirs: state.ClaudeDirs(), Account: state.AccountFile,
		Managed: filepath.Dir(hooks.ManagedPath()), CodexDir: filepath.Dir(codexConfig()),
		Projects: agentctx.Projects(activity.Dir(state.Dir()), state.ClaudeDirs()),
	})
	if asJSON {
		return printJSON(r)
	}
	width := 80 // of the terminal, when the shell says
	if n, err := strconv.Atoi(os.Getenv("COLUMNS")); err == nil && n >= 40 {
		width = n
	}
	fmt.Println(bold("What your agents load before you type") + dim("  · estimates, about 4 characters a token"))
	var most int64 = 1
	for _, s := range r.Scopes {
		most = max(most, s.StartupTokens)
	}
	for _, s := range r.Scopes {
		fmt.Printf("\n%s  %s  %s\n", bold(s.Name), "about "+tokens(s.StartupTokens)+" tokens in every session", paint("38;5;33", strings.TrimRight(bar(float64(s.StartupTokens)/float64(most), 12, false), " ")))
		fmt.Println("  " + dim(tilde(s.Dir, home)))
		var rows [][2]string
		for _, m := range s.Memory {
			rows = append(rows, [2]string{m.Name, "about " + tokens(m.Tokens) + " tokens" + imports(m.Imports)})
		}
		list(width, "Memory", rows)
		rows = nil
		for _, k := range s.Skills {
			rows = append(rows, [2]string{k.Name, k.Description})
		}
		list(width, "Skills", rows)
		rows = nil
		for _, a := range s.Agents {
			rows = append(rows, [2]string{a.Name, a.Description})
		}
		list(width, "Subagents", rows)
		rows = nil
		for _, c := range s.Commands {
			rows = append(rows, [2]string{"/" + c.Name, c.Description})
		}
		list(width, "Commands", rows)
		list(width, "MCP", servers(s.MCP))
		commands, ours := 0, 0
		for _, h := range s.Hooks {
			commands, ours = commands+h.Count, ours+h.Ours
		}
		if commands > 0 {
			fmt.Printf("  %s  %s\n", pad("Hooks", 9), fmt.Sprintf("%s on %s", plural(commands, "command"), plural(len(s.Hooks), "event"))+dim(fmt.Sprintf(" · %d DeviceTally's", ours)))
		}
		rows = nil
		for _, p := range s.Plugins {
			on := "on"
			if !p.Enabled {
				on = "off"
			}
			rows = append(rows, [2]string{p.Name, on + " · " + p.Marketplace})
		}
		list(width, "Plugins", rows)
	}
	if c := r.Codex; c.Dir != "" || len(c.Skills) > 0 {
		fmt.Printf("\n%s\n  %s\n", bold("Codex"), dim(tilde(c.Dir, home)))
		var rows [][2]string
		for _, m := range c.Memory {
			rows = append(rows, [2]string{m.Name, "about " + tokens(m.Tokens) + " tokens"})
		}
		list(width, "Memory", rows)
		rows = nil
		for _, k := range c.Skills {
			rows = append(rows, [2]string{k.Name, k.Description})
		}
		list(width, "Skills", rows)
		rows = nil
		for _, p := range c.Prompts {
			rows = append(rows, [2]string{"/" + p.Name, "about " + tokens((p.Bytes+2)/4) + " tokens"})
		}
		list(width, "Prompts", rows)
		list(width, "MCP", servers(c.MCP))
	}
	return nil
}

func servers(list []agentctx.MCP) (rows [][2]string) {
	for _, m := range list {
		rows = append(rows, [2]string{m.Name, strings.TrimSuffix(m.Transport+" · "+m.Target, " · ")})
	}
	return rows
}

func imports(list []string) string {
	if len(list) == 0 {
		return ""
	}
	return " · imports " + strings.Join(list, ", ")
}

// list prints a group of name + note rows under a label, 8 at most, each cut to the width.
func list(width int, label string, rows [][2]string) {
	names := 0
	for i, r := range rows {
		if i < 8 {
			names = max(names, len([]rune(r[0])))
		}
	}
	names = min(names, 28)
	for i, r := range rows {
		if i == 8 {
			fmt.Printf("  %s  %s\n", pad("", 9), dim(fmt.Sprintf("and %d more", len(rows)-8)))
			break
		}
		fmt.Printf("  %s  %s  %s\n", pad(label, 9), pad(short(r[0], names), names), dim(short(r[1], max(width-15-names, 10))))
		label = ""
	}
}

// tilde shortens a path under home to ~.
func tilde(path, home string) string {
	if rest, ok := strings.CutPrefix(path, home+string(filepath.Separator)); ok && home != "" {
		return "~" + string(filepath.Separator) + rest
	}
	return path
}
