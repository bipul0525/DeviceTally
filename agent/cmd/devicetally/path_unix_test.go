//go:build !windows

package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// isolate keeps a test away from the real /etc/paths and system folders: a link must never land in
// /opt/homebrew/bin or /usr/local/bin from a test.
func isolate(t *testing.T, home string) {
	t.Helper()
	oldFiles, oldBins := pathFiles, systemBins
	sys := filepath.Join(home, "system-bin")
	os.MkdirAll(sys, 0o700)
	pathFiles, systemBins = func() []string { return nil }, []string{sys}
	t.Cleanup(func() { pathFiles, systemBins = oldFiles, oldBins })
}

func TestLinkOnPath(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	isolate(t, home)
	other := filepath.Join(home, ".othertool", "bin") // another tool's folder, earlier on PATH
	local := filepath.Join(home, ".local", "bin")
	os.MkdirAll(other, 0o700)
	os.MkdirAll(local, 0o700)
	t.Setenv("PATH", other+string(os.PathListSeparator)+local)
	exe := filepath.Join(home, ".devicetally", "bin", "devicetally")

	if link := linkOnPath(exe); link != filepath.Join(local, "devicetally") {
		t.Fatalf("want link in ~/.local/bin, got %q", link)
	}
	if _, err := os.Lstat(filepath.Join(other, "devicetally")); err == nil {
		t.Fatal("must not write into another tool's folder")
	}
	if linkOnPath(exe) == "" {
		t.Fatal("second call should find the existing link")
	}
	unlinkFromPath(exe)
	if _, err := os.Lstat(filepath.Join(local, "devicetally")); err == nil {
		t.Fatal("uninstall should remove the link")
	}

	// A file that isn't ours is left alone.
	os.WriteFile(filepath.Join(local, "devicetally"), []byte("someone else's"), 0o700)
	if linkOnPath(exe) != "" {
		t.Fatal("must not replace a file it did not create")
	}
}

// Uninstall finds the link even when ~/.local/bin isn't on this shell's PATH (Linux links there
// before the next login adds it).
func TestUnlinkFindsLinkOffPath(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	isolate(t, home)
	t.Setenv("PATH", "/usr/bin")
	local := filepath.Join(home, ".local", "bin")
	os.MkdirAll(local, 0o700)
	exe := filepath.Join(home, ".devicetally", "bin", "devicetally")
	os.Symlink(exe, filepath.Join(local, "devicetally"))
	unlinkFromPath(exe)
	if _, err := os.Lstat(filepath.Join(local, "devicetally")); err == nil {
		t.Fatal("link left behind")
	}
}

// On macOS a folder from /etc/paths counts, though the app's own PATH lacks it; a folder outside
// that list and PATH doesn't.
func TestLinksIntoFoldersNewTerminalsUse(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	isolate(t, home)
	sys := systemBins[0]
	list := filepath.Join(home, "paths")
	os.WriteFile(list, []byte(sys+"\n"), 0o600)
	pathFiles = func() []string { return []string{list} }
	t.Setenv("PATH", "/usr/bin")
	exe := filepath.Join(home, ".devicetally", "bin", "devicetally")
	link := linkOnPath(exe)
	if runtime.GOOS == "darwin" && link != filepath.Join(sys, "devicetally") {
		t.Fatalf("darwin: want a link in the /etc/paths folder, got %q", link)
	}
	if runtime.GOOS == "linux" && link != filepath.Join(home, ".local", "bin", "devicetally") {
		t.Fatalf("linux: want ~/.local/bin, got %q", link)
	}
}
