package schedule

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The job must not be in macOS's "Background" class: under load its runs got no processor time
// and held the sync lock. An install from before that is replaced, but not by the job's own run.
func TestTheJobOfAnEarlierVersionIsStale(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("XPC_SERVICE_NAME", "application.something.else")
	exe := "/Users/x/.devicetally/bin/devicetally"
	now := plist(exe)
	if strings.Contains(now, "ProcessType") || !strings.Contains(now, "<key>Nice</key><integer>10</integer>") {
		t.Fatalf("the job: %s", now)
	}
	if Stale(exe) {
		t.Fatal("no job on disk is not a stale one (scheduleTools installs it as before)")
	}
	os.MkdirAll(filepath.Dir(plistPath()), 0o755)
	old := strings.Replace(now, "  <key>LowPriorityIO</key>", "  <key>ProcessType</key><string>Background</string>\n  <key>LowPriorityIO</key>", 1)
	os.WriteFile(plistPath(), []byte(old), 0o644)
	if !Stale(exe) {
		t.Fatal("2.7.0's job was not taken for stale")
	}
	t.Setenv("XPC_SERVICE_NAME", Label)
	if Stale(exe) {
		t.Fatal("the job's own run must leave the reload to another sync: bootout would end it first")
	}
	t.Setenv("XPC_SERVICE_NAME", "")
	if Stale("/elsewhere/bin/devicetally") {
		t.Fatal("another tracker's job was taken for this one's")
	}
	os.WriteFile(plistPath(), []byte(now), 0o644)
	if Stale(exe) {
		t.Fatal("the current job was taken for stale")
	}
}
