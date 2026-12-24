package alert

// Reading the Telegram chat. Telegram hands a bot's updates (button presses, replies) to one reader
// at a time, and each read confirms every update before its offset. So one process on this computer
// reads for all: the listener the app runs while replies are on (Listen), else whichever waiting
// request got there first. It leaves each answer in a file for the request or agent it belongs to.

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// AskDir is where what is asked over Telegram from this computer meets ("" = the temp folder).
var AskDir string

// Standby is set by a process that reads the chat only when nobody else does (a permission request,
// while the listener deals with replies): replies to agents are left for the listener.
var Standby bool

var (
	// heldAge: how long an update for something nobody here asked is left unread, for another
	// computer with the same bot. Then it is dropped, and the later ones move on.
	heldAge      = 2 * time.Minute
	standby      = 5 * time.Second  // how long nobody has read before a process on standby does
	askPoll      = 10               // one read of Telegram by a waiting request, seconds
	listenPoll   = 50               // … and by the listener
	askLockStale = 20 * time.Second // a reader that died
)

func askDir(t Telegram) string {
	dir := AskDir
	if dir == "" {
		dir = filepath.Join(os.TempDir(), "devicetally-ask")
	}
	sum := sha256.Sum256([]byte(t.Token))
	return filepath.Join(dir, hex.EncodeToString(sum[:6]))
}

func nonce(bytes int) string {
	b := make([]byte, bytes)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func pause(ctx context.Context, d time.Duration) {
	select {
	case <-ctx.Done():
	case <-time.After(d):
	}
}

// put writes a small file whole (a reader never sees half of it).
func put(path string, b []byte) {
	tmp := path + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, path)
	}
}

func exists(path string) bool { _, err := os.Stat(path); return err == nil }

// acquire makes this process the reader; ok is false while another one is. The lock's time is
// renewed while it is held, so one left behind by a process that died is taken over soon.
func acquire(dir string) (release func(), ok bool) {
	lock := filepath.Join(dir, "lock")
	if os.Mkdir(lock, 0o700) != nil {
		if fi, err := os.Stat(lock); err == nil && time.Since(fi.ModTime()) > askLockStale {
			os.Remove(lock)
		}
		return nil, false
	}
	done := make(chan struct{})
	go func() {
		t := time.NewTicker(askLockStale / 3)
		defer t.Stop()
		for {
			select {
			case <-done:
				return
			case now := <-t.C:
				os.Chtimes(lock, now, now)
			}
		}
	}()
	return func() { close(done); os.Remove(lock) }, true
}

// remember notes what a message sent from here is about, so a reply to it finds its way:
// "ask:<nonce>" (a request waiting for an answer), "session:<id>" (an agent), "test", or "" (none).
func remember(t Telegram, id int64, about string) {
	dir := askDir(t)
	if id == 0 || os.MkdirAll(dir, 0o700) != nil {
		return
	}
	put(filepath.Join(dir, "msg-"+strconv.FormatInt(id, 10)), []byte(about))
	// Messages a week old are forgotten.
	old, _ := filepath.Glob(filepath.Join(dir, "msg-*"))
	for _, p := range old {
		if fi, err := os.Stat(p); err == nil && time.Since(fi.ModTime()) > 7*24*time.Hour {
			os.Remove(p)
		}
	}
}

// Incoming is what someone in the chat sent to an agent: a reply to a message about it, or a press
// of one of that message's buttons.
type Incoming struct {
	ID      int64 // the update's number: the order they came in
	Session string
	Text    string
	From    string
	Here    bool // typed at this computer (`devicetally tell`), not in the chat
}

var (
	// OnReply gives a reply to the agent it is for, and returns a line for the chat when it did not
	// simply arrive ("" = the agent has it). Set by the tracker; nil while replies are off.
	OnReply func(Incoming) string
	// OnCommand answers a command sent to the bot ("agents").
	OnCommand func(t Telegram, name string)
)

type sender struct {
	IsBot     bool   `json:"is_bot"`
	FirstName string `json:"first_name"`
	Username  string `json:"username"`
}

