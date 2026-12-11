package alert

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// CanAsk reports whether a phone can be asked: Telegram or ntfy set up.
func (c Channels) CanAsk() bool { return c.on("telegram") || c.on("ntfy") }

// Ask sends text with Allow / Deny to the phone (Telegram if set up, else ntfy) and waits for the
// answer until ctx ends. answered is false on timeout or any error: the terminal asks as usual.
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

// askTelegram sends the request with two inline buttons and long-polls getUpdates for a press of
// one of them, in the configured chat only, carrying this request's nonce.
func askTelegram(ctx context.Context, t Telegram, text string) (bool, bool, error) {
	id := nonce(8)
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
	var offset int64
	for {
		wait := 25
		if dl, ok := ctx.Deadline(); ok {
			wait = min(wait, max(1, int(time.Until(dl).Seconds())))
		}
		var updates []struct {
			UpdateID int64 `json:"update_id"`
			Callback *struct {
				ID      string `json:"id"`
				Data    string `json:"data"`
				Message struct {
					Chat struct {
						ID int64 `json:"id"`
					} `json:"chat"`
				} `json:"message"`
			} `json:"callback_query"`
		}
		err := telegram(ctx, t.Token, "getUpdates", map[string]any{"offset": offset, "timeout": wait, "allowed_updates": []string{"callback_query"}}, &updates)
		if ctx.Err() != nil {
			finish("⌛ No answer: asked in the terminal")
			return false, false, ctx.Err()
		}
		if err != nil {
			return false, false, err
		}
		for _, u := range updates {
			offset = u.UpdateID + 1
			cb := u.Callback
			if cb == nil || strconv.FormatInt(cb.Message.Chat.ID, 10) != strings.TrimSpace(t.Chat) {
				continue
			}
			answer, ok := strings.CutPrefix(cb.Data, id+":")
			if !ok {
				continue
			}
			allow := answer == "allow"
			outcome := map[bool]string{true: "✓ Allowed", false: "✗ Denied"}[allow]
			c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			telegram(c, t.Token, "answerCallbackQuery", map[string]any{"callback_query_id": cb.ID, "text": outcome}, nil)
			cancel()
			finish(outcome)
			return allow, true, nil
		}
	}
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
