// Package update replaces the agent binary with the latest GitHub release, after checking its SHA-256
// against the release's checksums.txt. The previous binary is kept for `devicetally update --rollback`.
//
// On a Mac it takes the tracker from inside the release's app instead (see SignedBy).
package update

import (
	"archive/tar"
	"bufio"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"devicetally/agent/internal/netx"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

// API is the GitHub API base (tests point it at a fake server).
var API = "https://api.github.com"

type Release struct {
	Version string
	Binary  string // download URL for this platform
	Sums    string // download URL of checksums.txt
	Asset   string // asset file name, as listed in checksums.txt
	App     string // macOS: download URL of the app's update file, whose tracker is signed ("" = none)
}

// AssetName is the goreleaser binary name for this platform (see .goreleaser.yaml).
func AssetName(goos, goarch string) string {
	n := fmt.Sprintf("devicetally_%s_%s", goos, goarch)
	if goos == "windows" {
		n += ".exe"
	}
	return n
}

// AppAsset is the release's app update file for this platform, or "" where no tracker is taken
// from it (anything but macOS).
func AppAsset(goos, goarch string) string {
	if goos != "darwin" {
		return ""
	}
	if goarch == "arm64" {
		return "DeviceTally_aarch64.app.tar.gz"
	}
	return "DeviceTally_x64.app.tar.gz"
}

var client = netx.Client(60 * time.Second)

// patient is for the app's update file: some 7 MB, and a server's first fetch of a new release's
// file is slow (25 Dec 2026: 35 seconds, and once over a minute; 3 seconds from its cache after).
var patient = netx.Client(2 * time.Minute)

func Latest(repo string) (*Release, error) {
	res, err := client.Get(fmt.Sprintf("%s/repos/%s/releases/latest", API, repo))
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("checking releases: %s", res.Status)
	}
	var r struct {
		Tag    string `json:"tag_name"`
		Assets []struct {
			Name string `json:"name"`
			URL  string `json:"browser_download_url"`
		} `json:"assets"`
	}
	if err := json.NewDecoder(res.Body).Decode(&r); err != nil {
		return nil, err
	}
	rel := &Release{Version: strings.TrimPrefix(r.Tag, "v"), Asset: AssetName(runtime.GOOS, runtime.GOARCH)}
	app := AppAsset(runtime.GOOS, runtime.GOARCH)
	for _, a := range r.Assets {
		switch a.Name {
		case rel.Asset:
			rel.Binary = a.URL
		case "checksums.txt":
			rel.Sums = a.URL
		case app:
			rel.App = a.URL
		}
	}
	if rel.Binary == "" || rel.Sums == "" {
		return nil, fmt.Errorf("release %s has no %s or checksums.txt", r.Tag, rel.Asset)
	}
	return rel, nil
}

// FromServer describes the release a DeviceTally server serves at /dl/ (its edge-cached copy of
// the GitHub release, much faster than GitHub on some networks).
func FromServer(server, version string) *Release {
	asset := AssetName(runtime.GOOS, runtime.GOARCH)
	base := strings.TrimRight(server, "/") + "/dl/"
	rel := &Release{Version: version, Binary: base + asset, Sums: base + "checksums.txt", Asset: asset}
	if app := AppAsset(runtime.GOOS, runtime.GOARCH); app != "" {
		rel.App = base + app
	}
	return rel
}

// Newer reports whether version a is newer than b (semver major.minor.patch).
func Newer(a, b string) bool {
	pa, pb := parts(a), parts(b)
	for i := range pa {
		if pa[i] != pb[i] {
			return pa[i] > pb[i]
		}
	}
	return false
}

func parts(v string) [3]int {
	var p [3]int
	for i, s := range strings.SplitN(strings.SplitN(strings.TrimPrefix(v, "v"), "-", 2)[0], ".", 3) {
		fmt.Sscanf(s, "%d", &p[i])
	}
	return p
}

func get(url string, limit int64) ([]byte, error) { return getWith(client, url, limit) }

func getWith(c *http.Client, url string, limit int64) ([]byte, error) {
	res, err := c.Get(url)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, notTheFile{url, res.Status, res.StatusCode}
	}
	return io.ReadAll(io.LimitReader(res.Body, limit))
}

// notTheFile is a server's answer that is something else than the file asked for.
type notTheFile struct {
	url, status string
	code        int
}

func (e notTheFile) Error() string { return "download " + e.url + ": " + e.status }

// ErrLater: the app's update file could not be had just now (a slow first fetch, a dropped line,
// a server that could not reach GitHub at that moment). The plain build is not taken in its place:
// one bad moment would end what macOS remembers of this tracker. The caller looks again soon.
var ErrLater = errors.New("the release's signed tracker could not be fetched just now, so the tracker stays as it is")

// cutShort makes ErrLater of a file that ends before its end: an answer without a stated length
// that was cut off looks whole to HTTP.
func cutShort(err error) error {
	if errors.Is(err, io.ErrUnexpectedEOF) {
		return fmt.Errorf("%w: %v", ErrLater, err)
	}
	return err
}

