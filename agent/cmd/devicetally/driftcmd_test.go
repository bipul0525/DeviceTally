package main

import (
	"path/filepath"
	"strings"
	"testing"
	"time"

	"devicetally/agent/internal/drift"
)

func TestDriftWithNoSessions(t *testing.T) {
	home := t.TempDir()
	for k, v := range map[string]string{"HOME": home, "USERPROFILE": home, "DEVICETALLY_HOME": filepath.Join(home, ".devicetally"), "CLAUDE_CONFIG_DIR": ""} {
		t.Setenv(k, v)
	}
	out, err := capture(t, func() error { return driftCmd([]string{"--days", "400", "--json"}) })
	if err != nil || strings.TrimSpace(out) != `{"days":90,"partial":false,"models":[],"series":[],"versions":[],"summary":[]}` {
		t.Fatalf("90 days at most, and lists that are empty, not missing: %v %s", err, out)
	}
	out, err = capture(t, func() error { return driftCmd(nil) })
	if err != nil || !strings.Contains(out, "not proof") || !strings.Contains(out, "No Claude Code sessions in the last 30 days") {
		t.Fatalf("%v %s", err, out)
	}
	if driftCmd([]string{"--days", "0"}) == nil || driftCmd([]string{"more"}) == nil {
		t.Fatal("a wrong argument is refused")
	}
}

func TestDriftForPeople(t *testing.T) {
	now := time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC)
	out, _ := capture(t, func() error {
		driftHuman(&drift.Report{
			Days: 3, Partial: true,
			Series: []drift.Row{ // a day's models are drawn together: 0%, 10%, then 20% of calls failed
				{Day: "2026-12-08", Model: "a", ToolCalls: 10},
				{Day: "2026-12-09", Model: "a", ToolCalls: 5, ToolErrors: 1}, {Day: "2026-12-09", Model: "b", ToolCalls: 5},
				{Day: "2026-12-10", Model: "a", ToolCalls: 10, ToolErrors: 2},
			},
			Versions: []drift.Version{{Version: "2.1.316", FirstDay: "2026-12-08"}, {Version: "2.1.318", FirstDay: "2026-12-10"}},
			Summary:  []drift.Metric{{Metric: "tool_error_rate", Recent: 4.12, Before: 2.3, Unit: "%"}, {Metric: "out_tokens_per_turn", Recent: 411.6, Before: 380, Unit: "tokens"}},
		}, now)
		return nil
	})
	lines := strings.Split(out, "\n")
	if !strings.Contains(lines[0], "signals from your own sessions on this computer, not proof") {
		t.Errorf("the first line says what this is: %s", lines[0])
	}
	for _, want := range []string{
		"Tool errors                 4.1%          ▁▅█  was 2.3%",
		"Output per reply            412 tokens    ▁▁▁  was 380 tokens",
		"Reads per edit              –             ▁▁▁  too few replies to compare",
		"2.1.318     from Dec 10",
		"Run it again for the rest",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("no %q in:\n%s", want, out)
		}
	}
}
