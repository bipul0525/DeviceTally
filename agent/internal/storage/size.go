package storage

import (
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"sync/atomic"
)

// sizer adds up one folder, several directories at a time. A file with several names (hard links)
// is counted once within it, as du does; each measured path has its own sizer, so a file linked from
// two of them (a pnpm store and a project) counts in both, the same on every scan.
type sizer struct {
	slots chan struct{} // shared by all sizers of one scan
	mu    sync.Mutex
	seen  map[fileKey]bool
}

func newSlots() chan struct{} { return make(chan struct{}, 4*runtime.NumCPU()) }

func newSizer(slots chan struct{}) *sizer { return &sizer{slots: slots, seen: map[fileKey]bool{}} }

// once reports whether a multi-linked file is seen for the first time.
func (s *sizer) once(k fileKey) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.seen[k] {
		return false
	}
	s.seen[k] = true
	return true
}

// dir is the space the folder's contents take. Subfolders are walked in parallel while a slot is
// free, else right here (so it never waits for a slot, and never deadlocks).
func (s *sizer) dir(path string) uint64 {
	entries, err := os.ReadDir(path)
	if err != nil {
		return 0 // unreadable: counts as empty, like du's total for the rest
	}
	var total atomic.Uint64
	var wg sync.WaitGroup
	for _, e := range entries {
		info, err := e.Info()
		if err != nil {
			continue
		}
		total.Add(s.onDisk(info))
		if !e.IsDir() {
			continue // files, links (not followed) and Windows junctions
		}
		p := filepath.Join(path, e.Name())
		select {
		case s.slots <- struct{}{}:
			wg.Add(1)
			go func() {
				defer wg.Done()
				total.Add(s.dir(p))
				<-s.slots
			}()
		default:
			total.Add(s.dir(p))
		}
	}
	wg.Wait()
	return total.Load()
}

// Size is the space path takes on disk; ok is false when it doesn't exist.
func Size(path string) (bytes uint64, ok bool) {
	return newSizer(newSlots()).size(path)
}

func (s *sizer) size(path string) (uint64, bool) {
	info, err := os.Lstat(path)
	if err != nil {
		return 0, false
	}
	b := s.onDisk(info)
	if info.IsDir() {
		b += s.dir(path)
	}
	return b, true
}

// Sizes measures many paths at once; a missing one is 0.
func Sizes(paths []string) []uint64 {
	slots := newSlots()
	out := make([]uint64, len(paths))
	var wg sync.WaitGroup
	for i, p := range paths {
		wg.Add(1)
		go func() {
			defer wg.Done()
			out[i], _ = newSizer(slots).size(p)
		}()
	}
	wg.Wait()
	return out
}
