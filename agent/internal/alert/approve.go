package alert

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// CanAsk reports whether a phone can be asked: Telegram or ntfy set up.
func (c Channels) CanAsk() bool { return c.on("telegram") || c.on("ntfy") }

// Answer is what was answered on the phone. Said: the words typed instead of a press (Telegram):
// with a Deny, what to do instead.
type Answer struct {
	Allow bool
	Said  string
}

// Ask sends text with Allow / Deny to the phone (Telegram if set up, else ntfy) and waits for the
// answer until ctx ends. answered is false on timeout or any error: the terminal asks as usual.
// Cancel ctx with ErrMoved when the person is back at the computer.
func Ask(ctx context.Context, c Channels, text string) (a Answer, answered bool) {
	if c.on("telegram") {
		got, err := askTelegram(ctx, c.Telegram, text, func(id string) [][][2]string {
			return [][][2]string{{{"Allow", id + ":allow"}, {"Deny", id + ":deny"}}}
		}, askOutcome)
		said, typed := strings.CutPrefix(got, "text:")
		switch {
		case err != nil:
			return a, false
		case !typed:
			return Answer{Allow: got == "allow"}, true
		case saysYes[strings.ToLower(strings.Trim(said, " .!"))]:
			return Answer{Allow: true}, true
		}
		return Answer{Said: said}, true
	}
	if c.on("ntfy") {
		allow, ok, err := askNtfy(ctx, c.Ntfy, text)
		return Answer{Allow: allow}, ok && err == nil
	}
	return a, false
}

// saysYes: the only typed replies to a permission request that allow it. Any other text denies it
// and goes to the agent as what to do instead, as it does in the terminal.
var saysYes = map[string]bool{"yes": true, "y": true, "ok": true, "okay": true, "allow": true, "approve": true, "approved": true, "👍": true}

// Choose asks a question with options on Telegram and waits as Ask does. It returns the options
// picked (their places in the list; several by number, "1, 3", when multi is set), or none and what
// was typed in reply.
func Choose(ctx context.Context, t Telegram, text string, options []string, multi bool) (picked []int, said string, ok bool) {
	got, err := askTelegram(ctx, t, text, func(id string) (rows [][][2]string) {
		if multi {
			return nil
		}
		for i, o := range options {
			rows = append(rows, [][2]string{{short(o, 60), id + ":" + strconv.Itoa(i+1)}})
		}
		return rows
	}, func(answer string) string {
		picked, said := pick(answer, options, multi)
		for i, n := range picked {
			said += map[bool]string{true: ", "}[i > 0] + options[n]
		}
		return "✓ " + said
	})
	if err != nil {
		return nil, "", false
	}
	picked, said = pick(got, options, multi)
	return picked, said, true
}

// pick turns an answer into the options it names: a button's number, an option typed as it is, a
// number typed in reply, or numbers ("1, 3") where several may be chosen; anything else typed is
// the answer itself.
func pick(answer string, options []string, multi bool) (picked []int, own string) {
	said, typed := strings.CutPrefix(answer, "text:")
	for i, o := range options {
		if typed && strings.EqualFold(o, said) {
			return []int{i}, "" // "3" where 3 is an option, not the third one
		}
	}
	for _, f := range strings.FieldsFunc(said, func(r rune) bool { return r == ',' || r == ' ' }) {
		n, err := strconv.Atoi(f)
		if err != nil || n < 1 || n > len(options) || (len(picked) > 0 && !multi) {
			return nil, said
		}
		picked = append(picked, n-1)
	}
	if len(picked) == 0 {
		return nil, said
	}
	return picked, ""
}

func short(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n-1]) + "…"
	}
	return s
}

// ErrMoved ends an Ask because the person is back at the computer: the request is asked there.
// ErrOff ends it because the phone was turned off for this, or set up anew.
var (
	ErrMoved = errors.New("back at the computer")
	ErrOff   = errors.New("turned off")
)

