// Package audit keeps a log that can't be rewritten unnoticed: audit.log holds one JSON entry per
// line, each chained to the one before by its hash and signed with this computer's Ed25519 key
// (audit.key). The server pins the public key at the first upload and checks every entry.
//
// The hash of an entry, for anyone checking it in another language:
//
//	hash = lowercase hex( sha256( prev + canonical ) )
//	canonical = {"seq":N,"prev":"…","at":N,"computer":"…","user":"…","actor":"…","action":"…","detail":D}
//
// in exactly that key order, with no spaces, strings escaped as JSON.stringify does (no HTML
// escaping of <, > and &), and D the detail as compact JSON or null. Details are normalized when
// written (parsed and written back by Go: object keys sorted, numbers in their shortest form), so
// JSON.stringify(JSON.parse(line).detail) gives the same bytes for ordinary details.
// sig = base64 (standard, padded) of the Ed25519 signature of the 32 raw hash bytes (not the hex).
package audit

import (
	"bufio"
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/user"
	"path/filepath"
	"strings"
	"time"
)

type Entry struct {
	Seq      int64           `json:"seq"`
	Prev     string          `json:"prev"`
	Hash     string          `json:"hash"`
	At       int64           `json:"at"`
	Computer string          `json:"computer"`
	User     string          `json:"user"`
	Actor    string          `json:"actor"`
	Action   string          `json:"action"`
	Detail   json.RawMessage `json:"detail"`
	Sig      string          `json:"sig"`
}

// canonical is what the hash covers: every field but hash and sig, in this order.
type canonical struct {
	Seq      int64           `json:"seq"`
	Prev     string          `json:"prev"`
	At       int64           `json:"at"`
	Computer string          `json:"computer"`
	User     string          `json:"user"`
	Actor    string          `json:"actor"`
	Action   string          `json:"action"`
	Detail   json.RawMessage `json:"detail"`
}

func marshal(v any) []byte {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	enc.Encode(v)
	return bytes.TrimSuffix(b.Bytes(), []byte("\n"))
}

func hashOf(e *Entry) []byte {
	c := marshal(canonical{e.Seq, e.Prev, e.At, e.Computer, e.User, e.Actor, e.Action, detailOrNull(e.Detail)})
	sum := sha256.Sum256(append([]byte(e.Prev), c...))
	return sum[:]
}

func detailOrNull(d json.RawMessage) json.RawMessage {
	if len(d) == 0 {
		return json.RawMessage("null")
	}
	return d
}

func LogPath(dir string) string { return filepath.Join(dir, "audit.log") }
func keyPath(dir string) string { return filepath.Join(dir, "audit.key") }

// Key reads this computer's signing key, making it (0600) on first use.
func Key(dir string) (ed25519.PrivateKey, error) {
	if b, err := os.ReadFile(keyPath(dir)); err == nil {
		seed, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(b)))
		if err != nil || len(seed) != ed25519.SeedSize {
			return nil, fmt.Errorf("%s is damaged", keyPath(dir))
		}
		return ed25519.NewKeyFromSeed(seed), nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	seed := make([]byte, ed25519.SeedSize)
	rand.Read(seed)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(keyPath(dir), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if errors.Is(err, os.ErrExist) {
		return Key(dir) // made by another process just now
	}
	if err != nil {
		return nil, err
	}
	_, err = f.WriteString(base64.StdEncoding.EncodeToString(seed) + "\n")
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	return ed25519.NewKeyFromSeed(seed), err
}

// PublicKey is the base64 (standard) public key the server pins.
func PublicKey(dir string) (string, error) {
	k, err := Key(dir)
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(k.Public().(ed25519.PublicKey)), nil
}

// Read returns every entry; a line that isn't an entry comes back empty (Verify reports it).
func Read(dir string) ([]Entry, error) {
	b, err := os.ReadFile(LogPath(dir))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var out []Entry
	sc := bufio.NewScanner(bytes.NewReader(b))
	sc.Buffer(nil, 1<<20)
	for sc.Scan() {
		if len(bytes.TrimSpace(sc.Bytes())) == 0 {
			continue
		}
		var e Entry
		json.Unmarshal(sc.Bytes(), &e)
		out = append(out, e)
	}
	return out, sc.Err()
}

