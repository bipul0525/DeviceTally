// Package alert sends alerts from this computer straight to the person's own channels (Telegram,
// ntfy, Slack, Discord, a webhook) as set in channels.json, with no DeviceTally server between.
package alert

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"devicetally/agent/internal/netx"
)

type Telegram struct {
	Token string `json:"token"`
	Chat  string `json:"chat"`
}

type Ntfy struct {
	Server string `json:"server"`
	Topic  string `json:"topic"`
	Token  string `json:"token"`
}

type Hook struct {
	URL    string `json:"url"`
	Secret string `json:"secret,omitempty"`
}

// Channels is channels.json, written by the app. Missing or empty entries are off.
type Channels struct {
	Telegram    Telegram `json:"telegram"`
	Ntfy        Ntfy     `json:"ntfy"`
	Slack       Hook     `json:"slack"`
	Discord     Hook     `json:"discord"`
	Webhook     Hook     `json:"webhook"`
	Approve     bool     `json:"approve"`      // from the phone, while away
	ApproveHere bool     `json:"approve_here"` // from a card on this computer, while at it
	Reply       bool     `json:"reply"`        // a reply in the Telegram chat tells the agent what to do next
}

func Path(dir string) string { return filepath.Join(dir, "channels.json") }

func Load(dir string) Channels {
	var c Channels
	if b, err := os.ReadFile(Path(dir)); err == nil {
		json.Unmarshal(b, &c)
	}
	return c
}

// Names lists the channels that are set up, in a fixed order.
func (c Channels) Names() []string {
	var out []string
	for _, n := range []string{"telegram", "ntfy", "slack", "discord", "webhook"} {
		if c.on(n) {
			out = append(out, n)
		}
	}
	return out
}

func (c Channels) on(name string) bool {
	switch name {
	case "telegram":
		return c.Telegram.Token != "" && c.Telegram.Chat != ""
	case "ntfy":
		return c.Ntfy.Topic != ""
	case "slack":
		return c.Slack.URL != ""
	case "discord":
		return c.Discord.URL != ""
	case "webhook":
		return c.Webhook.URL != ""
	}
	return false
}

// Message is one alert. Text is what people read; the rest goes to webhooks as is.
type Message struct {
	Event    string `json:"event"`
	Project  string `json:"project"`
	Tool     string `json:"tool"`
	Computer string `json:"computer"`
	Prompt   string `json:"prompt"`
	WaitingS int64  `json:"waiting_s"`
	TookS    int64  `json:"took_s"`
	Text     string `json:"text"`
	At       int64  `json:"at"`

	// For Telegram only, never in the webhook's JSON: the agent it is about ("" = none), its own
	// text when that says more than Text, and whether to put the usual next steps under it as buttons.
	Session  string `json:"-"`
	Telegram string `json:"-"`
	Next     bool   `json:"-"`
}

// Timeout is how long each channel gets.
var Timeout = 10 * time.Second

// httpClient has no timeout of its own: every call carries a context deadline.
var httpClient = netx.Client(0)

// TelegramAPI is the Bot API base URL (tests point it at a fake server).
var TelegramAPI = "https://api.telegram.org"

// Send delivers m to the named channels at once and names every one that failed.
func Send(c Channels, names []string, m Message) error {
	errs := map[string]error{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, n := range names {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(context.Background(), Timeout)
			defer cancel()
			err := send(ctx, c, n, m)
			if err != nil {
				mu.Lock()
				errs[n] = err
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if len(errs) == 0 {
		return nil
	}
	var parts []string
	for n, err := range errs {
		parts = append(parts, n+": "+err.Error())
	}
	sort.Strings(parts)
	return fmt.Errorf("couldn't send the alert to %s", strings.Join(parts, "; "))
}

func send(ctx context.Context, c Channels, name string, m Message) error {
	if !c.on(name) {
		return fmt.Errorf("not set up (add it in the DeviceTally app: Alerts)")
	}
	switch name {
	case "telegram":
		text := m.Text
		if m.Telegram != "" {
			text = m.Telegram
		}
		if m.Session != "" {
			if m.Next {
				return SendAgent(ctx, c.Telegram, m.Session, text, "Carry on", "Run the tests", "Commit this")
			}
			return SendAgent(ctx, c.Telegram, m.Session, text)
		}
		_, err := sendTelegram(ctx, c.Telegram, text, map[bool]string{true: "test"}[m.Event == "test"])
		return err
	case "ntfy":
		title, body, _ := strings.Cut(m.Text, "\n")
		if body == "" {
			body = title
		}
		return ntfyPublish(ctx, c.Ntfy, map[string]any{"title": title, "message": body, "tags": []string{tags[m.Event]}})
	case "slack":
		return post(ctx, c.Slack.URL, map[string]string{"text": m.Text}, nil)
	case "discord":
		return post(ctx, c.Discord.URL, map[string]string{"content": m.Text}, nil)
	default: // webhook
		b, _ := json.Marshal(m)
		h := http.Header{}
		if c.Webhook.Secret != "" {
			mac := hmac.New(sha256.New, []byte(c.Webhook.Secret))
			mac.Write(b)
			h.Set("X-DeviceTally-Signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
		}
		return post(ctx, c.Webhook.URL, json.RawMessage(b), h)
	}
}

var tags = map[string]string{"done": "white_check_mark", "needs_you": "warning", "long": "hourglass_flowing_sand", "limit": "chart_with_upwards_trend", "test": "test_tube"}

// post sends body as JSON and decodes a JSON answer into out (if given). Non-2xx is an error.
func post(ctx context.Context, url string, body any, h http.Header, out ...any) error {
	b, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(b))
	if err != nil {
		return err
	}
	for k, v := range h {
		req.Header[k] = v
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := httpClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		msg, _ := io.ReadAll(io.LimitReader(res.Body, 300))
		return fmt.Errorf("%s %s", res.Status, strings.TrimSpace(string(msg)))
	}
	if len(out) > 0 && out[0] != nil {
		return json.NewDecoder(res.Body).Decode(out[0])
	}
	return nil
}

// telegram calls a Bot API method; out receives the "result".
func telegram(ctx context.Context, token, method string, body, out any) error {
	var r struct {
		OK          bool            `json:"ok"`
		Description string          `json:"description"`
		Result      json.RawMessage `json:"result"`
	}
	if err := post(ctx, TelegramAPI+"/bot"+token+"/"+method, body, nil, &r); err != nil {
		return errors.New(strings.ReplaceAll(err.Error(), token, "…")) // the address holds the bot's token
	}
	if !r.OK {
		return fmt.Errorf("%s", r.Description)
	}
	if out != nil {
		return json.Unmarshal(r.Result, out)
	}
	return nil
}

func ntfyServer(n Ntfy) string {
	if n.Server == "" {
		return "https://ntfy.sh"
	}
	return strings.TrimRight(n.Server, "/")
}

func ntfyAuth(n Ntfy) http.Header {
	h := http.Header{}
	if n.Token != "" {
		h.Set("Authorization", "Bearer "+n.Token)
	}
	return h
}

// ntfyPublish posts a JSON message (ntfy's JSON publishing: the topic goes in the body).
func ntfyPublish(ctx context.Context, n Ntfy, msg map[string]any) error {
	msg["topic"] = n.Topic
	return post(ctx, ntfyServer(n)+"/", msg, ntfyAuth(n))
}
