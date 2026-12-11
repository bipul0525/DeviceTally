// Package storage finds what takes space on this computer: AI tools' data, developer caches and the
// biggest folders in the home folder, each with its path, how safe it is to remove, and whether
// DeviceTally may move it to the Trash. Used by `devicetally storage` and the app's Storage tab, on
// macOS, Linux and Windows. Reading never changes anything; Trash (trash_*.go) is the only write.
// Known locations and their descriptions follow ClearDisk (github.com/bysiber/cleardisk, MIT).
package storage

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Item is one place that takes space.
type Item struct {
	Group string `json:"group"` // "AI tools" | "Developer caches" | "Biggest folders"
	Name  string `json:"name"`
	About string `json:"about"`
	Risk  string `json:"risk"` // "safe" (rebuilds itself) | "caution" (large re-download) | "risky" (may hold your data) | ""
	Path  string `json:"path"`
	Bytes uint64 `json:"bytes"`
	Trash bool   `json:"trash"` // may be moved to the Trash from DeviceTally (see MayTrash)
}

// known is one well-known location, with its place under the home folder on each system
// ("" = not on that system).
type known struct {
	group, name, mac, linux, windows, about, risk string
}

var knownPlaces = []known{
	{"AI tools", "Claude Code transcripts", ".claude/projects", ".claude/projects", ".claude/projects", "Your Claude Code conversations. DeviceTally reads these; deleting loses that history.", "risky"},
	{"AI tools", "Claude Desktop", "Library/Application Support/Claude", ".config/Claude", "AppData/Roaming/Claude", "Claude desktop app data and caches.", "caution"},
	{"AI tools", "Codex sessions", ".codex/sessions", ".codex/sessions", ".codex/sessions", "Your Codex conversations.", "risky"},
	{"AI tools", "Ollama models", ".ollama/models", ".ollama/models", ".ollama/models", "Downloaded local models. Re-download with ollama pull.", "caution"},
	{"AI tools", "Hugging Face cache", ".cache/huggingface", ".cache/huggingface", ".cache/huggingface", "Downloaded models and datasets. Re-downloads when used.", "caution"},
	{"AI tools", "LM Studio models", ".lmstudio/models", ".lmstudio/models", ".lmstudio/models", "Downloaded local models.", "caution"},
	{"AI tools", "Cursor", "Library/Application Support/Cursor", ".config/Cursor", "AppData/Roaming/Cursor", "Cursor editor data, caches and extensions.", "caution"},
	{"AI tools", "Windsurf", "Library/Application Support/Windsurf", ".config/Windsurf", "AppData/Roaming/Windsurf", "Windsurf editor data and caches.", "caution"},
	{"AI tools", "OpenCode", ".local/share/opencode", ".local/share/opencode", ".local/share/opencode", "OpenCode sessions and data.", "risky"},
	{"Developer caches", "Xcode DerivedData", "Library/Developer/Xcode/DerivedData", "", "", "Build output. Rebuilds on the next build.", "safe"},
	{"Developer caches", "Xcode Archives", "Library/Developer/Xcode/Archives", "", "", "Archived app builds. Keep ones you may need to resubmit.", "caution"},
	{"Developer caches", "iOS Simulators", "Library/Developer/CoreSimulator/Devices", "", "", "Simulator devices and their apps.", "caution"},
	{"Developer caches", "Simulator caches", "Library/Developer/CoreSimulator/Caches", "", "", "Made again when a simulator runs.", "safe"},
	{"Developer caches", "iOS Device Support", "Library/Developer/Xcode/iOS DeviceSupport", "", "", "Debug symbols for connected devices. Re-created when needed.", "safe"},
	{"Developer caches", "Swift packages", "Library/Caches/org.swift.swiftpm", "", "", "Downloaded Swift packages. Re-downloads on the next build.", "safe"},
	{"Developer caches", "CocoaPods", "Library/Caches/CocoaPods", "", "", "Downloaded pods. Re-downloads on pod install.", "safe"},
	{"Developer caches", "Homebrew downloads", "Library/Caches/Homebrew", ".cache/Homebrew", "", "Old package downloads. brew cleanup removes them.", "safe"},
	{"Developer caches", "npm cache", ".npm/_cacache", ".npm/_cacache", "AppData/Local/npm-cache/_cacache", "Downloaded npm packages. Re-downloads when needed.", "safe"},
	{"Developer caches", "pnpm store", "Library/pnpm/store", ".local/share/pnpm/store", "AppData/Local/pnpm/store", "Shared pnpm packages. Re-downloads when needed.", "safe"},
	{"Developer caches", "Yarn cache", "Library/Caches/Yarn", ".cache/yarn", "AppData/Local/Yarn/Cache", "Downloaded Yarn packages.", "safe"},
	{"Developer caches", "Bun cache", ".bun/install/cache", ".bun/install/cache", ".bun/install/cache", "Downloaded Bun packages.", "safe"},
	{"Developer caches", "pip cache", "Library/Caches/pip", ".cache/pip", "AppData/Local/pip/Cache", "Downloaded Python packages.", "safe"},
	{"Developer caches", "uv cache", ".cache/uv", ".cache/uv", "AppData/Local/uv/cache", "Downloaded Python packages (uv).", "safe"},
	{"Developer caches", "Conda packages", ".conda/pkgs", ".conda/pkgs", ".conda/pkgs", "Downloaded Conda packages.", "safe"},
	{"Developer caches", "Cargo registry", ".cargo/registry", ".cargo/registry", ".cargo/registry", "Downloaded Rust crates. Re-downloads on the next build.", "safe"},
	{"Developer caches", "Go modules", "go/pkg/mod", "go/pkg/mod", "go/pkg/mod", "Downloaded Go modules.", "safe"},
	{"Developer caches", "Go build cache", "Library/Caches/go-build", ".cache/go-build", "AppData/Local/go-build", "Go build output.", "safe"},
	{"Developer caches", "NuGet packages", ".nuget/packages", ".nuget/packages", ".nuget/packages", "Downloaded .NET packages. Re-downloads on restore.", "safe"},
	{"Developer caches", "Gradle", ".gradle/caches", ".gradle/caches", ".gradle/caches", "Gradle dependencies and build cache.", "safe"},
	{"Developer caches", "Maven", ".m2/repository", ".m2/repository", ".m2/repository", "Downloaded Maven dependencies.", "safe"},
	{"Developer caches", "Android emulators", ".android/avd", ".android/avd", ".android/avd", "Android virtual devices.", "caution"},
	{"Developer caches", "Flutter / Dart", ".pub-cache", ".pub-cache", "AppData/Local/Pub/Cache", "Downloaded Dart packages.", "safe"},
	{"Developer caches", "JetBrains caches", "Library/Caches/JetBrains", ".cache/JetBrains", "AppData/Local/JetBrains", "IDE indexes and caches.", "safe"},
	{"Developer caches", "Playwright browsers", "Library/Caches/ms-playwright", ".cache/ms-playwright", "AppData/Local/ms-playwright", "Test browsers. Re-installed with playwright install.", "safe"},
	{"Developer caches", "VS Code caches", "Library/Application Support/Code/CachedData", ".config/Code/CachedData", "AppData/Roaming/Code/CachedData", "VS Code's cached data.", "safe"},
	{"Developer caches", "Logs", "Library/Logs", "", "", "Records apps keep of what they did. Made again as they run.", "safe"},
	{"Developer caches", "Trash", ".Trash", ".local/share/Trash", "", "Files waiting in the Trash.", "safe"},
}

