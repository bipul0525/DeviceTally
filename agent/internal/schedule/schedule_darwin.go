package schedule

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

func plistPath() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Library", "LaunchAgents", Label+".plist")
}

// plist is the job. No ProcessType: "Background" put its runs in macOS's lowest class, which gets no
// processor time at all while other work wants it. On a Mac with many agents at work a run then sat
// for minutes holding the sync lock, and the syncs Claude Code's hooks start, which do get time,
// found it taken (measured at load 300: over six minutes to start, against one second with Nice alone).
func plist(exe string) string {
	return fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>%s</string>
  <key>ProgramArguments</key><array><string>%s</string><string>sync</string></array>
  <key>StartInterval</key><integer>%d</integer>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
</dict>
</plist>
`, Label, exe, IntervalSeconds)
}

func Install(exe string) error {
	if err := os.MkdirAll(filepath.Dir(plistPath()), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(plistPath(), []byte(plist(exe)), 0o644); err != nil {
		return err
	}
	domain := fmt.Sprintf("gui/%d", os.Getuid())
	exec.Command("launchctl", "bootout", domain+"/"+Label).Run() // reload if already there
	// A run of the job that was taken out can need a moment to end, and until then the job can't
	// go back in.
	for i := 0; ; i++ {
		err := exec.Command("launchctl", "bootstrap", domain, plistPath()).Run()
		if err == nil || i == 5 {
			return err
		}
		time.Sleep(time.Second)
	}
}

// Stale reports whether the job on disk is an earlier version's and this process can replace it.
// A run of the job itself can't: taking the job out ends that run before it is put back, so it
// waits for a sync that a hook started. A job for another tracker (a second DEVICETALLY_HOME) is
// not this one's to replace.
func Stale(exe string) bool {
	b, err := os.ReadFile(plistPath())
	return err == nil && string(b) != plist(exe) && strings.Contains(string(b), "<string>"+exe+"</string>") &&
		os.Getenv("XPC_SERVICE_NAME") != Label
}

func Remove() error {
	exec.Command("launchctl", "bootout", fmt.Sprintf("gui/%d/%s", os.Getuid(), Label)).Run()
	if err := os.Remove(plistPath()); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

// Installed reports whether the job is still there (macOS upgrades and cleaners can remove it).
func Installed() bool { _, err := os.Stat(plistPath()); return err == nil }
