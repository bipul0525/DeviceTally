package storage

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

// npmCache is the npm cache's place on this system: known and allowed everywhere.
func npmCache(home string) string {
	for _, k := range knownPlaces {
		if k.name == "npm cache" {
			return under(home, k.rel(runtime.GOOS))
		}
	}
	panic("npm cache not listed")
}

func TestFindsKnownAndBigFoldersWithoutTouchingThem(t *testing.T) {
	home := t.TempDir()
	npm := npmCache(home)
	os.MkdirAll(npm, 0o700)
	os.WriteFile(filepath.Join(npm, "blob"), make([]byte, 3<<20), 0o600)
	items := Scan(home, runtime.GOOS, false)
	var n *Item
	for i := range items {
		if items[i].Name == "npm cache" {
			n = &items[i]
		}
		if items[i].Name == "Ollama models" {
			t.Fatal("missing folders aren't listed")
		}
	}
	if n == nil || n.Bytes < 3<<20 || n.Risk != "safe" || n.Path != npm || !n.Trash {
		t.Fatalf("npm cache: %+v", n)
	}
	if _, err := os.Stat(filepath.Join(npm, "blob")); err != nil {
		t.Fatal("read-only: nothing deleted")
	}
}

func TestOnlyCachesCanGoToTheTrash(t *testing.T) {
	home := filepath.Join(string(filepath.Separator)+"home", "x")
	cases := []struct {
		goos, rel string
		ok        bool
	}{
		{"darwin", ".npm/_cacache", true},
		{"darwin", "Library/Caches/Google", true},
		{"darwin", "Library/Caches", false},
		{"darwin", "Library/Application Support/Google", false},
		{"darwin", ".claude/projects", false},
		{"darwin", ".Trash", false},
		{"darwin", "Desktop", false},
		{"linux", ".cache/google-chrome", true},
		{"linux", ".config/Cursor", true},
		{"linux", ".local/share/Trash", false},
		{"linux", "Library/Caches/Google", false},
		{"windows", "AppData/Local/npm-cache/_cacache", true},
		{"windows", "AppData/Local/Google", false},
		{"windows", "Documents", false},
	}
	for _, c := range cases {
		if got := MayTrash(home, under(home, c.rel), c.goos); got != c.ok {
			t.Errorf("%s %s: got %v, want %v", c.goos, c.rel, got, c.ok)
		}
	}
	if MayTrash(home, home+"/Library/Caches/../Mail", "darwin") || MayTrash(home, home, "darwin") || MayTrash(home, filepath.Join(string(filepath.Separator)+"etc", "x"), "linux") {
		t.Fatal("no climbing out, not home itself, nothing outside home")
	}
}

func TestNeverEntersFoldersMacOSAsksAbout(t *testing.T) {
	home := filepath.Join(string(filepath.Separator)+"Users", "x")
	for rel, want := range map[string]bool{
		"Library/Containers": true, "Library/Group Containers": true, "Library/Application Support/com.apple.sharedfilelist": true,
		"Desktop": true, "Library/Autosave Information": true, "Library/Developer": false, "Library/Caches/Google": false, ".npm": false,
	} {
		if skipped(home, under(home, rel), "darwin", false) != want {
			t.Errorf("%s: want skipped=%v", rel, want)
		}
	}
	if skipped(home, under(home, "Desktop"), "darwin", true) || skipped(home, under(home, "Library/Mail"), "darwin", true) {
		t.Error("with Full Disk Access, everything")
	}
	if skipped(home, under(home, "Desktop"), "linux", false) || skipped(home, under(home, "AppData/Local/Google"), "windows", false) {
		t.Error("Linux and Windows ask nothing: nothing skipped")
	}
}

func TestHardLinksCountOnce(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("sizes are file lengths on Windows")
	}
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "a"), make([]byte, 1<<20), 0o600)
	one, _ := Size(dir)
	if err := os.Link(filepath.Join(dir, "a"), filepath.Join(dir, "b")); err != nil {
		t.Skip(err)
	}
	two, _ := Size(dir)
	if one < 1<<20 || two > one+8192 {
		t.Fatalf("one name %d, two names %d", one, two)
	}
	if _, ok := Size(filepath.Join(dir, "missing")); ok {
		t.Fatal("missing: not ok")
	}
}

func TestMovesToThisSystemsTrash(t *testing.T) {
	home := t.TempDir()
	t.Setenv("XDG_DATA_HOME", filepath.Join(home, ".local", "share"))
	if _, err := Trash(home, filepath.Join(home, "Desktop")); !errors.Is(err, ErrNotAllowed) {
		t.Fatalf("Desktop: %v", err)
	}
	npm := npmCache(home)
	if err := Check(home, npm); err == nil {
		t.Fatal("check: not there yet")
	}
	os.MkdirAll(npm, 0o700)
	if err := Check(home, npm); err != nil {
		t.Fatalf("check: %v", err)
	}
	var went []string
	for i := 0; i < 2; i++ { // twice: the second has to take another name in the Trash
		os.MkdirAll(npm, 0o700)
		os.WriteFile(filepath.Join(npm, "blob"), []byte("x"), 0o600)
		to, err := Trash(home, npm)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(npm); !os.IsNotExist(err) {
			t.Fatal("still there")
		}
		went = append(went, to)
		time.Sleep(2 * time.Millisecond)
	}
	switch runtime.GOOS {
	case "darwin":
		if filepath.Dir(went[0]) != filepath.Join(home, ".Trash") || went[0] == went[1] {
			t.Fatalf("into ~/.Trash under two names: %v", went)
		}
	case "windows":
		// The Recycle Bin keeps it; Windows doesn't say where.
	default:
		info, err := os.ReadFile(filepath.Join(home, ".local", "share", "Trash", "info", "_cacache.2.trashinfo"))
		if err != nil || !strings.Contains(string(info), "Path="+filepath.ToSlash(npm)) || !strings.Contains(string(info), "DeletionDate=") {
			t.Fatalf("restore record: %q %v", info, err)
		}
		if _, err := os.Stat(filepath.Join(went[1], "blob")); err != nil {
			t.Fatal("contents kept in Trash/files")
		}
	}
}

// Manual: a real scan of this computer. DT_REAL_SCAN=1 go test ./internal/storage -run Real -v
func TestRealScan(t *testing.T) {
	if os.Getenv("DT_REAL_SCAN") == "" {
		t.Skip("set DT_REAL_SCAN=1")
	}
	home, _ := os.UserHomeDir()
	start := time.Now()
	items := Scan(home, runtime.GOOS, FullAccess(home, runtime.GOOS))
	for _, i := range items {
		t.Logf("%-17s %8.1f GB  %-8s %s", i.Group, float64(i.Bytes)/1e9, i.Risk, i.Name)
	}
	t.Logf("%d items in %.1f s", len(items), time.Since(start).Seconds())
}

func TestDiskSpace(t *testing.T) {
	home, _ := os.UserHomeDir()
	free, total, err := Disk(home)
	if err != nil || total == 0 || free == 0 || free > total {
		t.Fatalf("free %d of %d: %v", free, total, err)
	}
}
