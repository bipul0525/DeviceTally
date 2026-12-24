package activity

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Session is one session's file as read back, with its id (the file name).
type Session struct {
	Status
	ID string `json:"id"`
}

// List reads every session's file, newest first, as the app's Agent status sees them: a stopped turn
// (Esc, the stop button, a declined permission; no hook runs for it) is left out, and a permission
// prompt answered since is working again. The app does the same in app/src-tauri/src/activity.rs.
func List(dir string) []Session {
	entries, _ := os.ReadDir(dir)
	var out []Session
	for _, e := range entries {
		id, ok := strings.CutSuffix(e.Name(), ".json")
		if !ok {
			continue
		}
		b, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			continue
		}
		var s Session
		if json.Unmarshal(b, &s.Status) != nil {
			continue
		}
		s.ID = id
		if settle(&s.Status) {
			out = append(out, s)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Since > out[j].Since })
	return out
}

// Read is one session as it is now: what its last hook recorded, corrected by its transcript. A turn
// that was stopped counts as done: the session waits for you. ok is false once it is closed.
func Read(dir, id string) (s Status, ok bool) {
	b, err := os.ReadFile(filepath.Join(dir, id+".json"))
	if err != nil || json.Unmarshal(b, &s) != nil || s.Ended {
		return s, false
	}
	if !settle(&s) {
		s.State = "done"
	}
	return s, true
}

// settle checks the transcript of a working or waiting session once it changed after the last hook.
// False: the turn was stopped.
func settle(s *Status) bool {
	if s.Transcript == "" || (s.State != "working" && s.State != "waiting") {
		return true
	}
	info, err := os.Stat(s.Transcript)
	if err != nil || info.ModTime().UnixMilli() <= s.Since+1000 {
		return true
	}
	if stopped(s.Transcript, info.Size()) {
		return false
	}
	s.State = "working"
	return true
}

// stopped: the transcript's last message is Claude Code's "[Request interrupted by user…]".
// Bookkeeping lines written after it (last-prompt, cost-state) are skipped.
func stopped(path string, size int64) bool {
	const tail = 64 << 10
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	if size > tail {
		f.Seek(size-tail, io.SeekStart)
	}
	b, _ := io.ReadAll(io.LimitReader(f, tail))
	lines := bytes.Split(b, []byte("\n"))
	for i := len(lines) - 1; i >= 0; i-- {
		var m struct {
			Type    string `json:"type"`
			Message struct {
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		}
		if json.Unmarshal(lines[i], &m) != nil || (m.Type != "user" && m.Type != "assistant") {
			continue
		}
		return m.Type == "user" && bytes.Contains(m.Message.Content, []byte("[Request interrupted by user"))
	}
	return false
}
