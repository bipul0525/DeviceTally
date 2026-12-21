package alert

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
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

// Ask sends text with Allow / Deny to the phone (Telegram if set up, else ntfy) and waits for the
// answer until ctx ends. answered is false on timeout or any error: the terminal asks as usual.
// Cancel ctx with ErrMoved when the person is back at the computer.
func Ask(ctx context.Context, c Channels, text string) (allow, answered bool) {
	var err error
	if c.on("telegram") {
		allow, answered, err = askTelegram(ctx, c.Telegram, text)
	} else if c.on("ntfy") {
		allow, answered, err = askNtfy(ctx, c.Ntfy, text)
	}
	return allow, answered && err == nil
}

func nonce(bytes int) string {
	b := make([]byte, bytes)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// ErrMoved ends an Ask because the person is back at the computer: the request is asked there.
var ErrMoved = errors.New("back at the computer")

// AskDir is where the Telegram requests waiting on this computer meet ("" = the temp folder).
// Telegram hands a bot's button presses to one reader at a time, so one of the waiting requests
// reads for all of them and leaves each answer here for the request it belongs to.
var AskDir string

// askAge: a press older than this for a request nobody here waits for is dropped. A newer one is
// left unread: it may answer a request from another computer that uses the same bot.
const askAge = 45 * time.Minute

var askPoll, askLockStale = 10, 20 * time.Second // one read of Telegram (s); a reader that died

func askDir(t Telegram) string {
	dir := AskDir
	if dir == "" {
		dir = filepath.Join(os.TempDir(), "devicetally-ask")
	}
	sum := sha256.Sum256([]byte(t.Token))
	return filepath.Join(dir, hex.EncodeToString(sum[:6]))
}

func pause(ctx context.Context, d time.Duration) {
	select {
	case <-ctx.Done():
	case <-time.After(d):
	}
}

// askTelegram sends the request with two inline buttons and waits for a press of one of them, in
// the configured chat only, carrying this request's nonce.
func askTelegram(ctx context.Context, t Telegram, text string) (bool, bool, error) {
	id, dir := nonce(8), askDir(t)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return false, false, err
	}
	waiting, answer, lock := filepath.Join(dir, id+".wait"), filepath.Join(dir, id), filepath.Join(dir, "lock")
	os.WriteFile(waiting, nil, 0o600)
	defer os.Remove(answer)
	defer os.Remove(waiting)
	var sent struct {
		MessageID int64 `json:"message_id"`
	}
	keyboard := map[string]any{"inline_keyboard": [][]map[string]string{{
		{"text": "Allow", "callback_data": id + ":allow"}, {"text": "Deny", "callback_data": id + ":deny"},
	}}}
	if err := telegram(ctx, t.Token, "sendMessage", map[string]any{"chat_id": t.Chat, "text": text, "reply_markup": keyboard}, &sent); err != nil {
		return false, false, err
	}
	// Show the outcome in place of the buttons (with its own time: ctx may have ended).
	finish := func(outcome string) {
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		telegram(c, t.Token, "editMessageText", map[string]any{"chat_id": t.Chat, "message_id": sent.MessageID, "text": text + "\n\n" + outcome}, nil)
	}
	for {
		if b, err := os.ReadFile(answer); err == nil {
			allow := string(b) == "allow"
			finish(askOutcome(allow))
			return allow, true, nil
		}
		if ctx.Err() != nil {
			switch context.Cause(ctx) {
			case ErrMoved:
				finish("↩ You're back: asked at the computer")
			case context.Canceled:
				finish("Answered at the computer")
			default:
				finish("⌛ No answer: asked at the computer")
			}
			return false, false, ctx.Err()
		}
		// One request reads Telegram at a time; the others look for their answer meanwhile.
		if os.Mkdir(lock, 0o700) != nil {
			if fi, err := os.Stat(lock); err == nil && time.Since(fi.ModTime()) > askLockStale {
				os.Remove(lock)
			}
			pause(ctx, 300*time.Millisecond)
			continue
		}
		held, err := pollTelegram(ctx, t, dir)
		os.Remove(lock)
		if held || (err != nil && ctx.Err() == nil) {
			pause(ctx, 2*time.Second) // an answer left for another computer, or Telegram not reachable: again soon
		}
	}
}

func askOutcome(allow bool) string {
	return map[bool]string{true: "✓ Allowed", false: "✗ Denied"}[allow]
}

// pollTelegram reads the bot's button presses once and files each answer under its request.
// held: a press was left unread for another computer.
func pollTelegram(ctx context.Context, t Telegram, dir string) (held bool, err error) {
	var offset int64
	if b, err := os.ReadFile(filepath.Join(dir, "offset")); err == nil {
		offset, _ = strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64)
	}
	wait := askPoll
	if dl, ok := ctx.Deadline(); ok {
		wait = min(wait, max(1, int(time.Until(dl).Seconds())))
	}
	var updates []struct {
		UpdateID int64 `json:"update_id"`
		Callback *struct {
			ID      string `json:"id"`
			Data    string `json:"data"`
			Message struct {
				Date int64 `json:"date"`
				Chat struct {
					ID int64 `json:"id"`
				} `json:"chat"`
			} `json:"message"`
		} `json:"callback_query"`
	}
	if err := telegram(ctx, t.Token, "getUpdates", map[string]any{"offset": offset, "timeout": wait, "allowed_updates": []string{"callback_query"}}, &updates); err != nil {
		return false, err
	}
	reply := func(id, text string) {
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		telegram(c, t.Token, "answerCallbackQuery", map[string]any{"callback_query_id": id, "text": text}, nil)
	}
	for _, u := range updates {
		if cb := u.Callback; cb != nil && strconv.FormatInt(cb.Message.Chat.ID, 10) == strings.TrimSpace(t.Chat) {
			id, answer, _ := strings.Cut(cb.Data, ":")
			known := func(name string) bool { _, err := os.Stat(filepath.Join(dir, name)); return err == nil }
			switch {
			case answer != "allow" && answer != "deny", strings.ContainsAny(id, `/\.`), id == "":
			case known(id + ".wait"):
				if !known(id) {
					os.WriteFile(filepath.Join(dir, id+".tmp"), []byte(answer), 0o600)
					os.Rename(filepath.Join(dir, id+".tmp"), filepath.Join(dir, id))
					reply(cb.ID, askOutcome(answer == "allow"))
				}
			case time.Since(time.Unix(cb.Message.Date, 0)) < askAge:
				held = true // not asked from here: maybe from another computer with the same bot
			default:
				reply(cb.ID, "This request is over")
			}
		}
		if !held {
			offset = u.UpdateID + 1
		}
	}
	os.WriteFile(filepath.Join(dir, "offset"), []byte(strconv.FormatInt(offset, 10)), 0o600)
	return held, nil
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
