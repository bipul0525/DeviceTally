package update

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func fakeRelease(t *testing.T, bin []byte, sum string) {
	asset := AssetName(runtime.GOOS, runtime.GOARCH)
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/me/devicetally/releases/latest":
			fmt.Fprintf(w, `{"tag_name":"v9.9.9","assets":[{"name":%q,"browser_download_url":"%s/bin"},{"name":"checksums.txt","browser_download_url":"%s/sums"},
				{"name":"DeviceTally_aarch64.app.tar.gz","browser_download_url":"%s/app-arm64"},{"name":"DeviceTally_x64.app.tar.gz","browser_download_url":"%s/app-amd64"}]}`, asset, srv.URL, srv.URL, srv.URL, srv.URL)
		case "/bin":
			w.Write(bin)
		case "/sums":
			fmt.Fprintf(w, "%s  %s\n%s  other_file\n", sum, asset, sum)
		default: // the release has no app file
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	API = srv.URL
}

func TestInstallVerifiesChecksumAndKeepsOldBinary(t *testing.T) {
	bin := []byte("new agent")
	s := sha256.Sum256(bin)
	fakeRelease(t, bin, hex.EncodeToString(s[:]))
	path := filepath.Join(t.TempDir(), "devicetally")
	os.WriteFile(path, []byte("old agent"), 0o700)

	rel, err := Latest("me/devicetally")
	if err != nil || rel.Version != "9.9.9" {
		t.Fatal(rel, err)
	}
	// The app file of this kind of Mac, and none elsewhere. (The server has no such file here, so
	// what is installed is the plain download.)
	if mac := runtime.GOOS == "darwin"; (rel.App != "") != mac || mac && rel.App != API+"/app-"+runtime.GOARCH {
		t.Fatalf("app file %q", rel.App)
	}
	if signed, err := Install(rel, path); err != nil || signed {
		t.Fatal(signed, err)
	}
	if b, _ := os.ReadFile(path); string(b) != "new agent" {
		t.Fatalf("not replaced: %s", b)
	}
	if err := Rollback(path); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(path); string(b) != "old agent" {
		t.Fatalf("rollback failed: %s", b)
	}
}

// A download left by a try that was ended is not written over in place: macOS remembers the
// signature of a file that has run, and ends a program whose bytes no longer match it.
func TestInstallStartsFromANewFile(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("an open file cannot be removed there")
	}
	bin := []byte("new agent")
	s := sha256.Sum256(bin)
	fakeRelease(t, bin, hex.EncodeToString(s[:]))
	path := filepath.Join(t.TempDir(), "devicetally")
	os.WriteFile(path, []byte("old agent"), 0o700)
	os.WriteFile(path+".update", []byte("left over"), 0o700)
	left, err := os.Open(path + ".update") // held open, so that its place on the disk is not given out again
	if err != nil {
		t.Fatal(err)
	}
	defer left.Close()
	was, _ := left.Stat()
	rel, _ := Latest("me/devicetally")
	if _, err := Install(rel, path); err != nil {
		t.Fatal(err)
	}
	if now, err := os.Stat(path); err != nil || os.SameFile(was, now) {
		t.Fatalf("the left-over file was written over in place (%v)", err)
	}
	if b, _ := os.ReadFile(path); string(b) != "new agent" {
		t.Fatalf("installed %q", b)
	}
}

func TestRefusesBadChecksum(t *testing.T) {
	fakeRelease(t, []byte("tampered"), "0000000000000000000000000000000000000000000000000000000000000000")
	path := filepath.Join(t.TempDir(), "devicetally")
	os.WriteFile(path, []byte("old agent"), 0o700)
	rel, _ := Latest("me/devicetally")
	if _, err := Install(rel, path); err == nil {
		t.Fatal("installed a binary with a wrong checksum")
	}
	if b, _ := os.ReadFile(path); string(b) != "old agent" {
		t.Fatal("old binary was touched")
	}
}

