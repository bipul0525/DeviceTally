package main

// devicetally drift: how your own Claude Code sessions went, day by day, to see whether a model or
// a Claude Code update changed anything. Counted from the transcripts on this computer and shown
// only here (in the terminal and the app); nothing of it is uploaded.

import (
	"errors"
	"fmt"
	"path/filepath"
	"strconv"
	"time"

	"devicetally/agent/internal/drift"
	"devicetally/agent/internal/state"
)

func driftCmd(args []string) error {
	asJSON := hasFlag(&args, "--json")
	days := 30
	if len(args) == 2 && args[0] == "--days" {
		n, err := strconv.Atoi(args[1])
		if err != nil || n < 1 {
			return errors.New("usage: devicetally drift [--days N] [--json] (N: 1 to 90)")
		}
		days, args = min(n, 90), nil
	}
	if len(args) > 0 {
		return errors.New("usage: devicetally drift [--days N] [--json]")
	}
	now := time.Now()
	r := drift.Read(state.ClaudeDirs(), filepath.Join(state.Dir(), "drift-cache.json"), days, now)
	if asJSON {
		return printJSON(r)
	}
	driftHuman(r, now)
	return nil
}

var driftLabels = map[string]string{
	"tool_error_rate": "Tool errors", "reads_per_edit": "Reads per edit", "interrupts_per_100_prompts": "Interrupts per 100 prompts",
	"out_tokens_per_turn": "Output per reply", "tool_calls_per_prompt": "Tool calls per prompt",
}

// driftHuman prints one line per metric (the last 7 days, each day drawn, the 14 days before
// them), then when each Claude Code version was first used.
func driftHuman(r *drift.Report, now time.Time) {
	fmt.Println(bold("Quality drift") + dim("  · signals from your own sessions on this computer, not proof"))
	amount := func(v float64, unit string) string {
		switch unit {
		case "%":
			return fmt.Sprintf("%.1f%%", v)
		case "tokens":
			return fmt.Sprintf("%.0f tokens", v)
		}
		return fmt.Sprintf("%.2f", v)
	}
	if len(r.Series) == 0 {
		fmt.Printf("\n  No Claude Code sessions in the last %s.\n", plural(r.Days, "day"))
	} else {
		fmt.Println()
		for _, m := range drift.Metrics {
			daily := make([]int64, r.Days) // oldest first; spark draws them against the largest
			for i := range daily {
				day := drift.Day(now, r.Days-1-i)
				v, _ := drift.Value(m.Metric, drift.Total(r.Series, day, day))
				daily[i] = int64(v * 100)
			}
			value, was := "–", dim("too few replies to compare")
			for _, s := range r.Summary {
				if s.Metric == m.Metric {
					value, was = amount(s.Recent, s.Unit), dim("was "+amount(s.Before, s.Unit))
				}
			}
			fmt.Printf("  %s  %s  %s  %s\n", pad(driftLabels[m.Metric], 26), pad(value, 12), paint("38;5;33", spark(daily)), was)
		}
		fmt.Println(dim(fmt.Sprintf("\n  The last 7 days, each of the last %s drawn, and the 14 days before them. All models together.", plural(r.Days, "day"))))
	}
	if len(r.Versions) > 0 {
		fmt.Printf("\n  %s\n", bold("Claude Code versions"))
		for _, v := range r.Versions {
			day := v.FirstDay
			if t, err := time.Parse("2006-01-02", day); err == nil {
				day = t.Format("Jan 2")
			}
			fmt.Printf("    %s  %s\n", pad(v.Version, 10), dim("from "+day))
		}
	}
	if r.Partial {
		fmt.Println(dim("\n  Only the newest transcripts were read this time. Run it again for the rest."))
	}
}