// rel is where k lives on goos, under the home folder ("" = not there).
func (k known) rel(goos string) string {
	switch goos {
	case "darwin":
		return k.mac
	case "windows":
		return k.windows
	default:
		return k.linux
	}
}

// never may be moved to the Trash from DeviceTally: the transcripts it reads, and the Trash itself.
var never = []string{"Claude Code transcripts", "Codex sessions", "Trash"}

// under joins a slash-separated place to the home folder.
func under(home, rel string) string { return filepath.Join(home, filepath.FromSlash(rel)) }

// MayTrash reports whether DeviceTally may move path to the Trash: known caches and app data (never
// the transcripts DeviceTally reads, nor the Trash itself) and single app folders inside the
// system's cache folder. Not top-level folders like Desktop or Documents, nor app data folders (for
// those, Show in Finder). Checked again when moving, so a caller can't widen it.
func MayTrash(home, path, goos string) bool {
	for _, part := range strings.FieldsFunc(path, func(r rune) bool { return r == '/' || r == '\\' }) {
		if part == ".." {
			return false
		}
	}
	path = filepath.Clean(path)
	home = filepath.Clean(home)
	if path == home || !strings.HasPrefix(path, home+string(filepath.Separator)) {
		return false
	}
	for _, k := range knownPlaces {
		if r := k.rel(goos); r != "" && under(home, r) == path {
			for _, n := range never {
				if k.name == n {
					return false
				}
			}
			return true
		}
	}
	parent := filepath.Dir(path)
	switch goos {
	case "darwin":
		return parent == under(home, "Library/Caches")
	case "windows":
		return false
	default:
		return parent == under(home, ".cache")
	}
}

// Folders macOS guards with a permission prompt (other apps' data, Mail, Messages, Safari, Photos and
// so on). Reading their size makes macOS ask once per app, so the scan never enters them.
var protected = []string{
	"Library/Containers", "Library/Group Containers", "Library/Daemon Containers", "Library/Mail", "Library/Messages",
	"Library/Safari", "Library/Calendars", "Library/Reminders", "Library/HomeKit", "Library/Cookies", "Library/Biome",
	"Library/Accounts", "Library/Suggestions", "Library/Metadata", "Library/IdentityServices", "Library/PersonalizationPortrait",
	"Library/Mobile Documents", "Library/CloudStorage", "Library/Application Support/AddressBook", "Library/Application Support/CallHistoryDB",
	"Library/Application Support/Knowledge", "Library/Application Support/MobileSync", "Library/Application Support/FileProvider",
	"Pictures", "Music", "Movies", ".Trash",
}