func TestFromServer(t *testing.T) {
	r := FromServer("https://dt.example/", "0.3.0")
	if r.Binary != "https://dt.example/dl/"+AssetName(runtime.GOOS, runtime.GOARCH) || r.Sums != "https://dt.example/dl/checksums.txt" || r.Version != "0.3.0" {
		t.Fatalf("%+v", r)
	}
	// Only a Mac has an app file to take the tracker from.
	app := ""
	if runtime.GOOS == "darwin" {
		app = "https://dt.example/dl/" + AppAsset(runtime.GOOS, runtime.GOARCH)
	}
	if r.App != app {
		t.Fatalf("app file %q, want %q", r.App, app)
	}
}

func TestAppAsset(t *testing.T) {
	for _, c := range [][3]string{
		{"darwin", "arm64", "DeviceTally_aarch64.app.tar.gz"}, {"darwin", "amd64", "DeviceTally_x64.app.tar.gz"},
		{"linux", "amd64", ""}, {"windows", "arm64", ""},
	} {
		if got := AppAsset(c[0], c[1]); got != c[2] {
			t.Errorf("AppAsset(%s, %s) = %q, want %q", c[0], c[1], got, c[2])
		}
	}
}

// appFile is a release's app update file: the app, with the tracker inside.
func appFile(t *testing.T, tracker string) []byte {
	var buf bytes.Buffer
	zw := gzip.NewWriter(&buf)
	tw := tar.NewWriter(zw)
	for _, f := range [][2]string{
		{"DeviceTally.app/Contents/Info.plist", "<plist/>"},
		{"DeviceTally.app/Contents/MacOS/devicetally-app", "the app"},
		{"DeviceTally.app/Contents/MacOS/._devicetally", "a Finder file"},
		{"DeviceTally.app/Contents/MacOS/devicetally", tracker},
	} {
		if f[1] == "" {
			continue
		}
		tw.WriteHeader(&tar.Header{Name: f[0], Mode: 0o755, Size: int64(len(f[1])), Typeflag: tar.TypeReg})
		tw.Write([]byte(f[1]))
	}
	tw.Close()
	zw.Close()
	return buf.Bytes()
}

// On a Mac the tracker comes out of the release's app, where it is signed, and the plain download
// is what is left when the app file is missing, has no tracker, or its tracker is not DeviceTally's.
func TestInstallTakesTheSignedTrackerFromTheApp(t *testing.T) {
	plain := []byte("plain tracker")
	sum := sha256.Sum256(plain)
	fakeRelease(t, plain, hex.EncodeToString(sum[:]))
	checked := verify
	t.Cleanup(func() { verify = checked })
	verify = func(path, version string) error {
		if b, _ := os.ReadFile(path); string(b) != "signed tracker" || version != "9.9.9" {
			return errors.New("not signed by DeviceTally")
		}
		return nil
	}
	for name, c := range map[string]struct {
		app    []byte
		status int
		want   string
	}{
		"signed":         {appFile(t, "signed tracker"), 200, "signed tracker"},
		"another's":      {appFile(t, "somebody else's"), 200, "plain tracker"},
		"no tracker":     {appFile(t, ""), 200, "plain tracker"},
		"not an archive": {[]byte("<html>Not found</html>"), 200, "plain tracker"},
		"no such file":   {nil, 404, "plain tracker"},
		"not allowed":    {nil, 403, "plain tracker"},
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(c.status)
			w.Write(c.app)
		}))
		path := filepath.Join(t.TempDir(), "devicetally")
		os.WriteFile(path, []byte("old tracker"), 0o700)
		rel, err := Latest("me/devicetally")
		if err != nil {
			t.Fatal(err)
		}
		rel.App = srv.URL
		signed, err := Install(rel, path)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		srv.Close()
		if b, _ := os.ReadFile(path); string(b) != c.want || signed != (c.want == "signed tracker") {
			t.Errorf("%s: installed %q (signed: %v), want %q", name, b, signed, c.want)
		}
		if b, _ := os.ReadFile(path + ".old"); string(b) != "old tracker" {
			t.Errorf("%s: the tracker before was not kept: %q", name, b)
		}
		if _, err := os.Stat(path + ".update"); err == nil {
			t.Errorf("%s: a half-made file was left behind", name)
		}
	}
}