func (s *sender) name() string {
	if s == nil {
		return ""
	}
	if s.FirstName != "" {
		return s.FirstName
	}
	return s.Username
}

// message is the part of a Telegram message read here.
type message struct {
	ID   int64  `json:"message_id"`
	Date int64  `json:"date"`
	Text string `json:"text"`
	Chat struct {
		ID   int64  `json:"id"`
		Type string `json:"type"`
	} `json:"chat"`
	From    *sender  `json:"from"`
	ReplyTo *message `json:"reply_to_message"`
}

type update struct {
	ID       int64    `json:"update_id"`
	Message  *message `json:"message"`
	Callback *struct {
		ID      string  `json:"id"`
		Data    string  `json:"data"`
		From    *sender `json:"from"`
		Message message `json:"message"`
	} `json:"callback_query"`
}

// pollTelegram reads the chat once, for at most wait seconds, and hands on what came. Only the
// configured chat is listened to. held: something was left unread for another computer.
func pollTelegram(ctx context.Context, t Telegram, dir string, wait int) (held bool, err error) {
	var offset int64
	if b, err := os.ReadFile(filepath.Join(dir, "offset")); err == nil {
		offset, _ = strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64)
	}
	// Dealt with already, though an earlier one is still held: not a second time.
	var after []int64
	if b, err := os.ReadFile(filepath.Join(dir, "seen")); err == nil {
		json.Unmarshal(b, &after)
	}
	seen := map[int64]bool{}
	for _, id := range after {
		seen[id] = true
	}
	if dl, ok := ctx.Deadline(); ok {
		wait = min(wait, max(1, int(time.Until(dl).Seconds())))
	}
	var updates []update
	if err := telegram(ctx, t.Token, "getUpdates", map[string]any{"offset": offset, "timeout": wait, "allowed_updates": []string{"callback_query", "message"}}, &updates); err != nil {
		return false, err
	}
	after = nil
	for _, u := range updates {
		mine := seen[u.ID] || take(t, dir, u, !held && heldFor(dir, u.ID) > heldAge)
		if !mine {
			held = true
		} else if held {
			after = append(after, u.ID)
		}
		if !held {
			offset = u.ID + 1
		}
	}
	put(filepath.Join(dir, "offset"), []byte(strconv.FormatInt(offset, 10)))
	b, _ := json.Marshal(after)
	put(filepath.Join(dir, "seen"), b)
	return held, nil
}

// heldFor is how long an update has been first in line and left unread here (0: just now).
func heldFor(dir string, id int64) time.Duration {
	path := filepath.Join(dir, "held")
	var first, since int64
	if b, err := os.ReadFile(path); err == nil {
		fmt.Sscan(string(b), &first, &since)
	}
	if first != id {
		put(path, fmt.Appendf(nil, "%d %d", id, time.Now().UnixMilli()))
		return 0
	}
	return time.Since(time.UnixMilli(since))
}

