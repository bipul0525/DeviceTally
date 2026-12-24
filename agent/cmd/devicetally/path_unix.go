//go:build !windows

package main

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
)

// onPath makes `devicetally` runnable by name in a terminal.
func onPath(exe string) string { return linkOnPath(exe) }

func offPath(exe string) { unlinkFromPath(exe) }

// System places a terminal's PATH comes from, and folders outside home a link may go in (tests use
// their own).
var (
	pathFiles  = func() []string { f, _ := filepath.Glob("/etc/paths.d/*"); return append([]string{"/etc/paths"}, f...) }
	systemBins = []string{"/opt/homebrew/bin", "/usr/local/bin"}
)

// shellPath is the folders a new terminal looks in: this process's PATH, plus on macOS the system's
// list (/etc/paths, /etc/paths.d: what Terminal gets, including Homebrew's), since the app and its
// background jobs run with a short PATH of their own.
func shellPath() map[string]bool {
	on := map[string]bool{}
	for _, d := range filepath.SplitList(os.Getenv("PATH")) {
		on[filepath.Clean(d)] = true
	}
	if runtime.GOOS == "darwin" {
		for _, f := range pathFiles() {
			b, _ := os.ReadFile(f)
			for _, l := range strings.Split(string(b), "\n") {
				if l = strings.TrimSpace(l); strings.HasPrefix(l, "/") {
					on[filepath.Clean(l)] = true
				}
			}
		}
	}
	return on
}

// linkOnPath makes `devicetally` runnable by name: a symlink in the first writable folder a new terminal
// looks in. On Linux ~/.local/bin is used even when missing: the usual login scripts (Ubuntu, Debian,
// Fedora…) add it to PATH once it exists. Returns the link, or "" when there is none.
func linkOnPath(exe string) string {
	home, _ := os.UserHomeDir()
	on := shellPath()
	localBin := filepath.Join(home, ".local", "bin")
	dirs := linkDirs(home)
	// Already linked (each sync looks): nothing to do.
	for _, dir := range dirs {
		link := filepath.Join(dir, "devicetally")
		if cur, err := os.Readlink(link); err == nil && cur == exe {
			return link
		}
	}
	for _, dir := range dirs {
		if !on[dir] && !(dir == localBin && runtime.GOOS == "linux") {
			continue
		}
		link := filepath.Join(dir, "devicetally")
		if _, err := os.Lstat(link); err == nil {
			continue // something else is there: leave it alone
		}
		if dir == localBin {
			os.MkdirAll(localBin, 0o755)
		}
		if os.Symlink(exe, link) == nil {
			return link
		}
	}
	return ""
}

// linkDirs: where a link may go, in order. Never another tool's folder or a temporary per-shell one,
// never one needing sudo.
func linkDirs(home string) []string {
	return append([]string{filepath.Join(home, ".local", "bin"), filepath.Join(home, "bin")}, systemBins...)
}

// unlinkFromPath removes links that point at our binary.
func unlinkFromPath(exe string) {
	home, _ := os.UserHomeDir()
	dirs := shellPath()
	for _, d := range linkDirs(home) {
		dirs[d] = true
	}
	for dir := range dirs {
		link := filepath.Join(dir, "devicetally")
		if cur, err := os.Readlink(link); err == nil && cur == exe {
			os.Remove(link)
		}
	}
}

// alive reports whether a process still runs.
func alive(pid int) bool { return pid > 1 && !errors.Is(syscall.Kill(pid, 0), syscall.ESRCH) }
