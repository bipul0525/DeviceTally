// Package hooks adds DeviceTally's hooks to a Claude settings.json and removes them again.
// It merges with existing settings, never overwrites them, and backs the file up first.
package hooks

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Notification and PermissionRequest tell the app when Claude Code is waiting for you (menu-bar
// status dot; the VS Code extension sends only PermissionRequest); SessionEnd clears a session
// closed mid-task.
var Events = []string{"SessionStart", "UserPromptSubmit", "Stop", "Notification", "PermissionRequest", "SessionEnd"}

const marker = "devicetally"

// Command is the hook command for one event. The path is quoted for spaces (and Windows).
func Command(exe, event string) string { return fmt.Sprintf(`"%s" hook %s`, exe, event) }

// ApproveCommand is the one blocking PermissionRequest hook (approve from the phone). It has no
// " hook " in it, so installing or removing the async hooks leaves it alone, and the other way round.
func ApproveCommand(exe string) string { return fmt.Sprintf(`"%s" approve-hook`, exe) }

func command(h any) string {
	m, _ := h.(map[string]any)
	cmd, _ := m["command"].(string)
	return cmd
}

func ours(h any) bool {
	cmd := command(h)
	return strings.Contains(cmd, marker) && strings.Contains(cmd, " hook ")
}

func oursApprove(h any) bool {
	cmd := command(h)
	return strings.Contains(cmd, marker) && strings.HasSuffix(cmd, " approve-hook")
}

// Load reads a Claude settings file (empty when missing) and its original bytes, for Save's backup.
func Load(path string) (map[string]any, []byte, error) {
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return map[string]any{}, nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	s := map[string]any{}
	if len(strings.TrimSpace(string(b))) > 0 {
		if err := json.Unmarshal(b, &s); err != nil { // also anything but an object: a list, a string
			return nil, nil, fmt.Errorf("%s is not a JSON object, not touching it: %w", path, err)
		}
	}
	if s == nil {
		s = map[string]any{} // null: read as empty, never a nil map to write into
	}
	return s, b, nil
}

// Save writes the settings atomically, backing up the original next to it first.
func Save(path string, s map[string]any, original []byte) error {
	if original != nil {
		backup := fmt.Sprintf("%s.devicetally-backup-%s", path, time.Now().Format("20060102-150405"))
		if err := os.WriteFile(backup, original, 0o600); err != nil {
			return err
		}
	}
	b, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	tmp := path + ".devicetally-tmp"
	if err := os.WriteFile(tmp, append(b, '\n'), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

// strip removes the hook entries match picks, dropping matcher groups and events left empty.
func strip(s map[string]any, match func(any) bool) (changed bool) {
	hooks, _ := s["hooks"].(map[string]any)
	for ev, v := range hooks {
		groups, _ := v.([]any)
		var keep []any
		for _, g := range groups {
			gm, _ := g.(map[string]any)
			list, _ := gm["hooks"].([]any)
			var kept []any
			for _, h := range list {
				if match(h) {
					changed = true
				} else {
					kept = append(kept, h)
				}
			}
			if len(kept) > 0 {
				gm["hooks"] = kept
				keep = append(keep, gm)
			} else if len(list) == 0 {
				keep = append(keep, g) // not ours, leave untouched
			}
		}
		if len(keep) == 0 {
			delete(hooks, ev)
		} else {
			hooks[ev] = keep
		}
	}
	if hooks != nil && len(hooks) == 0 {
		delete(s, "hooks")
	}
	return changed
}

// Install adds (or refreshes) our hooks. Returns false if they were already exactly in place.
func Install(path, exe string) (bool, error) {
	s, original, err := Load(path)
	if err != nil {
		return false, err
	}
	before, _ := json.Marshal(s)
	strip(s, ours)
	hooks, _ := s["hooks"].(map[string]any)
	if hooks == nil {
		hooks = map[string]any{}
		s["hooks"] = hooks
	}
	for _, ev := range Events {
		groups, _ := hooks[ev].([]any)
		hooks[ev] = append(groups, map[string]any{
			"hooks": []any{map[string]any{"type": "command", "command": Command(exe, ev), "async": true, "timeout": 10}},
		})
	}
	after, _ := json.Marshal(s)
	if string(before) == string(after) {
		return false, nil
	}
	return true, Save(path, s, original)
}

// Uninstall removes the async hooks (not the approve hook: see UninstallApprove).
func Uninstall(path string) (bool, error) { return remove(path, ours) }

// UninstallApprove removes the blocking approve-from-the-phone hook.
func UninstallApprove(path string) (bool, error) { return remove(path, oursApprove) }

func remove(path string, match func(any) bool) (bool, error) {
	s, original, err := Load(path)
	if err != nil || original == nil {
		return false, err
	}
	if !strip(s, match) {
		return false, nil
	}
	return true, Save(path, s, original)
}

// ApproveTimeout is how long (seconds) Claude Code lets the approve hook run: the hook holds a
// request for an answer on the card or the phone for a little less (see approveWait). Half a day:
// the window asks at the same time, so nobody waits for the hook, and you may be away for long.
const ApproveTimeout = 43210

func timeoutOf(h any) int {
	switch t := asMap(h)["timeout"].(type) {
	case float64:
		return int(t)
	case int:
		return t
	}
	return 0
}

// ApproveTimeoutIn is the approve hook's timeout in a settings file (0: not installed there). One
// installed by an older version has a shorter one, which the hook keeps to until it is refreshed.
func ApproveTimeoutIn(path string) int {
	s, _, err := Load(path)
	if err != nil {
		return 0
	}
	for _, g := range asList(asMap(s["hooks"])["PermissionRequest"]) {
		for _, h := range asList(asMap(g)["hooks"]) {
			if oursApprove(h) {
				return max(timeoutOf(h), 1)
			}
		}
	}
	return 0
}

// RefreshApprove brings an installed approve hook up to date (its command and timeout); nothing
// where it isn't installed.
func RefreshApprove(path, exe string) {
	if ApproveTimeoutIn(path) > 0 {
		InstallApprove(path, exe)
	}
}

// InstallApprove adds the one blocking PermissionRequest hook (not async: Claude Code waits for its
// answer, up to ApproveTimeout).
func InstallApprove(path, exe string) (bool, error) {
	s, original, err := Load(path)
	if err != nil {
		return false, err
	}
	// Already there (one entry, this command and timeout): leave it where it is.
	var found []any
	for _, g := range asList(asMap(s["hooks"])["PermissionRequest"]) {
		for _, h := range asList(asMap(g)["hooks"]) {
			if oursApprove(h) {
				found = append(found, h)
			}
		}
	}
	if len(found) == 1 && command(found[0]) == ApproveCommand(exe) && timeoutOf(found[0]) == ApproveTimeout {
		return false, nil
	}
	strip(s, oursApprove)
	hooks, _ := s["hooks"].(map[string]any)
	if hooks == nil {
		hooks = map[string]any{}
		s["hooks"] = hooks
	}
	groups, _ := hooks["PermissionRequest"].([]any)
	hooks["PermissionRequest"] = append(groups, map[string]any{
		"hooks": []any{map[string]any{"type": "command", "command": ApproveCommand(exe), "timeout": ApproveTimeout}},
	})
	return true, Save(path, s, original)
}

// The two Stop hooks that give a session its next task from outside its window. GiveCommand hands
// over what waits when a turn ends, and is done at once when nothing does. ReplyCommand waits in the
// background beside a session that has stopped, and wakes it when something comes.
func GiveCommand(exe string) string  { return fmt.Sprintf(`"%s" reply-give`, exe) }
func ReplyCommand(exe string) string { return fmt.Sprintf(`"%s" reply-hook`, exe) }

func oursReply(h any) bool {
	cmd := command(h)
	return strings.Contains(cmd, marker) && (strings.HasSuffix(cmd, " reply-hook") || strings.HasSuffix(cmd, " reply-give"))
}

// ReplyTimeout is how long (seconds) Claude Code lets the reply hook wait: half a day.
const ReplyTimeout = 43200

// InstallReply adds both. Claude Code waits for the first, a few milliseconds; the second runs in
// the background and wakes it when it ends with code 2.
func InstallReply(path, exe string) (bool, error) {
	s, original, err := Load(path)
	if err != nil {
		return false, err
	}
	var found []any
	for _, g := range asList(asMap(s["hooks"])["Stop"]) {
		for _, h := range asList(asMap(g)["hooks"]) {
			if oursReply(h) {
				found = append(found, h)
			}
		}
	}
	if len(found) == 2 && command(found[0]) == GiveCommand(exe) && command(found[1]) == ReplyCommand(exe) && timeoutOf(found[1]) == ReplyTimeout && asMap(found[1])["asyncRewake"] == true {
		return false, nil
	}
	strip(s, oursReply)
	hooks, _ := s["hooks"].(map[string]any)
	if hooks == nil {
		hooks = map[string]any{}
		s["hooks"] = hooks
	}
	groups, _ := hooks["Stop"].([]any)
	hooks["Stop"] = append(groups, map[string]any{
		"hooks": []any{
			map[string]any{"type": "command", "command": GiveCommand(exe), "timeout": 10},
			map[string]any{"type": "command", "command": ReplyCommand(exe), "async": true, "asyncRewake": true, "timeout": ReplyTimeout},
		},
	})
	return true, Save(path, s, original)
}

// UninstallReply removes the reply hook.
func UninstallReply(path string) (bool, error) { return remove(path, oursReply) }

// ReplyIn reports whether the reply hook is in a settings file.
func ReplyIn(path string) bool {
	s, _, err := Load(path)
	if err != nil {
		return false
	}
	for _, g := range asList(asMap(s["hooks"])["Stop"]) {
		for _, h := range asList(asMap(g)["hooks"]) {
			if oursReply(h) {
				return true
			}
		}
	}
	return false
}

// EventCount is how many hook commands run for one event, and how many of them are DeviceTally's.
type EventCount struct {
	Event string `json:"event"`
	Count int    `json:"count"`
	Ours  int    `json:"ours"`
}

// Counts adds up the hook commands in settings files (as Load reads them), by event name.
func Counts(settings ...map[string]any) []EventCount {
	at := map[string]int{}
	out := []EventCount{}
	for _, s := range settings {
		for ev, groups := range asMap(s["hooks"]) {
			for _, g := range asList(groups) {
				for _, h := range asList(asMap(g)["hooks"]) {
					i, seen := at[ev]
					if !seen {
						i = len(out)
						at[ev] = i
						out = append(out, EventCount{Event: ev})
					}
					out[i].Count++
					if ours(h) || oursApprove(h) || oursReply(h) {
						out[i].Ours++
					}
				}
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Event < out[j].Event })
	return out
}

func asMap(v any) map[string]any { m, _ := v.(map[string]any); return m }
func asList(v any) []any         { l, _ := v.([]any); return l }