// Without a plain download to fall back on, a tracker that is not DeviceTally's is not installed.
func TestInstallRefusesAnUnsignedTrackerFromTheApp(t *testing.T) {
	fakeRelease(t, []byte("tampered"), "0000000000000000000000000000000000000000000000000000000000000000")
	checked := verify
	t.Cleanup(func() { verify = checked })
	verify = func(string, string) error { return errors.New("not signed by DeviceTally") }
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write(appFile(t, "somebody else's")) }))
	defer srv.Close()
	path := filepath.Join(t.TempDir(), "devicetally")
	os.WriteFile(path, []byte("old tracker"), 0o700)
	rel, _ := Latest("me/devicetally")
	rel.App = srv.URL
	if _, err := Install(rel, path); err == nil {
		t.Fatal("installed a tracker that nothing vouches for")
	}
	if b, _ := os.ReadFile(path); string(b) != "old tracker" {
		t.Fatalf("the tracker in place was touched: %q", b)
	}
}

// An app file that could not be had just now is not made up for with the plain build, which macOS
// would take for a new program: the tracker stays as it is until the next look. "Just now" is a
// line that drops, a server's bad moment (a DeviceTally server answers 502 when its own fetch from
// GitHub failed), and a file that ends before its end.
func TestABrokenDownloadIsNotReplacedByThePlainBuild(t *testing.T) {
	plain := []byte("plain tracker")
	sum := sha256.Sum256(plain)
	fakeRelease(t, plain, hex.EncodeToString(sum[:]))
	whole := appFile(t, "signed tracker")
	answer := func(h http.HandlerFunc) string {
		srv := httptest.NewServer(h)
		t.Cleanup(srv.Close)
		return srv.URL
	}
	status := func(code int) string {
		return answer(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(code) })
	}
	gone := httptest.NewServer(http.NotFoundHandler())
	gone.Close() // nothing answers there
	for name, url := range map[string]string{
		"cut off half way": answer(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Length", "1000") // and then the line drops
			w.Write([]byte("the first bytes"))
		}),
		// An answer without a stated length that stops early looks whole to HTTP.
		"ends early, unnoticed":   answer(func(w http.ResponseWriter, r *http.Request) { w.Write(whole[:len(whole)/2]) }),
		"ends in its first bytes": answer(func(w http.ResponseWriter, r *http.Request) { w.Write(whole[:5]) }),
		"nothing in it":           status(200),
		"no answer":               gone.URL,
		"the server's bad moment": status(502),
		"the server fell over":    status(500),
		"too many requests":       status(429),
	} {
		path := filepath.Join(t.TempDir(), "devicetally")
		os.WriteFile(path, []byte("signed tracker of before"), 0o700)
		rel, err := Latest("me/devicetally")
		if err != nil {
			t.Fatal(err)
		}
		rel.App = url
		if _, err := Install(rel, path); !errors.Is(err, ErrLater) {
			t.Fatalf("%s: %v, want ErrLater", name, err)
		}
		if b, _ := os.ReadFile(path); string(b) != "signed tracker of before" {
			t.Errorf("%s: the tracker in place was replaced by %q", name, b)
		}
		for _, f := range []string{path + ".old", path + ".update"} {
			if _, err := os.Stat(f); err == nil {
				t.Errorf("%s: %s was left behind", name, filepath.Base(f))
			}
		}
	}
}

// The app's tracker is taken when it says the release's version, or a newer one (the server's
// view of the newest release can change between its two answers); never an older one.
func TestIsRelease(t *testing.T) {
	for _, c := range []struct {
		got, version string
		want         bool
	}{{"2.7.0", "2.7.0", true}, {"2.7.1", "2.7.0", true}, {"2.6.0", "2.7.0", false}, {"", "2.7.0", false}, {"dev", "2.7.0", false}, {"0.0.0-dev", "2.7.0", false}} {
		if isRelease(c.got, c.version) != c.want {
			t.Errorf("a tracker that says %q for release %s: want %v", c.got, c.version, c.want)
		}
	}
}

func TestNewer(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{{"0.2.0", "0.1.9", true}, {"0.1.0", "0.1.0", false}, {"1.0.0", "0.9.9", true}, {"0.1.10", "0.1.9", true}, {"v0.1.0", "0.2.0", false}} {
		if Newer(c.a, c.b) != c.want {
			t.Errorf("Newer(%s, %s) != %v", c.a, c.b, c.want)
		}
	}
}
