package alert

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// recorder is a fake for every channel: it keeps each request's path, headers and body.
type recorder struct {
	mu   sync.Mutex
	reqs map[string][]*http.Request
	body map[string][]string
}

func newRecorder(t *testing.T, handle func(w http.ResponseWriter, r *http.Request, body string) bool) (*recorder, *httptest.Server) {
	rec := &recorder{reqs: map[string][]*http.Request{}, body: map[string][]string{}}
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		rec.mu.Lock()
		rec.reqs[r.URL.Path] = append(rec.reqs[r.URL.Path], r)
		rec.body[r.URL.Path] = append(rec.body[r.URL.Path], string(b))
		rec.mu.Unlock()
		if handle == nil || !handle(w, r, string(b)) {
			io.WriteString(w, `{"ok":true,"result":{"message_id":7}}`)
		}
	}))
	t.Cleanup(s.Close)
	return rec, s
}

func TestSendReachesEveryChannelInItsOwnShape(t *testing.T) {
	rec, s := newRecorder(t, nil)
	TelegramAPI = s.URL
	c := Channels{
		Telegram: Telegram{Token: "T0K", Chat: "42"},
		Ntfy:     Ntfy{Server: s.URL, Topic: "dt-me", Token: "tk"},
		Slack:    Hook{URL: s.URL + "/slack"},
		Discord:  Hook{URL: s.URL + "/discord"},
		Webhook:  Hook{URL: s.URL + "/hook", Secret: "shh"},
	}
	if got := strings.Join(c.Names(), ","); got != "telegram,ntfy,slack,discord,webhook" {
		t.Fatal(got)
	}
	m := Message{Event: "done", Project: "web-app", Computer: "mac", TookS: 1080, Text: "✓ web-app · done in 18 min\nfix it\nmac", At: 1}
	if err := Send(c, c.Names(), m); err != nil {
		t.Fatal(err)
	}
	var tg map[string]any
	json.Unmarshal([]byte(rec.body["/botT0K/sendMessage"][0]), &tg)
	if tg["chat_id"] != "42" || tg["text"] != m.Text {
		t.Fatalf("telegram: %v", tg)
	}
	var nt map[string]any
	json.Unmarshal([]byte(rec.body["/"][0]), &nt)
	if nt["topic"] != "dt-me" || nt["title"] != "✓ web-app · done in 18 min" || nt["message"] != "fix it\nmac" || rec.reqs["/"][0].Header.Get("Authorization") != "Bearer tk" {
		t.Fatalf("ntfy: %v", nt)
	}
	if rec.body["/slack"][0] != `{"text":"✓ web-app · done in 18 min\nfix it\nmac"}` || !strings.HasPrefix(rec.body["/discord"][0], `{"content":`) {
		t.Fatal(rec.body["/slack"], rec.body["/discord"])
	}
	body := rec.body["/hook"][0]
	mac := hmac.New(sha256.New, []byte("shh"))
	mac.Write([]byte(body))
	if rec.reqs["/hook"][0].Header.Get("X-DeviceTally-Signature") != "sha256="+hex.EncodeToString(mac.Sum(nil)) {
		t.Fatal("webhook signature")
	}
	if !strings.HasPrefix(body, `{"event":"done","project":"web-app","tool":"","computer":"mac","prompt":"","waiting_s":0,"took_s":1080,"text":`) {
		t.Fatal(body)
	}
}

func TestSendNamesTheChannelsThatFailed(t *testing.T) {
	_, s := newRecorder(t, func(w http.ResponseWriter, r *http.Request, _ string) bool {
		if r.URL.Path == "/slack" {
			http.Error(w, "invalid_token", 403)
			return true
		}
		return false
	})
	c := Channels{Slack: Hook{URL: s.URL + "/slack"}, Discord: Hook{URL: s.URL + "/discord"}}
	err := Send(c, []string{"slack", "discord", "telegram"}, Message{Event: "test", Text: "DeviceTally test"})
	if err == nil || !strings.Contains(err.Error(), "slack: 403") || !strings.Contains(err.Error(), "telegram: not set up") || strings.Contains(err.Error(), "discord") {
		t.Fatal(err)
	}
}