// take deals with one update; false: it looks meant for another computer with the same bot, or for
// the listener. last: it was left long enough, nobody else took it.
func take(t Telegram, dir string, u update, last bool) bool {
	inChat := func(m *message) bool { return strconv.FormatInt(m.Chat.ID, 10) == strings.TrimSpace(t.Chat) }
	// A message from before the longest request (half a day) is over in any case.
	fresh := func(date int64) bool { return !last && time.Since(time.Unix(date, 0)) < 13*time.Hour }
	about := func(id int64) (string, bool) {
		b, err := os.ReadFile(filepath.Join(dir, "msg-"+strconv.FormatInt(id, 10)))
		return string(b), err == nil
	}
	if cb := u.Callback; cb != nil && inChat(&cb.Message) {
		toast := func(text string) {
			say(t, "answerCallbackQuery", map[string]any{"callback_query_id": cb.ID, "text": text})
		}
		what, known := about(cb.Message.ID)
		// A button that says something to the agent.
		if text, ok := strings.CutPrefix(cb.Data, "say:"); ok {
			session, agent := strings.CutPrefix(what, "session:")
			if !known || !agent || OnReply == nil {
				return !fresh(cb.Message.Date) || (known && !Standby)
			}
			toast("“" + text + "” sent")
			say(t, "editMessageReplyMarkup", map[string]any{"chat_id": t.Chat, "message_id": cb.Message.ID}) // one press is enough
			later(func() {
				reply(t, cb.Message.ID, Incoming{ID: u.ID, Session: session, Text: text, From: cb.From.name()})
			})
			return true
		}
		// A button that answers a request: Allow, Deny or an option's number.
		id, answer, _ := strings.Cut(cb.Data, ":")
		switch {
		case id == "" || strings.ContainsAny(id, `/\.`) || len(answer) > 10:
		case exists(filepath.Join(dir, id+".wait")):
			if !exists(filepath.Join(dir, id)) {
				put(filepath.Join(dir, id), []byte(answer))
				toast(askOutcome(answer))
			}
		case fresh(cb.Message.Date):
			return false // not asked from here: maybe from another computer with the same bot
		default:
			toast("This request is over")
		}
		return true
	}
	m := u.Message
	if m == nil || !inChat(m) || m.From == nil || m.From.IsBot || strings.TrimSpace(m.Text) == "" {
		return true
	}
	text := strings.TrimSpace(m.Text)
	if m.ReplyTo == nil {
		name, isCommand := strings.CutPrefix(strings.Fields(text)[0], "/")
		name, _, _ = strings.Cut(name, "@") // "/agents@my_bot", as Telegram writes it in a group
		if OnCommand != nil && (isCommand || m.Chat.Type == "private") {
			later(func() { OnCommand(t, strings.ToLower(map[bool]string{true: name, false: "help"}[isCommand])) })
		}
		return OnCommand != nil || !Standby || !fresh(m.Date)
	}
	what, known := about(m.ReplyTo.ID)
	if !known {
		return m.ReplyTo.From == nil || !m.ReplyTo.From.IsBot || !fresh(m.ReplyTo.Date)
	}
	if id, ok := strings.CutPrefix(what, "ask:"); ok {
		if exists(filepath.Join(dir, id+".wait")) && !exists(filepath.Join(dir, id)) {
			put(filepath.Join(dir, id), []byte("text:"+text))
		}
		return true
	}
	if OnReply == nil {
		return !Standby || !fresh(m.Date)
	}
	session, _ := strings.CutPrefix(what, "session:")
	later(func() { reply(t, m.ID, Incoming{ID: u.ID, Session: session, Text: text, From: m.From.name()}) })
	return true
}

// pending is what is still being handed over or answered when the listener is told to stop.
var pending sync.WaitGroup

// Finish waits for that, a few seconds at most.
func Finish() { pending.Wait() }

func later(f func()) {
	pending.Add(1)
	go func() { defer pending.Done(); f() }()
}

// reply hands what was said to its agent and tells the chat how that goes: eyes on the message as
// it is read, a thumbs-up once the agent has it, or a line that says why not (yet).
func reply(t Telegram, message int64, in Incoming) {
	mark := func(emoji string) {
		say(t, "setMessageReaction", map[string]any{"chat_id": t.Chat, "message_id": message, "reaction": []any{map[string]string{"type": "emoji", "emoji": emoji}}})
	}
	mark("👀")
	if line := OnReply(in); line != "" {
		say(t, "sendMessage", map[string]any{"chat_id": t.Chat, "text": line, "reply_parameters": map[string]any{"message_id": message, "allow_sending_without_reply": true}})
		return
	}
	mark("👍")
}

// say calls a method whose outcome changes nothing here, with a time limit of its own.
func say(t Telegram, method string, body map[string]any) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	telegram(ctx, t.Token, method, body, nil)
}