// SignedBy is what macOS knows a tracker signed with DeviceTally's own certificate by (self-made,
// see scripts/mac-cert.sh), whatever its version: it keeps its answers to permission questions for
// that program. The release's plain download carries no such signature and is a new program to
// macOS at every version: it asks again about the folders the projects are in, and holds the
// background sync until somebody answers. So on a Mac the tracker is taken from the release's app,
// where it is the same program with the signature, and checked by that signature.
const SignedBy = `identifier devicetally and certificate root = H"01d81277856dd83ccbd81c65f36ed041cab63171"`

// verify reports whether the file at path is this release's tracker with DeviceTally's signature.
// (Tests replace it.) Nothing of the file runs before its signature holds. A newer version than
// the release's passes too: a server that learns of a still newer release between its two answers
// hands out that one's file.
var verify = func(path, version string) error {
	if err := exec.Command("/usr/bin/codesign", "--verify", "--strict", "-R="+SignedBy, path).Run(); err != nil {
		return fmt.Errorf("not signed by DeviceTally: %w", err)
	}
	out, err := exec.Command(path, "version").Output()
	if got := strings.TrimSpace(string(out)); err != nil || !isRelease(got, version) {
		return fmt.Errorf("the app's tracker says %q, want %s", got, version)
	}
	return nil
}

// isRelease reports whether a tracker that says `got` for its version is the release's or newer.
func isRelease(got, version string) bool { return got == version || Newer(got, version) }

// fromApp writes the tracker inside the release's app update file to tmp. ErrLater when the file
// could not be had just now, as opposed to a release that has no such file or tracker: a server
// says that with an answer below 500 (404), while 5xx and "too many requests" are its bad moments
// (a DeviceTally server answers 502 when its own fetch from GitHub failed).
func fromApp(rel *Release, tmp string) error {
	gz, err := getWith(patient, rel.App, 200<<20)
	var no notTheFile
	if errors.As(err, &no) && no.code < 500 && no.code != http.StatusTooManyRequests {
		return err
	}
	if err != nil {
		return fmt.Errorf("%w: %v", ErrLater, err)
	}
	zr, err := gzip.NewReader(bytes.NewReader(gz))
	if err == io.EOF { // an answer with nothing in it
		err = io.ErrUnexpectedEOF
	}
	if err != nil {
		return cutShort(err)
	}
	for tr := tar.NewReader(zr); ; {
		h, err := tr.Next()
		if err != nil {
			return cutShort(fmt.Errorf("no tracker in the app's update file: %w", err))
		}
		if h.Typeflag != tar.TypeReg || !strings.HasSuffix(h.Name, ".app/Contents/MacOS/devicetally") {
			continue
		}
		bin, err := io.ReadAll(io.LimitReader(tr, 100<<20))
		if err != nil {
			return cutShort(err)
		}
		if err := os.WriteFile(tmp, bin, 0o700); err != nil {
			return err
		}
		if err := verify(tmp, rel.Version); err != nil {
			os.Remove(tmp)
			return err
		}
		return nil
	}
}

// Install downloads the release, verifies it and swaps it in for the binary at path: the signed
// tracker from the release's app where there is one (macOS); else, and when the release has none
// that passes, the plain download checked against checksums.txt. It says which went in.
func Install(rel *Release, path string) (signed bool, err error) {
	tmp := path + ".update" // not ".new": the app writes that when it puts its own tracker in
	// A new file every time: macOS remembers the signature of a file that has run, and one left
	// by a try that was ended in the middle of its check would be written over in place.
	os.Remove(tmp)
	if rel.App != "" {
		err := fromApp(rel, tmp)
		if errors.Is(err, ErrLater) {
			return false, err
		}
		signed = err == nil
	}
	if !signed {
		if err := plain(rel, tmp); err != nil {
			return false, err
		}
	}
	// Keep the old binary for rollback. On Windows a running .exe can be renamed but not overwritten.
	old := path + ".old"
	os.Remove(old)
	if err := os.Rename(path, old); err != nil && !errors.Is(err, os.ErrNotExist) {
		os.Remove(tmp)
		return false, err
	}
	if err := os.Rename(tmp, path); err != nil {
		os.Rename(old, path)
		return false, err
	}
	return signed, nil
}

// plain writes the release's own binary to tmp, after checking its SHA-256 against checksums.txt.
func plain(rel *Release, tmp string) error {
	sums, err := get(rel.Sums, 1<<20)
	if err != nil {
		return err
	}
	want := ""
	sc := bufio.NewScanner(strings.NewReader(string(sums)))
	for sc.Scan() {
		if f := strings.Fields(sc.Text()); len(f) == 2 && f[1] == rel.Asset {
			want = f[0]
		}
	}
	if want == "" {
		return fmt.Errorf("checksums.txt has no entry for %s", rel.Asset)
	}
	bin, err := get(rel.Binary, 100<<20)
	if err != nil {
		return err
	}
	sum := sha256.Sum256(bin)
	if got := hex.EncodeToString(sum[:]); got != want {
		return fmt.Errorf("checksum mismatch for %s: refusing to install (got %s, want %s)", rel.Asset, got, want)
	}
	return os.WriteFile(tmp, bin, 0o700)
}

// Rollback restores the binary that the last update replaced.
func Rollback(path string) error {
	old := path + ".old"
	if _, err := os.Stat(old); err != nil {
		return fmt.Errorf("no previous version to roll back to")
	}
	bad := path + ".bad"
	os.Remove(bad)
	if err := os.Rename(path, bad); err != nil {
		return err
	}
	return os.Rename(old, path)
}
