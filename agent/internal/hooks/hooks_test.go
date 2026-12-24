package hooks

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

const existing = `{
  "model": "opus",
  "permissions": {"allow": ["Bash(ls)"]},
  "hooks": {
    "Stop": [{"hooks": [{"type": "command", "command": "say done"}]}],
    "PreToolUse": [{"matcher": "Bash", "hooks": [{"type": "command", "command": "check.sh"}]}]
  }
}`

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

func TestInstallMergesAndUninstallRestores(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "settings.json")
	os.WriteFile(p, []byte(existing), 0o600)
	exe := "/Users/me/.devicetally/bin/devicetally"

	if changed, err := Install(p, exe); err != nil || !changed {
		t.Fatal(changed, err)
	}
	m := read(t, p)
	hooks := m["hooks"].(map[string]any)
	if len(hooks["Stop"].([]any)) != 2 || len(hooks["PreToolUse"].([]any)) != 1 || hooks["SessionStart"] == nil || hooks["UserPromptSubmit"] == nil {
		t.Fatalf("merge lost or missed hooks: %v", hooks)
	}
	if m["model"] != "opus" {
		t.Fatal("other settings lost")
	}
	h := hooks["UserPromptSubmit"].([]any)[0].(map[string]any)["hooks"].([]any)[0].(map[string]any)
	if h["async"] != true || h["command"] != Command(exe, "UserPromptSubmit") {
		t.Fatalf("hook: %v", h)
	}
	if backups, _ := filepath.Glob(p + ".devicetally-backup-*"); len(backups) != 1 {
		t.Fatalf("want 1 backup, got %v", backups)
	}

	if changed, _ := Install(p, exe); changed {
		t.Fatal("second install should be a no-op")
	}

	if changed, err := Uninstall(p); err != nil || !changed {
		t.Fatal(changed, err)
	}
	want := map[string]any{}
	json.Unmarshal([]byte(existing), &want)
	if got := read(t, p); !reflect.DeepEqual(got, want) {
		t.Fatalf("uninstall should restore the original settings\ngot  %v\nwant %v", got, want)
	}
}

func TestInstallCreatesMissingFile(t *testing.T) {
	p := filepath.Join(t.TempDir(), "settings.json")
	if _, err := Install(p, "/x/devicetally"); err != nil {
		t.Fatal(err)
	}
	if len(read(t, p)["hooks"].(map[string]any)) != len(Events) {
		t.Fatal("want every event")
	}
}

func TestRefusesInvalidJSON(t *testing.T) {
	p := filepath.Join(t.TempDir(), "settings.json")
	os.WriteFile(p, []byte("{ not json"), 0o600)
	if _, err := Install(p, "/x/devicetally"); err == nil {
		t.Fatal("must not overwrite a settings file it cannot parse")
	}
	if b, _ := os.ReadFile(p); string(b) != "{ not json" {
		t.Fatal("file was modified")
	}
}

func TestManagedHasOurs(t *testing.T) {
	p := filepath.Join(t.TempDir(), "managed-settings.json")
	if ManagedHasOurs(p) {
		t.Fatal("missing file")
	}
	os.WriteFile(p, []byte(`{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"\"/Library/Application Support/DeviceTally/bin/devicetally\" hook Stop","async":true}]}]}}`), 0o600)
	if !ManagedHasOurs(p) {
		t.Fatal("should find our hook")
	}
	os.WriteFile(p, []byte(`{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"other"}]}]}}`), 0o600)
	if ManagedHasOurs(p) {
		t.Fatal("someone else's hook isn't ours")
	}
}