// Home folders macOS may ask about; entered only with Full Disk Access, which never asks.
var personal = []string{"Desktop", "Documents", "Downloads", "Applications", "Public"}

// In ~/Library only these are entered without Full Disk Access (besides Caches and Application
// Support, broken down by app): the rest is mostly Apple's and other apps' guarded data.
var libraryOK = []string{"Developer", "Logs", "Android", "pnpm", "Python", "Arduino15", "Homebrew"}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// skipped: folders the scan doesn't enter on macOS without Full Disk Access. Other systems ask no
// questions, so nothing is skipped there.
func skipped(home, p, goos string, full bool) bool {
	if goos != "darwin" || full {
		return false
	}
	r, err := filepath.Rel(home, p)
	if err != nil {
		return true
	}
	rel := filepath.ToSlash(r)
	apple := strings.HasPrefix(rel, "Library/Application Support/com.apple.") || strings.HasPrefix(rel, "Library/Caches/com.apple.")
	lib, inLibrary := strings.CutPrefix(rel, "Library/")
	libraryOther := inLibrary && !strings.Contains(lib, "/") && !contains(libraryOK, lib)
	return apple || libraryOther || contains(protected, rel) || contains(personal, rel)
}

// FullAccess reports whether nothing in the home folder makes the system ask: always, except on
// macOS without Full Disk Access (reading Safari's folder then fails quietly, with no prompt).
func FullAccess(home, goos string) bool {
	if goos != "darwin" {
		return true
	}
	_, err := os.ReadDir(filepath.Join(home, "Library", "Safari"))
	return err == nil
}

// containers are folders whose contents are listed one by one ("Caches 21 GB" alone doesn't help);
// they aren't listed themselves.
func containers(goos string) []string {
	switch goos {
	case "darwin":
		return []string{"Library", "Library/Caches", "Library/Application Support", ".cache", ".config"}
	case "windows":
		return []string{"AppData", "AppData/Local", "AppData/Roaming"}
	default:
		return []string{".cache", ".config", ".local", ".local/share"}
	}
}

// Scan looks through home on goos: known AI and developer locations, then the biggest folders in it
// and in its container folders. From seconds to a minute or two on a full disk.
func Scan(home, goos string, full bool) []Item {
	var out []Item
	var places []known
	var paths []string
	for _, k := range knownPlaces {
		if r := k.rel(goos); r != "" {
			places = append(places, k)
			paths = append(paths, under(home, r))
		}
	}
	for i, b := range Sizes(paths) {
		if b >= 1<<20 {
			k := places[i]
			out = append(out, Item{Group: k.group, Name: k.name, About: k.about, Risk: k.risk, Path: paths[i], Bytes: b, Trash: MayTrash(home, paths[i], goos)})
		}
	}
	// Biggest folders: one level down in home and its container folders (hidden ones too; that's
	// where caches hide).
	bases := []string{home}
	inner := map[string]bool{}
	for _, c := range containers(goos) {
		bases = append(bases, under(home, c))
		inner[under(home, c)] = true
	}
	var dirs []string
	for _, base := range bases {
		entries, _ := os.ReadDir(base)
		for _, e := range entries {
			p := filepath.Join(base, e.Name())
			// IsDir is false for links and, on Windows, for junctions: neither is entered.
			if e.IsDir() && !inner[p] && !skipped(home, p, goos, full) {
				dirs = append(dirs, p)
			}
		}
	}
	type big struct {
		path  string
		bytes uint64
	}
	var bigs []big
	for i, b := range Sizes(dirs) {
		if b >= 1<<30 {
			bigs = append(bigs, big{dirs[i], b})
		}
	}
	sort.Slice(bigs, func(i, j int) bool { return bigs[i].bytes > bigs[j].bytes })
	if len(bigs) > 20 {
		bigs = bigs[:20]
	}
	for _, b := range bigs {
		name := b.path
		if r, err := filepath.Rel(home, b.path); err == nil {
			name = "~/" + filepath.ToSlash(r)
		}
		it := Item{Group: "Biggest folders", Name: name, Path: b.path, Bytes: b.bytes, Trash: MayTrash(home, b.path, goos)}
		if it.Trash {
			it.About, it.Risk = "An app's cache folder. Usually rebuilt by the app.", "caution"
		}
		out = append(out, it)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Group != out[j].Group {
			return out[i].Group < out[j].Group
		}
		return out[i].Bytes > out[j].Bytes
	})
	return out
}
