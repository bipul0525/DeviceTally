package hooks

import (
	"fmt"
	"strings"
)

// StatusLineCommand is DeviceTally's Claude Code statusline command.
func StatusLineCommand(exe string) string { return fmt.Sprintf(`"%s" statusline`, exe) }

func oursStatusLine(v any) bool {
	cmd := command(v)
	return strings.Contains(cmd, marker) && strings.HasSuffix(cmd, " statusline")
}

// SetStatusLine makes DeviceTally the statusline command. It returns the statusLine setting it
// replaced (nil if there was none) and whether the one there was already DeviceTally's, in which
// case prev is nil and the saved previous one still holds.
func SetStatusLine(path, exe string) (prev map[string]any, wasOurs bool, err error) {
	s, original, err := Load(path)
	if err != nil {
		return nil, false, err
	}
	cur, _ := s["statusLine"].(map[string]any)
	want := StatusLineCommand(exe)
	if oursStatusLine(cur) {
		if command(cur) == want {
			return nil, true, nil
		}
		cur = nil
		wasOurs = true
	}
	s["statusLine"] = map[string]any{"type": "command", "command": want}
	return cur, wasOurs, Save(path, s, original)
}

// RestoreStatusLine puts prev back (or removes the setting when prev is nil), only when the
// statusline is DeviceTally's. Reports whether the file changed.
func RestoreStatusLine(path string, prev map[string]any) (bool, error) {
	s, original, err := Load(path)
	if err != nil || original == nil {
		return false, err
	}
	if !oursStatusLine(s["statusLine"]) {
		return false, nil
	}
	if prev != nil {
		s["statusLine"] = prev
	} else {
		delete(s, "statusLine")
	}
	return true, Save(path, s, original)
}