func TestSendGivesUpOnASlowChannel(t *testing.T) {
	_, s := newRecorder(t, func(w http.ResponseWriter, r *http.Request, _ string) bool {
		time.Sleep(300 * time.Millisecond)
		return false
	})
	old := Timeout
	Timeout = 50 * time.Millisecond
	defer func() { Timeout = old }()
	if err := Send(Channels{Slack: Hook{URL: s.URL}}, []string{"slack"}, Message{}); err == nil {
		t.Fatal("a channel that doesn't answer in time fails")
	}
}

func TestTelegramApprovalTakesOnlyTheButtonFromTheConfiguredChat(t *testing.T) {
	var data string
	polls := 0
	rec, s := newRecorder(t, func(w http.ResponseWriter, r *http.Request, body string) bool {
		switch r.URL.Path {
		case "/botT/sendMessage":
			var m struct {
				Markup struct {
					Keyboard [][]struct {
						Data string `json:"callback_data"`
					} `json:"inline_keyboard"`
				} `json:"reply_markup"`
			}
			json.Unmarshal([]byte(body), &m)
			data = m.Markup.Keyboard[0][1].Data // Deny
		case "/botT/getUpdates":
			polls++
			cb := func(id int, chat int64, data string) string {
				b, _ := json.Marshal(map[string]any{"update_id": id, "callback_query": map[string]any{"id": "cb", "data": data, "message": map[string]any{"chat": map[string]any{"id": chat}}}})
				return string(b)
			}
			if polls == 1 { // someone else's press, and an old button: both ignored
				io.WriteString(w, `{"ok":true,"result":[`+cb(10, 99, data)+`,`+cb(11, 42, "0000:allow")+`]}`)
			} else {
				if !strings.Contains(body, `"offset":12`) {
					t.Errorf("offset not advanced: %s", body)
				}
				io.WriteString(w, `{"ok":true,"result":[`+cb(12, 42, data)+`]}`)
			}
			return true
		}
		return false
	})
	TelegramAPI, AskDir = s.URL, t.TempDir()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	a, ok := Ask(ctx, Channels{Telegram: Telegram{Token: "T", Chat: "42"}}, "? web-app · Bash\nrm -rf build")
	allow := a.Allow
	if !ok || allow {
		t.Fatal(allow, ok)
	}
	// The old button is told its request is over; ours is answered.
	if got := rec.body["/botT/answerCallbackQuery"]; len(got) != 2 || !strings.Contains(got[0], "over") || !strings.Contains(got[1], "Denied") || !strings.Contains(rec.body["/botT/editMessageText"][0], "Denied") {
		t.Fatalf("button presses answered and message updated: %v", got)
	}
}

