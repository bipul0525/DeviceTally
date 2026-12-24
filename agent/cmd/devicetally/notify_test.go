package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
)

func TestCommandsAPersonSitsInAreNoNews(t *testing.T) {
	for _, cmd := range []string{"vim main.go", "nvim", "ssh box", "claude", "FOO=1 claude --resume", "sudo htop", "git commit", "git log --oneline", "python3", "/usr/bin/less notes.txt", "man ls", ""} {
		if !satIn(cmd) {
			t.Errorf("%q should be skipped", cmd)
		}
	}
	for _, cmd := range []string{"npm run build", "cargo test", "git push", "git clone https://x/y", "python3 train.py", "make -j8", "sudo make install", "CI=1 npm test", "./deploy.sh"} {
		if satIn(cmd) {
			t.Errorf("%q should be told", cmd)
		}
	}
}

func TestCommandNotice(t *testing.T) {
	got := commandNotice("npm   run build", 0, 134, "/work/web-app")
	want := notice{What: "ok", Title: "npm run build finished", Body: "in web-app · took 2 min"}
	if got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
	got = commandNotice("cargo test", 101, 48, "/work/api")
	want = notice{What: "failed", Title: "cargo test failed", Body: "in api · exit 101 · took 48 s"}
	if got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
	// No folder, no time: only what is known.
	if got := commandNotice("x", 0, 0, ""); got.Body != "" {
		t.Errorf("body = %q", got.Body)
	}
	if n := commandNotice(strings.Repeat("a", 200), 0, 0, ""); len([]rune(n.Title)) > 60+len(" finished") {
		t.Errorf("title not cut: %d", len([]rune(n.Title)))
	}
	for s, want := range map[int64]string{5: "5 s", 59: "59 s", 60: "1 min", 134: "2 min", 3599: "60 min", 3600: "1 h", 9000: "3 h"} {
		if got := tookText(s); got != want {
			t.Errorf("tookText(%d) = %q, want %q", s, got, want)
		}
	}
}

func TestFlagsMayFollowTheText(t *testing.T) {
	for _, c := range []struct{ in, want []string }{
		{[]string{"make build", "--status", "2"}, []string{"--status", "2", "--", "make build"}},
		{[]string{"--status", "0", "--took", "31", "--", "-f", "x"}, []string{"--status", "0", "--took", "31", "--", "-f", "x"}},
		{[]string{"--from-shell", "a", "b"}, []string{"--from-shell", "--", "a", "b"}},
	} {
		if got := flagsFirst(c.in, "title", "status", "took"); !reflect.DeepEqual(got, c.want) {
			t.Errorf("flagsFirst(%v) = %v, want %v", c.in, got, c.want)
		}
	}
}

// The app's side of it: one line in, one line out.
func fakeApp(t *testing.T, dir string, reply string) chan map[string]any {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	os.WriteFile(filepath.Join(dir, "app.json"), []byte(fmt.Sprintf(`{"port":%d,"token":"tok","notify":true}`, l.Addr().(*net.TCPAddr).Port)), 0o600)
	got := make(chan map[string]any, 1)
	go func() {
		c, err := l.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		line, _ := bufio.NewReader(c).ReadBytes('\n')
		var v map[string]any
		json.Unmarshal(line, &v)
		got <- v
		fmt.Fprintln(c, reply)
	}()
	return got
}

func TestTellApp(t *testing.T) {
	dir := t.TempDir()
	if _, err := tellApp(dir, notice{Title: "x"}); err != errNoApp {
		t.Errorf("no app: err = %v", err)
	}
	got := fakeApp(t, dir, `{"shown":true}`)
	shown, err := tellApp(dir, notice{What: "ok", Title: "make finished", Body: "in x", Front: "com.apple.Terminal"})
	if err != nil || !shown {
		t.Fatalf("shown = %v, err = %v", shown, err)
	}
	v := <-got
	n, _ := v["notify"].(map[string]any)
	if v["token"] != "tok" || n["title"] != "make finished" || n["what"] != "ok" || n["front"] != "com.apple.Terminal" {
		t.Errorf("sent %v", v)
	}
	// Quiet hours, or its window is in front: not an error.
	fakeApp(t, dir, `{"shown":false}`)
	if shown, err := tellApp(dir, notice{Title: "x"}); err != nil || shown {
		t.Errorf("shown = %v, err = %v", shown, err)
	}
	// An app from before 2.5 would take the line for a permission prompt: it is not sent one.
	os.WriteFile(filepath.Join(dir, "app.json"), []byte(`{"port":1,"token":"tok"}`), 0o600)
	if _, err := tellApp(dir, notice{Title: "x"}); err != errOldApp {
		t.Errorf("old app: err = %v", err)
	}
}