// askTelegram sends the request with its buttons and waits for a press of one of them, or a typed
// reply ("text:…"), in the configured chat only. The message then says how it ended.
func askTelegram(ctx context.Context, t Telegram, text string, buttons func(id string) [][][2]string, outcome func(string) string) (string, error) {
	id, dir := nonce(8), askDir(t)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	waiting, answer := filepath.Join(dir, id+".wait"), filepath.Join(dir, id)
	os.WriteFile(waiting, nil, 0o600)
	defer os.Remove(answer)
	defer os.Remove(waiting)
	message, err := sendTelegram(ctx, t, text, "ask:"+id, buttons(id)...)
	if err != nil {
		return "", err
	}
	// Show the outcome in place of the buttons (with its own time: ctx may have ended).
	finish := func(line string) {
		say(t, "editMessageText", map[string]any{"chat_id": t.Chat, "message_id": message, "text": text + "\n\n" + line})
	}
	free := time.Now() // since when nobody reads the chat
	for {
		if b, err := os.ReadFile(answer); err == nil {
			got := string(b)
			finish(outcome(got))
			return got, nil
		}
		if ctx.Err() != nil {
			switch context.Cause(ctx) {
			case ErrMoved:
				finish("↩ You're back: asked at the computer")
			case ErrOff:
				finish("Asked at the computer")
			case context.Canceled:
				finish("Answered at the computer")
			default:
				finish("⌛ No answer: asked at the computer")
			}
			return "", ctx.Err()
		}
		// One process reads Telegram at a time; the others look for their answer meanwhile.
		if exists(filepath.Join(dir, "lock")) {
			free = time.Now()
		}
		if Standby && time.Since(free) < standby {
			pause(ctx, 300*time.Millisecond)
			continue
		}
		release, ok := acquire(dir)
		if !ok {
			pause(ctx, 300*time.Millisecond)
			continue
		}
		held, err := pollTelegram(ctx, t, dir, askPoll)
		release()
		if held || (err != nil && ctx.Err() == nil) {
			pause(ctx, 2*time.Second) // left for another computer, or Telegram not reachable: again soon
		}
	}
}

func askOutcome(answer string) string {
	switch said, typed := strings.CutPrefix(answer, "text:"); {
	case answer == "allow", typed && saysYes[strings.ToLower(strings.Trim(said, " .!"))]:
		return "✓ Allowed"
	case answer == "deny":
		return "✗ Denied"
	case typed:
		return "✗ Denied, and told: " + short(said, 200)
	}
	return "✓"
}

// askNtfy publishes the request with two http actions that post "allow" or "deny" to a fresh
// random 128-bit reply topic on the same server, then listens on that topic.
func askNtfy(ctx context.Context, n Ntfy, text string) (bool, bool, error) {
	reply := ntfyServer(n) + "/" + nonce(16)
	since := time.Now().Unix()
	action := func(label, body string) map[string]any {
		a := map[string]any{"action": "http", "label": label, "url": reply, "method": "POST", "body": body, "clear": true}
		if n.Token != "" {
			a["headers"] = map[string]string{"Authorization": "Bearer " + n.Token}
		}
		return a
	}
	title, body, _ := strings.Cut(text, "\n")
	if body == "" {
		body = title
	}
	msg := map[string]any{"title": title, "message": body, "tags": []string{"question"}, "priority": 4,
		"actions": []any{action("Allow", "allow"), action("Deny", "deny")}}
	if err := ntfyPublish(ctx, n, msg); err != nil {
		return false, false, err
	}
	for ctx.Err() == nil {
		// The JSON stream of the reply topic (since the request was sent); reconnect if it ends.
		req, _ := http.NewRequestWithContext(ctx, "GET", fmt.Sprintf("%s/json?since=%d", reply, since), nil)
		req.Header = ntfyAuth(n)
		res, err := httpClient.Do(req)
		if err != nil {
			return false, false, err
		}
		if res.StatusCode != http.StatusOK {
			res.Body.Close()
			return false, false, fmt.Errorf("ntfy: %s", res.Status)
		}
		sc := bufio.NewScanner(res.Body)
		for sc.Scan() {
			var m struct {
				Event   string `json:"event"`
				Message string `json:"message"`
			}
			json.Unmarshal(sc.Bytes(), &m)
			if m.Event == "message" && (m.Message == "allow" || m.Message == "deny") {
				res.Body.Close()
				return m.Message == "allow", true, nil
			}
		}
		res.Body.Close()
		select {
		case <-ctx.Done():
		case <-time.After(time.Second):
		}
	}
	return false, false, ctx.Err()
}
