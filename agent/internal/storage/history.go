package storage

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// History is what the Storage tab and `devicetally storage` draw over time: the disk's free space
// once a day, and the sizes each scan found, to say what grew. Kept in the tracker's folder.
type History struct {
	Days  []Day      `json:"days"`
	Scans []Snapshot `json:"scans"`
}

// Day is the disk on one local day (the last reading that day).
type Day struct {
	Day   string `json:"day"` // YYYY-MM-DD
	Free  uint64 `json:"free"`
	Total uint64 `json:"total"`
}

// Snapshot is the sizes one scan found, by path.
type Snapshot struct {
	At    int64             `json:"at"` // ms
	Sizes map[string]uint64 `json:"sizes"`
	Full  bool              `json:"full"` // scanned with Full Disk Access (macOS): it saw every folder
}

// Growth is a place that grew since an earlier scan.
type Growth struct {
	Name  string `json:"name"`
	Group string `json:"group"`
	Path  string `json:"path"`
	Bytes uint64 `json:"bytes"`
	Grew  uint64 `json:"grew"`
}

const (
	keepDays  = 90
	keepScans = 45
	minGrowth = 100 << 20 // under 100 MB isn't worth a line
)

func historyFile(dir string) string { return filepath.Join(dir, "storage-history.json") }

// LoadHistory reads the history: empty if there is none yet, an error if it can't be read (then it
// must not be saved over, or the history would be lost).
func LoadHistory(dir string) (History, error) {
	var h History
	b, err := os.ReadFile(historyFile(dir))
	if errors.Is(err, os.ErrNotExist) {
		return h, nil
	}
	if err != nil {
		return h, err
	}
	return h, json.Unmarshal(b, &h)
}

// Save writes the history through a temporary file of its own, so several DeviceTally processes
// writing at once (the app, a sync, a scan) never mix their writes; the last one wins.
func (h History) Save(dir string) error {
	b, err := json.Marshal(h)
	if err != nil {
		return err
	}
	os.MkdirAll(dir, 0o700)
	f, err := os.CreateTemp(dir, "storage-history-*.tmp")
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Rename(f.Name(), historyFile(dir))
	}
	if err != nil {
		os.Remove(f.Name())
	}
	return err
}

// SampledToday reports whether the disk was read today, from a tiny marker file: syncs run often,
// and the history itself can be large.
func SampledToday(dir string, now time.Time) bool {
	b, _ := os.ReadFile(filepath.Join(dir, "storage-sampled"))
	return string(b) == now.Format("2006-01-02")
}

// MarkSampled notes that the disk was read today.
func MarkSampled(dir string, now time.Time) {
	os.WriteFile(filepath.Join(dir, "storage-sampled"), []byte(now.Format("2006-01-02")), 0o600)
}

// HasDay reports whether the disk was already read on now's day.
func (h History) HasDay(now time.Time) bool {
	return len(h.Days) > 0 && h.Days[len(h.Days)-1].Day == now.Format("2006-01-02")
}

// AddDay records the disk on now's day (replacing an earlier reading that day); keeps 90 days.
func (h *History) AddDay(now time.Time, free, total uint64) {
	d := Day{Day: now.Format("2006-01-02"), Free: free, Total: total}
	if h.HasDay(now) {
		h.Days[len(h.Days)-1] = d
	} else {
		h.Days = append(h.Days, d)
	}
	if len(h.Days) > keepDays {
		h.Days = h.Days[len(h.Days)-keepDays:]
	}
}

// AddScan records a scan's sizes (one per day: a later scan that day replaces it); keeps 45.
func (h *History) AddScan(now time.Time, items []Item, full bool) {
	s := Snapshot{At: now.UnixMilli(), Sizes: map[string]uint64{}, Full: full}
	for _, it := range items {
		s.Sizes[it.Path] = it.Bytes
	}
	if n := len(h.Scans); n > 0 && time.UnixMilli(h.Scans[n-1].At).Format("2006-01-02") == now.Format("2006-01-02") {
		h.Scans[n-1] = s
	} else {
		h.Scans = append(h.Scans, s)
	}
	if len(h.Scans) > keepScans {
		h.Scans = h.Scans[len(h.Scans)-keepScans:]
	}
}

// Recent is the disk readings of the last n calendar days (readings are only taken on days
// DeviceTally runs, so there can be fewer).
func (h History) Recent(now time.Time, n int) []Day {
	from := now.AddDate(0, 0, -(n - 1)).Format("2006-01-02")
	out := []Day{}
	for _, d := range h.Days {
		if d.Day >= from {
			out = append(out, d)
		}
	}
	return out
}

// Grew compares items with the scan from about a week ago (or the oldest one at least an hour old):
// what grew by 100 MB or more, most first. A place missing back then was smaller than the scan lists
// (1 MB for known places, 1 GB for the biggest folders), so it counts from there. When most of a
// folder's growth is one place inside it, only that place is named. Since is 0 with nothing to
// compare with yet. A folder the earlier scan couldn't see (it had no Full Disk Access; this one has)
// isn't growth, and is left out.
func (h History) Grew(items []Item, now time.Time, full bool) (since int64, out []Growth) {
	week := now.Add(-156 * time.Hour).UnixMilli() // 6.5 days: a scan "a week ago" at another hour
	var base *Snapshot
	for i := range h.Scans {
		if h.Scans[i].At <= week {
			base = &h.Scans[i]
		}
	}
	if base == nil && len(h.Scans) > 0 && now.UnixMilli()-h.Scans[0].At >= time.Hour.Milliseconds() {
		base = &h.Scans[0]
	}
	if base == nil {
		return 0, []Growth{}
	}
	for _, it := range items {
		before, ok := base.Sizes[it.Path]
		if !ok && full && !base.Full && it.Group == "Biggest folders" {
			continue // newly visible, not newly big
		}
		if !ok {
			before = 1 << 20
			if it.Group == "Biggest folders" {
				before = 1 << 30
			}
		}
		if it.Bytes >= before+minGrowth {
			out = append(out, Growth{Name: it.Name, Group: it.Group, Path: it.Path, Bytes: it.Bytes, Grew: it.Bytes - before})
		}
	}
	// A folder whose growth is mostly (60 %+) one place inside it: show the inner one.
	var kept []Growth
	for _, g := range out {
		inner := uint64(0)
		for _, o := range out {
			if o.Path != g.Path && strings.HasPrefix(o.Path, g.Path+string(filepath.Separator)) && o.Grew > inner {
				inner = o.Grew
			}
		}
		if inner*10 < g.Grew*6 {
			kept = append(kept, g)
		}
	}
	sort.Slice(kept, func(i, j int) bool { return kept[i].Grew > kept[j].Grew })
	if kept == nil {
		kept = []Growth{}
	}
	return base.At, kept
}
