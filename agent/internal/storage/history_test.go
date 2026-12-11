package storage

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestHistoryKeepsOneReadingADay(t *testing.T) {
	dir := t.TempDir()
	day := time.Date(2026, 12, 1, 9, 0, 0, 0, time.Local)
	var h History
	h.AddDay(day, 10, 100)
	h.AddDay(day.Add(5*time.Hour), 8, 100) // same day: replaced
	h.AddDay(day.Add(24*time.Hour), 7, 100)
	if err := h.Save(dir); err != nil {
		t.Fatal(err)
	}
	got, err := LoadHistory(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Days) != 2 || got.Days[0].Free != 8 || got.Days[1].Day != "2026-12-02" || !got.HasDay(day.Add(24*time.Hour)) {
		t.Fatalf("%+v", got.Days)
	}
	for i := 0; i < 120; i++ {
		got.AddDay(day.AddDate(0, 0, i), 1, 2)
	}
	last := day.AddDate(0, 0, 119)
	if len(got.Days) != keepDays || len(got.Recent(last, 30)) != 30 || len(got.Recent(last.AddDate(0, 0, 20), 30)) != 10 {
		t.Fatalf("keeps %d days", len(got.Days))
	}
}

func TestGrewSinceAboutAWeekAgo(t *testing.T) {
	now := time.Date(2026, 12, 11, 12, 0, 0, 0, time.Local)
	npmDir := filepath.Join("/h", ".npm")
	npmCache := filepath.Join(npmDir, "_cacache")
	models := filepath.Join("/h", ".ollama", "models")
	item := func(name, group, path string, gb float64) Item {
		return Item{Name: name, Group: group, Path: path, Bytes: uint64(gb * (1 << 30))}
	}
	var h History
	if since, g := h.Grew(nil, now, false); since != 0 || len(g) != 0 {
		t.Fatal("nothing to compare with yet")
	}
	h.AddScan(now.AddDate(0, 0, -8), []Item{item("npm cache", "Developer caches", npmCache, 1), item("~/.npm", "Biggest folders", npmDir, 1.2)}, false)
	h.AddScan(now.AddDate(0, 0, -7), []Item{item("npm cache", "Developer caches", npmCache, 2), item("~/.npm", "Biggest folders", npmDir, 2.2)}, false)
	h.AddScan(now.AddDate(0, 0, -1), []Item{item("npm cache", "Developer caches", npmCache, 9)}, false)
	since, g := h.Grew([]Item{
		item("npm cache", "Developer caches", npmCache, 5),         // +3 GB since a week ago (not since yesterday)
		item("~/.npm", "Biggest folders", npmDir, 5.3),             // its growth is the cache inside: left out
		item("Ollama models", "AI tools", models, 4),               // new: was under 1 MB
		item("Go modules", "Developer caches", "/h/go", 0.05),      // too small to list
		item("~/Documents", "Biggest folders", "/h/Documents", 48), // newly visible with Full Disk Access
	}, now, true)
	if since != h.Scans[1].At {
		t.Fatalf("compares with the scan a week ago, got %d", since)
	}
	if len(g) != 2 || g[0].Name != "Ollama models" || g[1].Name != "npm cache" || g[1].Grew != 3<<30 {
		t.Fatalf("%+v", g)
	}
}

func TestAnUnreadableHistoryIsNotSavedOver(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "storage-history.json"), []byte("{half a fi"), 0o600)
	if _, err := LoadHistory(dir); err == nil {
		t.Fatal("a broken file is an error, not an empty history")
	}
	now := time.Now()
	if SampledToday(dir, now) {
		t.Fatal("not yet")
	}
	MarkSampled(dir, now)
	if !SampledToday(dir, now) {
		t.Fatal("marked")
	}
}
