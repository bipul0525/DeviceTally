package schedule

import (
	"fmt"
	"os/exec"
	"syscall"
)

const task = "DeviceTally Sync"

func run(args ...string) error {
	cmd := exec.Command("schtasks", args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	return cmd.Run()
}

func Install(exe string) error {
	// conhost --headless (Windows 10 1809+) runs the console agent without flashing a window every 5 minutes.
	return run("/Create", "/F", "/SC", "MINUTE", "/MO", fmt.Sprint(IntervalSeconds/60), "/TN", task, "/TR", fmt.Sprintf(`conhost.exe --headless "%s" sync`, exe))
}

func Remove() error {
	run("/Delete", "/F", "/TN", task)
	return nil
}

// Installed reports whether the scheduled task is still there.
func Installed() bool { return run("/Query", "/TN", task) == nil }

// Stale is for the Mac's job; this one has not changed.
func Stale(string) bool { return false }