// The blocking approve hook and the async hooks are told apart: neither removes the other.
func TestApproveHookAndAsyncHooksKeepApart(t *testing.T) {
	p := filepath.Join(t.TempDir(), "settings.json")
	os.WriteFile(p, []byte(existing), 0o600)
	exe := "/Users/me/.devicetally/bin/devicetally"
	InstallApprove(p, exe)
	if UserHasOurs(p) {
		t.Fatal("the approve hook alone isn't the tracking hooks")
	}
	Install(p, exe)
	if changed, _ := InstallApprove(p, exe); changed {
		t.Fatal("approve hook already in place")
	}
	approve := func() map[string]any {
		for _, g := range read(t, p)["hooks"].(map[string]any)["PermissionRequest"].([]any) {
			h := g.(map[string]any)["hooks"].([]any)[0].(map[string]any)
			if h["command"] == ApproveCommand(exe) {
				return h
			}
		}
		return nil
	}
	if h := approve(); h == nil || h["async"] != nil || h["timeout"] != float64(ApproveTimeout) {
		t.Fatalf("one blocking hook with its timeout: %v", h)
	}
	// One installed by an older version (130 s): known as such, and brought up to date in place.
	old := read(t, p)
	for _, g := range old["hooks"].(map[string]any)["PermissionRequest"].([]any) {
		if h := g.(map[string]any)["hooks"].([]any)[0].(map[string]any); h["command"] == ApproveCommand(exe) {
			h["timeout"] = 130
		}
	}
	b, _ := json.Marshal(old)
	os.WriteFile(p, b, 0o600)
	if ApproveTimeoutIn(p) != 130 {
		t.Fatal("the older hook's timeout is read")
	}
	RefreshApprove(p, exe)
	if h := approve(); h == nil || h["timeout"] != float64(ApproveTimeout) || ApproveTimeoutIn(p) != ApproveTimeout {
		t.Fatalf("refreshed to the current timeout: %v", h)
	}
	Uninstall(p)
	if approve() == nil || UserHasOurs(p) {
		t.Fatal("removing the async hooks keeps the approve hook")
	}
	Install(p, exe)
	UninstallApprove(p)
	if read(t, p)["hooks"].(map[string]any)["PermissionRequest"] == nil || !UserHasOurs(p) {
		t.Fatal("removing the approve hook keeps the async ones")
	}
	if approve() != nil {
		t.Fatal("approve hook left behind")
	}
}

func TestStatusLineSetAndRestore(t *testing.T) {
	p := filepath.Join(t.TempDir(), "settings.json")
	os.WriteFile(p, []byte(`{"statusLine":{"type":"command","command":"~/bin/line.sh","padding":1}}`), 0o600)
	prev, ours, err := SetStatusLine(p, "/x/devicetally")
	if err != nil || ours || prev["command"] != "~/bin/line.sh" {
		t.Fatal(prev, ours, err)
	}
	if prev, ours, _ := SetStatusLine(p, "/x/devicetally"); prev != nil || !ours {
		t.Fatal("already ours")
	}
	RestoreStatusLine(p, prev)
	if sl := read(t, p)["statusLine"].(map[string]any); sl["command"] != "~/bin/line.sh" || sl["padding"] != 1.0 {
		t.Fatal(sl)
	}
	if changed, _ := RestoreStatusLine(p, nil); changed {
		t.Fatal("not ours: left alone")
	}
}

func TestCountsHooksByEvent(t *testing.T) {
	user := map[string]any{}
	json.Unmarshal([]byte(`{"hooks":{
		"Stop":[{"hooks":[{"type":"command","command":"\"/home/dev/.devicetally/bin/devicetally\" hook Stop"},{"type":"command","command":"say done"},{"type":"command","command":"\"/home/dev/.devicetally/bin/devicetally\" reply-hook"}]}],
		"PermissionRequest":[{"hooks":[{"type":"command","command":"\"/home/dev/.devicetally/bin/devicetally\" approve-hook"}]}]}}`), &user)
	project := map[string]any{}
	json.Unmarshal([]byte(`{"hooks":{"Stop":[{"matcher":"","hooks":[{"type":"prompt","prompt":"check"}]}],"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"./check.sh"}]}]}}`), &project)
	got, _ := json.Marshal(Counts(user, project, map[string]any{}))
	want := `[{"event":"PermissionRequest","count":1,"ours":1},{"event":"PreToolUse","count":1,"ours":0},{"event":"Stop","count":4,"ours":2}]`
	if string(got) != want {
		t.Fatalf("got %s", got)
	}
	if got, _ := json.Marshal(Counts()); string(got) != "[]" {
		t.Fatalf("no settings: %s", got)
	}
}