// Add appends one entry. detail is any JSON (nil for none). Safe with other writers at once.
func Add(dir, actor, action string, detail json.RawMessage) (*Entry, error) {
	if len(detail) > 0 {
		var v any
		if err := json.Unmarshal(detail, &v); err != nil {
			return nil, fmt.Errorf("detail is not JSON: %w", err)
		}
		detail = marshal(v)
	}
	// The lock first: the very first writers would otherwise each create a key.
	unlock, err := lock(dir)
	if err != nil {
		return nil, err
	}
	defer unlock()
	key, err := Key(dir)
	if err != nil {
		return nil, err
	}
	list, err := Read(dir)
	if err != nil {
		return nil, err
	}
	e := &Entry{Seq: 1, At: time.Now().UnixMilli(), Actor: actor, Action: action, Detail: detailOrNull(detail)}
	if n := len(list); n > 0 {
		e.Seq, e.Prev = list[n-1].Seq+1, list[n-1].Hash
	}
	e.Computer, _ = os.Hostname()
	if u, err := user.Current(); err == nil {
		e.User = u.Username
	}
	h := hashOf(e)
	e.Hash = hex.EncodeToString(h)
	e.Sig = base64.StdEncoding.EncodeToString(ed25519.Sign(key, h))
	f, err := os.OpenFile(LogPath(dir), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, err
	}
	_, err = f.Write(append(marshal(e), '\n'))
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	return e, err
}

// Verify checks the chain with this computer's key and returns the first broken seq (0: intact).
func Verify(dir string) (int64, error) {
	list, err := Read(dir)
	if err != nil {
		return 0, err
	}
	if len(list) == 0 {
		return 0, nil
	}
	key, err := Key(dir)
	if err != nil {
		return 0, err
	}
	return check(list, key.Public().(ed25519.PublicKey)), nil
}

func check(list []Entry, pub ed25519.PublicKey) int64 {
	prev := ""
	for i, e := range list {
		seq := int64(i + 1)
		h := hashOf(&e)
		sig, _ := base64.StdEncoding.DecodeString(e.Sig)
		if e.Seq != seq || e.Prev != prev || e.Hash != hex.EncodeToString(h) || !ed25519.Verify(pub, h, sig) {
			return seq
		}
		prev = e.Hash
	}
	return 0
}

// lock lets one writer append at a time (a lock file; one older than 10 s is from a crash).
func lock(dir string) (func(), error) {
	p := filepath.Join(dir, "audit.lock")
	os.MkdirAll(dir, 0o700)
	for start := time.Now(); time.Since(start) < 5*time.Second; time.Sleep(10 * time.Millisecond) {
		f, err := os.OpenFile(p, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err == nil {
			f.Close()
			return func() { os.Remove(p) }, nil
		}
		if fi, err := os.Stat(p); err == nil && time.Since(fi.ModTime()) > 10*time.Second {
			os.Remove(p)
		}
	}
	return nil, errors.New("the audit log is busy (audit.lock)")
}

// Upload sends the entries after seq `from` in batches of 500 with post, which returns the last
// seq the server has. It returns the new last uploaded seq.
func Upload(dir string, from int64, post func(pubkey string, entries []Entry) (int64, error)) (int64, error) {
	list, err := Read(dir)
	if err != nil || int64(len(list)) <= from {
		return from, err
	}
	pub, err := PublicKey(dir)
	if err != nil {
		return from, err
	}
	n := int64(len(list))
	// Bounded: a server answering a smaller last_seq (it has fewer, e.g. a new device) is sent the
	// rest from there, but a confused one can't keep this going.
	for i := int64(0); i < n/500+3 && from < n; i++ {
		last, err := post(pub, list[max(from, 0):min(max(from, 0)+500, n)])
		if err != nil {
			return from, err
		}
		if last == from {
			return from, nil // no progress: the server refused the rest (it keeps that as an alert)
		}
		from = last
	}
	return from, nil
}
