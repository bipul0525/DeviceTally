package audit

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"strings"
	"sync"
	"testing"
)

func TestChainSignsAndLinksEveryEntry(t *testing.T) {
	dir := t.TempDir()
	a, err := Add(dir, "user", "pause", json.RawMessage(`{"minutes": 30, "a": "<x>"}`))
	if err != nil {
		t.Fatal(err)
	}
	b, _ := Add(dir, "tracker", "resume", nil)
	if a.Seq != 1 || a.Prev != "" || b.Seq != 2 || b.Prev != a.Hash || string(b.Detail) != "null" {
		t.Fatalf("chain: %+v %+v", a, b)
	}
	// The documented canonical form, byte for byte (what the server recomputes).
	want := `{"seq":1,"prev":"","at":` + jsonNum(a.At) + `,"computer":` + jsonStr(a.Computer) + `,"user":` + jsonStr(a.User) +
		`,"actor":"user","action":"pause","detail":{"a":"<x>","minutes":30}}`
	if sum := sha256.Sum256([]byte(want)); hex.EncodeToString(sum[:]) != a.Hash {
		t.Fatalf("hash isn't sha256(prev + canonical %s)", want)
	}
	if fi, _ := os.Stat(keyPath(dir)); fi.Mode().Perm()&0o077 != 0 && os.PathSeparator == '/' {
		t.Fatalf("key mode %v", fi.Mode())
	}
	if n, err := Verify(dir); n != 0 || err != nil {
		t.Fatal(n, err)
	}
}

func TestVerifyFindsTheEditedLine(t *testing.T) {
	dir := t.TempDir()
	for _, act := range []string{"pause", "resume", "uninstall"} {
		Add(dir, "user", act, nil)
	}
	b, _ := os.ReadFile(LogPath(dir))
	os.WriteFile(LogPath(dir), bytes.Replace(b, []byte(`"action":"resume"`), []byte(`"action":"update"`), 1), 0o600)
	if n, _ := Verify(dir); n != 2 {
		t.Fatalf("edited entry 2, Verify says %d", n)
	}
	// Dropping a line breaks the chain from there too.
	lines := strings.SplitAfter(string(b), "\n")
	os.WriteFile(LogPath(dir), []byte(lines[0]+lines[2]), 0o600)
	if n, _ := Verify(dir); n != 2 {
		t.Fatalf("removed entry 2, Verify says %d", n)
	}
}

func TestConcurrentWritersKeepTheChain(t *testing.T) {
	dir := t.TempDir()
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); Add(dir, "app", "settings", nil) }()
	}
	wg.Wait()
	list, _ := Read(dir)
	if n, _ := Verify(dir); len(list) != 20 || n != 0 {
		t.Fatalf("%d entries, broken at %d", len(list), n)
	}
}

func TestUploadSendsWhatTheServerLacksInBatches(t *testing.T) {
	dir := t.TempDir()
	for i := 0; i < 1001; i++ {
		Add(dir, "tracker", "x", nil)
	}
	var sizes []int
	server := int64(0)
	post := func(pub string, e []Entry) (int64, error) {
		if pub == "" || e[0].Seq != server+1 {
			t.Fatalf("batch starts at %d, server has %d", e[0].Seq, server)
		}
		sizes = append(sizes, len(e))
		server = e[len(e)-1].Seq
		return server, nil
	}
	last, err := Upload(dir, 0, post)
	if err != nil || last != 1001 || len(sizes) != 3 || sizes[0] != 500 || sizes[2] != 1 {
		t.Fatal(last, err, sizes)
	}
	if last, _ := Upload(dir, last, post); last != 1001 || len(sizes) != 3 {
		t.Fatal("nothing new: nothing sent")
	}
	// The server has fewer than remembered: carry on from what it has.
	server = 800
	Add(dir, "tracker", "x", nil)
	sizes = nil
	post2 := func(pub string, e []Entry) (int64, error) {
		if e[0].Seq == 1002 {
			return server, nil
		}
		return post(pub, e)
	}
	if last, _ := Upload(dir, 1001, post2); last != 1002 || len(sizes) != 1 || sizes[0] != 202 {
		t.Fatal(last, sizes)
	}
}

func jsonNum(n int64) string  { b, _ := json.Marshal(n); return string(b) }
func jsonStr(s string) string { b, _ := json.Marshal(s); return string(b) }