// Two agents ask at once: Telegram gives a bot's presses to one reader, so one request reads for
// both and each gets its own answer. A fresh press for a request not asked from this computer
// (another computer, same bot) is left unread for it.
func TestTelegramApprovalsAtOnceEachGetTheirOwnAnswer(t *testing.T) {
	var mu sync.Mutex
	var sent []string // each request's nonce, in the order sent
	var offsets []string
	_, s := newRecorder(t, func(w http.ResponseWriter, r *http.Request, body string) bool {
		mu.Lock()
		defer mu.Unlock()
		switch r.URL.Path {
		case "/botT/sendMessage":
			nonce, _, _ := strings.Cut(strings.Split(body, `"callback_data":"`)[1], ":")
			sent = append(sent, nonce)
		case "/botT/getUpdates":
			offsets = append(offsets, body)
			if len(sent) < 2 {
				io.WriteString(w, `{"ok":true,"result":[]}`)
				return true
			}
			cb := func(id int, data string) string {
				b, _ := json.Marshal(map[string]any{"update_id": id, "callback_query": map[string]any{"id": "cb", "data": data, "message": map[string]any{"date": time.Now().Unix(), "chat": map[string]any{"id": 42}}}})
				return string(b)
			}
			// The first request allowed, then another computer's press, then the second denied.
			io.WriteString(w, `{"ok":true,"result":[`+cb(5, sent[0]+":allow")+`,`+cb(6, "feedfeedfeedfeed:allow")+`,`+cb(7, sent[1]+":deny")+`]}`)
			return true
		}
		return false
	})
	TelegramAPI, AskDir = s.URL, t.TempDir()
	c := Channels{Telegram: Telegram{Token: "T", Chat: "42"}}
	type res struct{ allow, ok bool }
	out := make(chan res, 2)
	ask := func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		a, ok := Ask(ctx, c, "?")
		out <- res{a.Allow, ok}
	}
	go ask()
	for { // the second is sent once the first is out, so the order is known
		mu.Lock()
		n := len(sent)
		mu.Unlock()
		if n == 1 {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	first := <-func() chan res { go ask(); return out }()
	second := <-out
	if !first.ok || !second.ok || first.allow == second.allow {
		t.Fatalf("each its own answer (one allowed, one denied): %v %v", first, second)
	}
	mu.Lock()
	defer mu.Unlock()
	for _, o := range offsets {
		if strings.Contains(o, `"offset":7`) || strings.Contains(o, `"offset":8`) {
			t.Fatalf("the other computer's press was read past: %v", offsets)
		}
	}
}

func TestTelegramApprovalTimesOutQuietly(t *testing.T) {
	rec, s := newRecorder(t, func(w http.ResponseWriter, r *http.Request, _ string) bool {
		if strings.HasSuffix(r.URL.Path, "/getUpdates") {
			select {
			case <-r.Context().Done():
			case <-time.After(time.Second):
			}
			io.WriteString(w, `{"ok":true,"result":[]}`)
			return true
		}
		return false
	})
	TelegramAPI, AskDir = s.URL, t.TempDir()
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	if _, ok := Ask(ctx, Channels{Telegram: Telegram{Token: "T", Chat: "42"}}, "?"); ok {
		t.Fatal("no answer: not answered")
	}
	if len(rec.body["/botT/editMessageText"]) != 1 {
		t.Fatal("the buttons are replaced when it gives up")
	}
	// Back at the computer: the message says so.
	ctx2, moved := context.WithCancelCause(context.Background())
	time.AfterFunc(100*time.Millisecond, func() { moved(ErrMoved) })
	if _, ok := Ask(ctx2, Channels{Telegram: Telegram{Token: "T", Chat: "42"}}, "?"); ok || !strings.Contains(rec.body["/botT/editMessageText"][1], "You're back") {
		t.Fatalf("back at the computer: %v", rec.body["/botT/editMessageText"])
	}
}

func TestNtfyApprovalListensOnARandomReplyTopic(t *testing.T) {
	var reply string
	_, s := newRecorder(t, func(w http.ResponseWriter, r *http.Request, body string) bool {
		if r.URL.Path == "/" {
			var m struct {
				Topic   string `json:"topic"`
				Actions []struct {
					URL, Body string
				} `json:"actions"`
			}
			json.Unmarshal([]byte(body), &m)
			if m.Topic != "me" || len(m.Actions) != 2 || m.Actions[0].Body != "allow" || m.Actions[1].Body != "deny" {
				t.Errorf("publish: %s", body)
			}
			reply = m.Actions[0].URL
			return false
		}
		if strings.HasSuffix(r.URL.Path, "/json") {
			if len(strings.TrimPrefix(r.URL.Path, "/")) != 32+len("/json") || !strings.HasPrefix(reply, "http://"+r.Host+strings.TrimSuffix(r.URL.Path, "/json")) {
				t.Errorf("reply topic %s (action posts to %s)", r.URL.Path, reply)
			}
			io.WriteString(w, `{"event":"open"}`+"\n"+`{"event":"message","message":"allow"}`+"\n")
			return true
		}
		return false
	})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	a, ok := Ask(ctx, Channels{Ntfy: Ntfy{Server: s.URL, Topic: "me"}}, "? web-app · Bash\nnpm publish")
	if !ok || !a.Allow {
		t.Fatal(a, ok)
	}
}
