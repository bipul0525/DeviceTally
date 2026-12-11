package main

import (
	"fmt"
	"os"
	"strings"
	"time"
)

// color: escape codes only for a real terminal, and never with NO_COLOR set (no-color.org).
var color = func() bool {
	if os.Getenv("NO_COLOR") != "" || os.Getenv("TERM") == "dumb" {
		return false
	}
	fi, err := os.Stdout.Stat()
	return err == nil && fi.Mode()&os.ModeCharDevice != 0 && enableColor()
}()

func paint(code, s string) string {
	if !color {
		return s
	}
	return "\x1b[" + code + "m" + s + "\x1b[0m"
}

func bold(s string) string   { return paint("1", s) }
func dim(s string) string    { return paint("2", s) }
func red(s string) string    { return paint("31", s) }
func green(s string) string  { return paint("32", s) }
func yellow(s string) string { return paint("33", s) }

// interactive: someone can answer a question (stdin is a terminal; /dev/null is a character device
// too, but nobody types into it).
func interactive() bool {
	fi, err := os.Stdin.Stat()
	if err != nil || fi.Mode()&os.ModeCharDevice == 0 {
		return false
	}
	null, err := os.Stat(os.DevNull)
	return err != nil || !os.SameFile(fi, null)
}

// tokens is a count for people: 940, 12.3K, 19.4M, 1.2B.
func tokens(n int64) string {
	f := float64(n)
	switch {
	case f >= 1e9:
		return fmt.Sprintf("%.1fB", f/1e9)
	case f >= 1e6:
		return fmt.Sprintf("%.1fM", f/1e6)
	case f >= 1e3:
		return fmt.Sprintf("%.1fK", f/1e3)
	}
	return fmt.Sprint(n)
}

// span is a length of time for people: "40 s", "12 min", "2 h 5 min", "3 days".
func span(d time.Duration) string {
	switch {
	case d < time.Minute:
		return fmt.Sprintf("%d s", int(d.Seconds()))
	case d < time.Hour:
		return fmt.Sprintf("%d min", int(d.Minutes()))
	case d < 48*time.Hour:
		if m := int(d.Minutes()) % 60; m > 0 {
			return fmt.Sprintf("%d h %d min", int(d.Hours()), m)
		}
		return fmt.Sprintf("%d h", int(d.Hours()))
	}
	return fmt.Sprintf("%d days", int(d.Hours()/24))
}

// short cuts s to n characters, with "…".
func short(s string, n int) string {
	r := []rune(strings.Join(strings.Fields(s), " "))
	if len(r) <= n {
		return string(r)
	}
	return strings.TrimSpace(string(r[:n-1])) + "…"
}

// pad pads s to n characters (not bytes).
func pad(s string, n int) string {
	if k := len([]rune(s)); k < n {
		return s + strings.Repeat(" ", n-k)
	}
	return s
}

// hasFlag removes flag from args and says whether it was there.
func hasFlag(args *[]string, flag string) bool {
	found := false
	var rest []string
	for _, a := range *args {
		if a == flag {
			found = true
		} else {
			rest = append(rest, a)
		}
	}
	*args = rest
	return found
}

// spark draws values as one line of block heights, ▁ (smallest) to █ (largest); zeros as ▁.
func spark(values []int64) string {
	levels := []rune("▁▂▃▄▅▆▇█")
	var top int64
	for _, v := range values {
		if v > top {
			top = v
		}
	}
	out := make([]rune, len(values))
	for i, v := range values {
		k := 0
		if top > 0 && v > 0 {
			k = int((v*int64(len(levels)-1) + top - 1) / top) // any use shows above the floor
		}
		out[i] = levels[k]
	}
	return string(out)
}

// bar is part of width cells filled, to an eighth of a cell; the rest shows as a light track when
// track is set (a whole, like a disk), else as spaces, so what follows lines up.
func bar(part float64, width int, track bool) string {
	if part < 0 || part != part { // negative or NaN (0/0)
		part = 0
	}
	if part > 1 {
		part = 1
	}
	eighths := int(part*float64(width*8) + 0.5)
	if part > 0 && eighths == 0 {
		eighths = 1 // a sliver, so it isn't mistaken for nothing
	}
	s := strings.Repeat("█", eighths/8)
	if r := eighths % 8; r > 0 {
		s += string([]rune("▏▎▍▌▋▊▉")[r-1])
	}
	if n := width - len([]rune(s)); n > 0 {
		if track {
			s += dim(strings.Repeat("░", n))
		} else {
			s += strings.Repeat(" ", n)
		}
	}
	return s
}

// groupColor gives each storage group its own colour (the app's: AI tools blue, developer caches
// orange, the rest grey), so a bar says what it is at a glance; the name always says it too.
func groupColor(group, s string) string {
	switch group {
	case "AI tools":
		return paint("38;5;33", s)
	case "Developer caches":
		return paint("38;5;208", s)
	}
	return paint("38;5;245", s)
}