func TestShellHookLineInZshrc(t *testing.T) {
	rc := filepath.Join(t.TempDir(), ".zshrc")
	// Off with no file: still no file.
	if err := setShellHook(rc, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(rc); !os.IsNotExist(err) {
		t.Fatal("a file was made for nothing")
	}
	os.WriteFile(rc, []byte("export EDITOR=vim\nalias gs='git status'"), 0o600) // no newline at the end
	line := hookLine("/Users/a b/.devicetally/bin/devicetally", 30)
	if err := setShellHook(rc, line); err != nil {
		t.Fatal(err)
	}
	// Again, with another threshold: still one line of ours, the rest untouched.
	if err := setShellHook(rc, hookLine("/Users/a b/.devicetally/bin/devicetally", 60)); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(rc)
	want := "export EDITOR=vim\nalias gs='git status'\n" + `if [ -x '/Users/a b/.devicetally/bin/devicetally' ]; then eval "$('/Users/a b/.devicetally/bin/devicetally' shell-hook zsh --over 60)"; fi ` + hookMark + "\n"
	if string(b) != want {
		t.Errorf("got:\n%s\nwant:\n%s", b, want)
	}
	if on, over := shellHookStatus(rc); !on || over != 60 {
		t.Errorf("status = %v, %d", on, over)
	}
	// (Windows has no such permission bits to keep.)
	if info, _ := os.Stat(rc); runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Errorf("mode changed to %v", info.Mode().Perm())
	}
	if err := setShellHook(rc, ""); err != nil {
		t.Fatal(err)
	}
	b, _ = os.ReadFile(rc)
	if string(b) != "export EDITOR=vim\nalias gs='git status'\n" {
		t.Errorf("after off: %q", b)
	}
	if on, _ := shellHookStatus(rc); on {
		t.Error("still on")
	}
}

func TestTheHookIsValidZsh(t *testing.T) {
	if _, err := os.Stat("/bin/zsh"); err != nil {
		t.Skip("no zsh here")
	}
	// zsh reads it without a complaint (-n: parse only).
	f := filepath.Join(t.TempDir(), "hook.zsh")
	os.WriteFile(f, []byte(fmt.Sprintf(zshHook, 30, shellQuote("/tmp/it's here/devicetally"))+hookLine("/tmp/it's here/devicetally", 30)+"\n"), 0o600)
	if out, err := exec.Command("/bin/zsh", "-n", f).CombinedOutput(); err != nil {
		t.Errorf("zsh -n: %v\n%s", err, out)
	}
}

func TestZshrcFollowsZdotdirFromZshenv(t *testing.T) {
	if _, err := exec.LookPath("zsh"); err != nil {
		t.Skip("no zsh here")
	}
	// ZDOTDIR set where it usually is, in ~/.zshenv, and not in this process's environment
	// (as for the app, which was not started from a shell).
	home, dots := t.TempDir(), t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("ZDOTDIR", "")
	os.Unsetenv("ZDOTDIR")
	if got := zshrc(); got != filepath.Join(home, ".zshrc") {
		t.Errorf("without ZDOTDIR: %s", got)
	}
	os.WriteFile(filepath.Join(home, ".zshenv"), []byte("export ZDOTDIR="+shellQuote(dots)+"\n"), 0o600)
	if got := zshrc(); got != filepath.Join(dots, ".zshrc") {
		t.Errorf("with ZDOTDIR in .zshenv: %s, want it in %s", got, dots)
	}
}
