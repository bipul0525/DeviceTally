package storage

import (
	"os/exec"
	"strconv"
	"strings"
)

// Disk is free and total space of the disk holding path. Free is what Finder shows: it includes
// space macOS frees by itself when needed (purgeable), as the app does. Foundation is asked through
// osascript (about 0.1 s), since the tracker is built without cgo; the plain figure if that fails.
func Disk(path string) (free, total uint64, err error) {
	free, total, err = statfsDisk(path)
	if err != nil {
		return
	}
	script := `ObjC.import("Foundation"); var v = Ref(); $.NSURL.fileURLWithPath(` + strconv.Quote(path) + `).getResourceValueForKeyError(v, $.NSURLVolumeAvailableCapacityForImportantUsageKey, null); String(v[0].longLongValue)`
	if out, e := exec.Command("osascript", "-l", "JavaScript", "-e", script).Output(); e == nil {
		if n, e := strconv.ParseUint(strings.TrimSpace(string(out)), 10, 64); e == nil && n > 0 {
			free = n
		}
	}
	return
}
