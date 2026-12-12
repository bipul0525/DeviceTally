package main

// devicetally permissions: what Claude Code keeps asking permission for (logged by the
// PermissionRequest hook, as rules only), and one command to stop being asked. Local only.

import (
	"errors"
	"fmt"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"devicetally/agent/internal/permissions"
	"devicetally/agent/internal/state"
)

const permissionsUsage = "usage: devicetally permissions [--days N] [--json]\n       devicetally permissions allow|remove <rule> [--project <dir>] [--force]"

func permissionsCmd(args []string) error {
	if len(args) > 0 && (args[0] == "allow" || args[0] == "remove") {
		return permissionsChange(args[0], args[1:])
	}
	asJSON := hasFlag(&args, "--json")
	days := 7
	if len(args) == 2 && args[0] == "--days" {
		n, err := strconv.Atoi(args[1])
		if err != nil || n < 1 || n > 366 {
			return errors.New("--days takes a number from 1 to 366")
		}
		days, args = n, nil
	}
	if len(args) > 0 {
		return errors.New(permissionsUsage)
	}
	r := permissions.Summarize(permissions.Read(state.Dir()), days, time.Now(), permissions.Allowed(state.ClaudeDirs()))
	if asJSON {
		return printJSON(r)
	}
	suggest := 0
	for _, s := range r.Rules {
		if s.Suggest() {
			suggest++
		}
	}
	head := fmt.Sprintf("Asked %s in %s", plural(r.Asked, "time"), plural(days, "day"))
	if r.Asked == 1 {
		head = "Asked once in " + plural(days, "day")
	}
	if suggest > 0 {
		head += fmt.Sprintf("; %s would remove %d of them", plural(suggest, "rule"), r.WouldSave)
	}
	fmt.Println(bold(head))
	if r.Asked == 0 {
		fmt.Println(dim("Claude Code's permission prompts show here once it asks (the DeviceTally hooks log the rule each would need, nothing else)."))
		return nil
	}
	width := 0
	for i, s := range r.Rules {
		if i < 15 {
			width = max(width, len([]rune(s.Rule)))
		}
	}
	width = min(width, 44)
	first := ""
	for i, s := range r.Rules {
		if i == 15 {
			fmt.Println(dim(fmt.Sprintf("  and %d more", len(r.Rules)-15)))
			break
		}
		note := dim(strings.Join(s.Projects, ", "))
		switch {
		case s.Allowed:
			note = green("allowed") + "  " + note
		case s.Risky:
			note = red("risky: keep asking") + "  " + note
		case s.Suggest() && first == "":
			first = s.Rule
		}
		fmt.Printf("  %4d  %s  %s\n", s.Count, pad(short(s.Rule, width), width), note)
	}
	if first != "" {
		fmt.Println(dim("\nStop being asked: devicetally permissions allow '" + first + "' [--project <dir>]"))
	}
	return nil
}

// permissionsChange adds a rule to an allow list, or takes it out: the user's settings, or with
// --project a project's own settings.local.json (yours, not committed).
func permissionsChange(action string, args []string) error {
	var rule, project string
	force := false
	for i := 0; i < len(args); i++ {
		switch a := args[i]; {
		case a == "--force" && action == "allow":
			force = true
		case a == "--project" && i+1 < len(args):
			i++
			project = args[i]
		case rule == "" && !strings.HasPrefix(a, "--"):
			rule = strings.TrimSpace(a)
		default:
			return errors.New(permissionsUsage)
		}
	}
	tool, _, paren := strings.Cut(rule, "(")
	if tool == "" || strings.ContainsAny(tool, " )") || (paren && !strings.HasSuffix(rule, ")")) {
		return fmt.Errorf("%q isn't a permission rule: write Tool or Tool(specifier), e.g. 'Bash(npm test *)'", rule)
	}
	if action == "allow" && permissions.RiskyRule(rule) && !force {
		return fmt.Errorf("%s would also let through commands that should always ask (deleting, pushing, publishing…); add --force if you mean it", rule)
	}
	path, scope := filepath.Join(state.ClaudeDirs()[0], "settings.json"), "user"
	if project != "" {
		dir, err := filepath.Abs(project)
		if err != nil {
			return err
		}
		path, scope = filepath.Join(dir, ".claude", "settings.local.json"), filepath.Base(dir)
	}
	change, done := permissions.Allow, "Allowed %s: added to permissions.allow in %s (backup next to it).\n"
	if action == "remove" {
		change, done = permissions.Remove, "Removed %s from permissions.allow in %s (backup next to it).\n"
	}
	changed, err := change(path, rule)
	if err != nil {
		return err
	}
	switch {
	case !changed && action == "allow":
		fmt.Printf("%s is already allowed in %s. Nothing changed.\n", rule, path)
		return nil
	case !changed: // an error, so a script (the app's Undo) knows nothing was removed
		where := ""
		if project == "" {
			where = " (for a project's own rule add --project <dir>; `devicetally permissions --json` says where: allowed_in)"
		}
		return fmt.Errorf("%s isn't in permissions.allow in %s: nothing removed%s", rule, path, where)
	}
	logAudit("user", "permission_"+action, map[string]string{"rule": rule, "scope": scope})
	fmt.Printf(done, rule, path)
	return nil
}
