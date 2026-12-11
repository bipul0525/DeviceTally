package main

import (
	"errors"
	"fmt"
	"os"
	"runtime"
	"time"

	"devicetally/agent/internal/state"
	"devicetally/agent/internal/storage"
)

const storageUsage = "usage: devicetally storage [--json] | storage trash [--check] <path> | storage history | storage sample"

// storageCmd:
//
//	storage [--json]               what takes space, what grew, the disk over 30 days (a scan)
//	storage trash [--check] <path> move one listed cache to the Trash (--check: only say whether it may)
//	storage history [--json]       the disk over 30 days, without scanning
//	storage sample                 note today's free space (the app, once a day)
//
// The app's Storage tab runs these with --json.
func storageCmd(args []string) error {
	asJSON := hasFlag(&args, "--json")
	check := hasFlag(&args, "--check")
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	sub := ""
	if len(args) > 0 {
		sub = args[0]
	}
	switch sub {
	case "trash":
		if len(args) != 2 {
			return errors.New("usage: devicetally storage trash <path>")
		}
		if check {
			// The app on macOS moves it itself, with Finder's Put Back record, once this says yes.
			if err := storage.Check(home, args[1]); err != nil {
				return err
			}
			return printJSON(map[string]bool{"ok": true})
		}
		to, err := storage.Trash(home, args[1])
		if err != nil {
			return err
		}
		if asJSON {
			return printJSON(map[string]string{"trashed": to})
		}
		fmt.Println("Moved to the "+trashName()+":", args[1])
		return nil
	case "sample":
		sampleDisk(home)
		return printJSON(map[string]bool{"ok": true})
	case "history":
		h, err := storage.LoadHistory(state.Dir())
		if err != nil {
			return err
		}
		if asJSON {
			return printJSON(map[string]any{"days": h.Recent(time.Now(), 30)})
		}
		printTrend(h.Recent(time.Now(), 30))
		return nil
	case "":
	default:
		return errors.New(storageUsage)
	}

	if !asJSON {
		fmt.Println(dim("Looking through this computer… (up to a minute on a full disk)"))
	}
	full := storage.FullAccess(home, runtime.GOOS)
	items := storage.Scan(home, runtime.GOOS, full)
	now := time.Now()
	h, histErr := storage.LoadHistory(state.Dir())
	since, grew := h.Grew(items, now, full)
	h.AddScan(now, items, full)
	free, total, diskErr := storage.Disk(home)
	if diskErr == nil {
		h.AddDay(now, free, total)
	}
	if histErr == nil { // an unreadable history is left alone, not replaced by this one scan
		if h.Save(state.Dir()) == nil && diskErr == nil {
			storage.MarkSampled(state.Dir(), now)
		}
	}
	if asJSON {
		return printJSON(map[string]any{"full_access": full, "items": items, "grew": grew, "since": since, "days": h.Recent(now, 30), "disk_free": free, "disk_total": total})
	}

	if total > 0 {
		used := float64(total-free) / float64(total)
		fmt.Printf("\n%s  %s  %s\n", bold(pad("Disk", 17)), bar(used, 24, true), fmt.Sprintf("%.0f%% used · %s free of %s", used*100, gb(free), gb(total)))
	}
	printTrend(h.Recent(now, 30))

	// What takes space, by group: one bar each, on the same scale.
	groups := []string{"AI tools", "Developer caches", "Biggest folders"}
	sums := map[string]uint64{}
	var biggest, safe uint64
	for _, it := range items {
		sums[it.Group] += it.Bytes
		if it.Bytes > biggest {
			biggest = it.Bytes
		}
		if it.Risk == "safe" && it.Trash {
			safe += it.Bytes
		}
	}
	var top uint64
	for _, g := range groups {
		if sums[g] > top {
			top = sums[g]
		}
	}
	if top > 0 {
		fmt.Printf("\n%s\n", bold("What takes space"))
		for _, g := range groups {
			if sums[g] > 0 {
				fmt.Printf("  %s %9s  %s\n", pad(g, 17), gb(sums[g]), groupColor(g, bar(float64(sums[g])/float64(top), 24, false)))
			}
		}
		fmt.Println(dim("  The biggest folders can include the places above."))
	}

	if len(grew) > 0 {
		fmt.Printf("\n%s %s\n", bold("Grew since"), bold(time.UnixMilli(since).Format("Jan 2")))
		most := grew[0].Grew
		for i, g := range grew {
			if i == 8 {
				break
			}
			fmt.Printf("  %9s  %s  %s\n", "+"+gb(g.Grew), groupColor(g.Group, bar(float64(g.Grew)/float64(most), 12, false)), g.Name)
		}
	}

	for _, g := range groups {
		first := true
		for _, it := range items {
			if it.Group != g {
				continue
			}
			if first {
				fmt.Printf("\n%s\n", bold(g))
				first = false
			}
			fmt.Printf("  %9s  %s  %-7s  %s\n", gb(it.Bytes), groupColor(g, bar(float64(it.Bytes)/float64(max(biggest, 1)), 12, false)), it.Risk, it.Name)
		}
	}
	if len(items) == 0 {
		fmt.Println("\nNothing big found.")
	}
	fmt.Printf("\n%s can be freed safely (caches that rebuild themselves): %s\n", bold(gb(safe)), bold("devicetally clean"))
	if !full {
		fmt.Println(dim("Some folders were skipped: give your terminal Full Disk Access to see everything."))
	}
	return nil
}

// printTrend draws free space over the readings of the last days, when there are at least two.
func printTrend(days []storage.Day) {
	if len(days) < 2 {
		return
	}
	free := make([]int64, len(days))
	for i, d := range days {
		free[i] = int64(d.Free)
	}
	change := free[len(free)-1] - free[0]
	sign := "+"
	if change < 0 {
		sign, change = "-", -change
	}
	first, _ := time.Parse("2006-01-02", days[0].Day)
	fmt.Printf("%s  %s  %s\n", pad("Free space", 17), spark(free), dim(fmt.Sprintf("%s%s since %s", sign, gb(uint64(change)), first.Format("Jan 2"))))
}

// sampleDisk notes today's free space in the storage history, once a day (a tiny marker file says
// whether today is done, so the frequent syncs don't read the whole history).
func sampleDisk(home string) {
	dir, now := state.Dir(), time.Now()
	if storage.SampledToday(dir, now) {
		return
	}
	h, err := storage.LoadHistory(dir)
	if err != nil {
		return
	}
	if free, total, err := storage.Disk(home); err == nil {
		h.AddDay(now, free, total)
		if h.Save(dir) == nil {
			storage.MarkSampled(dir, now)
		}
	}
}

// gb is a size for people: "14.1 GB", "340 MB".
func gb(b uint64) string {
	if b >= 1e9 {
		return fmt.Sprintf("%.1f GB", float64(b)/1e9)
	}
	return fmt.Sprintf("%.0f MB", float64(b)/1e6)
}