// sendTelegram sends text, with buttons under it (rows of label and data), and notes what it is
// about. It returns the message's number.
func sendTelegram(ctx context.Context, t Telegram, text, about string, buttons ...[][2]string) (int64, error) {
	body := map[string]any{"chat_id": t.Chat, "text": text}
	if len(buttons) > 0 {
		rows := [][]map[string]string{}
		for _, row := range buttons {
			r := []map[string]string{}
			for _, b := range row {
				r = append(r, map[string]string{"text": b[0], "callback_data": b[1]})
			}
			rows = append(rows, r)
		}
		body["reply_markup"] = map[string]any{"inline_keyboard": rows}
	}
	var sent struct {
		ID int64 `json:"message_id"`
	}
	if err := telegram(ctx, t.Token, "sendMessage", body, &sent); err != nil {
		return 0, err
	}
	remember(t, sent.ID, about)
	return sent.ID, nil
}

// SendAgent sends a message about an agent: replies to it, and its buttons, reach that session.
func SendAgent(ctx context.Context, t Telegram, session, text string, buttons ...string) error {
	row := [][2]string{}
	for _, b := range buttons {
		row = append(row, [2]string{b, "say:" + b})
	}
	var err error
	if len(row) > 0 {
		_, err = sendTelegram(ctx, t, text, "session:"+session, row)
	} else {
		_, err = sendTelegram(ctx, t, text, "session:"+session)
	}
	return err
}

// Listen reads the chat until ctx ends. report is told, after each read, what stands in the way
// ("" = nothing).
func Listen(ctx context.Context, t Telegram, report func(problem string)) {
	dir := askDir(t)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		report(err.Error())
		return
	}
	wait, poll := 2*time.Second, 0 // the first read comes back at once: how it goes is known right away
	for ctx.Err() == nil {
		release, ok := acquire(dir)
		if !ok {
			pause(ctx, time.Second) // a waiting request is reading: next
			continue
		}
		held, err := pollTelegram(ctx, t, dir, poll)
		release()
		poll = listenPoll
		switch {
		case ctx.Err() != nil:
		case err != nil:
			report(Problem(err))
			pause(ctx, wait)
			wait = min(wait*2, time.Minute)
		default:
			report("")
			wait = 2 * time.Second
			if held {
				pause(ctx, 5*time.Second) // left for another computer: it comes back at once each time
			}
		}
	}
}

// Problem says in plain words why Telegram can't be read or written.
func Problem(err error) string {
	s := err.Error()
	switch {
	case strings.Contains(s, "409"):
		return "Another computer or program reads this bot too. Give each computer a bot of its own."
	case strings.Contains(s, "401"), strings.Contains(s, "404"):
		return "Telegram doesn't know this bot token."
	case strings.Contains(s, "chat not found"), strings.Contains(s, "403"):
		return "The bot can't write in this chat. Add it to the group, or send it a message first."
	}
	return "Telegram can't be reached right now."
}

// Chat is a Telegram chat the bot has heard from.
type Chat struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Chats lists the chats the bot was added to or written to lately, the latest first, for setting
// one up without looking its number up by hand. Nothing is marked as read.
func Chats(ctx context.Context, token string) ([]Chat, error) {
	type chat struct {
		ID    int64  `json:"id"`
		Title string `json:"title"`
		First string `json:"first_name"`
	}
	type in struct {
		Chat chat `json:"chat"`
	}
	var updates []struct {
		Message *in `json:"message"`
		Added   *in `json:"my_chat_member"`
	}
	if err := telegram(ctx, token, "getUpdates", map[string]any{"timeout": 0, "allowed_updates": []string{"message", "my_chat_member", "callback_query"}}, &updates); err != nil {
		return nil, errors.New(Problem(err))
	}
	list, had := []Chat{}, map[int64]bool{}
	for i := len(updates) - 1; i >= 0; i-- {
		for _, m := range []*in{updates[i].Message, updates[i].Added} {
			if m != nil && !had[m.Chat.ID] {
				had[m.Chat.ID] = true
				name := m.Chat.Title
				if name == "" {
					name = m.Chat.First
				}
				list = append(list, Chat{strconv.FormatInt(m.Chat.ID, 10), name})
			}
		}
	}
	return list, nil
}
