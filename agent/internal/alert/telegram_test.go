package alert

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// chat is a stand-in for Telegram: it hands out the queued updates and keeps what was sent.
type chat struct {
	*recorder
	mu      sync.Mutex
	updates []string
	offset  string
}

func newChat(t *testing.T) *chat {
	c := &chat{}
	rec, s := newRecorder(t, func(w http.ResponseWriter, r *http.Request, body string) bool {
		if !strings.HasSuffix(r.URL.Path, "/getUpdates") {
			return false
		}
		c.mu.Lock()
		defer c.mu.Unlock()
		c.offset = body
		fmt.Fprintf(w, `{"ok":true,"result":[%s]}`, strings.Join(c.updates, ","))
		return true
	})
	c.recorder = rec
	TelegramAPI, AskDir = s.URL, t.TempDir()
	return c
}

// said is a message in the chat; replyTo 0: not a reply.
func said(id int, chat int64, replyTo int, text string) string {
	m := map[string]any{"message_id": 100 + id, "date": time.Now().Unix(), "text": text, "chat": map[string]any{"id": chat, "type": "group"}, "from": map[string]any{"first_name": "Riya"}}
	if replyTo > 0 {
		m["reply_to_message"] = map[string]any{"message_id": replyTo, "date": time.Now().Unix(), "from": map[string]any{"is_bot": true}}
	}
	b, _ := json.Marshal(map[string]any{"update_id": id, "message": m})
	return string(b)
}

func (c *chat) wait(t *testing.T, method string, n int) []string {
	t.Helper()
	for range 200 {
		c.recorder.mu.Lock()
		got := append([]string{}, c.body["/botT/"+method]...)
		c.recorder.mu.Unlock()
		if len(got) >= n {
			return got
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("%s was not called %d times", method, n)
	return nil
}

var tg = Telegram{Token: "T", Chat: "-42"}

// A reply to a message about an agent, in the chat, reaches that agent once; other chats, talk that
// replies to nothing and replies to another computer's messages do not.
func TestRepliesReachTheAgentTheMessageWasAbout(t *testing.T) {
	c := newChat(t)
	var mu sync.Mutex
	var got []Incoming
	OnReply = func(in Incoming) string {
		mu.Lock()
		defer mu.Unlock()
		got = append(got, in)
		return map[string]string{"s2": "still working"}[in.Session]
	}
	defer func() { OnReply = nil }()
	if err := SendAgent(context.Background(), tg, "s1", "✓ api · done", "Carry on"); err != nil { // message 7
		t.Fatal(err)
	}
	remember(tg, 8, "session:s2")
	c.updates = []string{said(1, -99, 7, "another chat"), said(2, -42, 0, "just talking"), said(3, -42, 55, "for another computer"), said(4, -42, 7, "  now add tests  "), said(5, -42, 8, "stop that"),
		`{"update_id":6,"callback_query":{"id":"cb","data":"say:Carry on","from":{"first_name":"Riya"},"message":{"message_id":7,"chat":{"id":-42}}}}`}
	dir := askDir(tg)
	for range 2 { // the third is left for the other computer, so all come again: dealt with once
		if held, err := pollTelegram(context.Background(), tg, dir, 1); !held || err != nil {
			t.Fatal(held, err)
		}
	}
	reactions := c.wait(t, "setMessageReaction", 5) // read: all three; taken: two
	c.wait(t, "sendMessage", 2)
	time.Sleep(50 * time.Millisecond)
	mu.Lock()
	defer mu.Unlock()
	if len(got) != 3 {
		t.Fatalf("each once: %+v", got)
	}
	by := map[int64]Incoming{}
	for _, in := range got {
		by[in.ID] = in
	}
	if by[4] != (Incoming{4, "s1", "now add tests", "Riya", false}) || by[5] != (Incoming{5, "s2", "stop that", "Riya", false}) || by[6] != (Incoming{6, "s1", "Carry on", "Riya", false}) {
		t.Fatalf("%+v", got)
	}
	if all := strings.Join(reactions, ""); !strings.Contains(all, `"message_id":104`) || strings.Count(all, "👍") != 2 || strings.Count(all, "👀") != 3 {
		t.Fatalf("a thumbs-up on the reply the agent has: %v", reactions)
	}
	if !strings.Contains(c.offset, `"offset":3`) {
		t.Fatalf("read past the other computer's reply: %s", c.offset)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "seen")); string(b) != "[4,5,6]" {
		t.Fatalf("seen %s", b)
	}
	// Nobody else took it in the time it was given: dropped, and the reading moves on.
	was := heldAge
	heldAge = -1
	defer func() { heldAge = was }()
	if held, err := pollTelegram(context.Background(), tg, dir, 1); held || err != nil || len(got) != 3 {
		t.Fatal(held, err, got)
	}
	// A process that only stands in for the listener leaves replies to agents for it.
	heldAge, OnReply, Standby = was, nil, true
	defer func() { Standby = false }()
	c.updates = []string{said(9, -42, 7, "for the listener"), said(10, -42, 0, "/agents")}
	if held, _ := pollTelegram(context.Background(), tg, dir, 1); !held {
		t.Fatal("read past a reply it can't deal with")
	}
}

// Typed instead of pressed: words deny a request and go to the agent; only a plain yes allows it.
func TestATypedReplyAnswersAPermissionRequest(t *testing.T) {
	for text, want := range map[string]Answer{"use pnpm instead": {Said: "use pnpm instead"}, "Yes.": {Allow: true}, "yes but only once": {Said: "yes but only once"}} {
		c := newChat(t)
		c.updates = []string{said(1, -42, 7, text)}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		a, ok := Ask(ctx, Channels{Telegram: tg}, "? api · npm i")
		cancel()
		if !ok || a != want {
			t.Fatalf("%q: %+v %v", text, a, ok)
		}
	}
}

// A question's options are buttons; numbers and words typed in reply answer it too.
func TestChooseTakesAButtonNumbersOrWords(t *testing.T) {
	options := []string{"Red", "Blue", "Green"}
	for _, c := range []struct {
		answer string
		multi  bool
		want   string
	}{{"2", false, "[1]"}, {"text:3", false, "[2]"}, {"text:blue", false, "[1]"}, {"text:1, 3", true, "[0 2]"}, {"text:1 3", false, "[]1 3"}, {"text:4", false, "[]4"}, {"text:something darker", false, "[]something darker"}} {
		if n, said := pick(c.answer, options, c.multi); fmt.Sprint(n)+said != c.want {
			t.Errorf("%+v: %v %q", c, n, said)
		}
	}
	// A number that is itself an option is that option, not the place in the list.
	if got, _ := pick("text:3", []string{"1", "3", "5"}, false); got[0] != 1 {
		t.Fatal(got)
	}
	if got, _ := pick("3", []string{"1", "3", "5"}, false); got[0] != 2 {
		t.Fatal("the third button:", got)
	}
	c := newChat(t)
	c.updates = []string{said(1, -42, 7, "2")}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if got, said, ok := Choose(ctx, tg, "Which colour?", options, false); !ok || len(got) != 1 || got[0] != 1 || said != "" {
		t.Fatal(got, said, ok)
	}
	if sent := c.wait(t, "sendMessage", 1)[0]; strings.Count(sent, "callback_data") != 3 {
		t.Fatalf("a button for each: %s", sent)
	}
	if end := c.wait(t, "editMessageText", 1)[0]; !strings.Contains(end, "✓ Blue") {
		t.Fatal(end)
	}
}

// The listener goes on after a failure, says in plain words what is wrong, and never the token.
func TestListenReportsWhatStandsInTheWay(t *testing.T) {
	_, s := newRecorder(t, func(w http.ResponseWriter, r *http.Request, _ string) bool {
		w.WriteHeader(409)
		io.WriteString(w, `{"ok":false,"description":"Conflict"}`)
		return true
	})
	TelegramAPI, AskDir = s.URL, t.TempDir()
	ctx, cancel := context.WithCancel(context.Background())
	var problem string
	Listen(ctx, tg, func(p string) { problem = p; cancel() })
	if !strings.Contains(problem, "a bot of its own") {
		t.Fatal(problem)
	}
	TelegramAPI = "http://127.0.0.1:1"
	err := telegram(context.Background(), "SECRET", "getMe", nil, nil)
	if err == nil || strings.Contains(err.Error(), "SECRET") {
		t.Fatalf("the token in an error: %v", err)
	}
}

func TestChatsNamesWhereTheBotIs(t *testing.T) {
	c := newChat(t)
	c.updates = []string{`{"update_id":1,"my_chat_member":{"chat":{"id":-42,"title":"Agents"}}}`, `{"update_id":2,"message":{"chat":{"id":7,"first_name":"Riya"}}}`, `{"update_id":3,"message":{"chat":{"id":-42,"title":"Agents"}}}`}
	got, err := Chats(context.Background(), "T")
	if err != nil || len(got) != 2 || got[0] != (Chat{"-42", "Agents"}) || got[1] != (Chat{"7", "Riya"}) || strings.Contains(c.offset, "offset") {
		t.Fatal(got, err, c.offset)
	}
}
