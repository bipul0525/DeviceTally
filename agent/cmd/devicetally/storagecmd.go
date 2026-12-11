package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"runtime"

	"devicetally/agent/internal/storage"
)

// storageCmd: `storage [--json]` lists what takes space; `storage trash [--json] <path>` moves one
// listed cache to the Trash (`--check`: only says whether it may). The app's Storage tab runs these.
func storageCmd(args []string) error {
	asJSON, check := false, false
	var rest []string
	for _, a := range args {
		if a == "--json" {
			asJSON = true
		} else if a == "--check" {
			check = true
		} else {
			rest = append(rest, a)
		}
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	out := json.NewEncoder(os.Stdout)
	if len(rest) > 0 && rest[0] == "trash" {
		if len(rest) != 2 {
			return errors.New("usage: devicetally storage trash <path>")
		}
		if check {
			// The app on macOS moves it itself, with Finder's Put Back record, once this says yes.
			if err := storage.Check(home, rest[1]); err != nil {
				return err
			}
			return out.Encode(map[string]bool{"ok": true})
		}
		to, err := storage.Trash(home, rest[1])
		if err != nil {
			return err
		}
		if asJSON {
			return out.Encode(map[string]string{"trashed": to})
		}
		fmt.Println("Moved to the Trash:", rest[1])
		return nil
	}
	if len(rest) > 0 {
		return errors.New("usage: devicetally storage [--json] | devicetally storage trash <path>")
	}
	full := storage.FullAccess(home, runtime.GOOS)
	items := storage.Scan(home, runtime.GOOS, full)
	if asJSON {
		return out.Encode(map[string]any{"full_access": full, "items": items})
	}
	group := ""
	var safe uint64
	for _, it := range items {
		if it.Group != group {
			group = it.Group
			fmt.Printf("\n%s\n", group)
		}
		fmt.Printf("  %9s  %-7s  %s\n", gb(it.Bytes), it.Risk, it.Name)
		if it.Risk == "safe" && it.Trash {
			safe += it.Bytes
		}
	}
	if len(items) == 0 {
		fmt.Println("Nothing big found.")
	}
	fmt.Printf("\n%s can be freed safely (caches that rebuild themselves).\n", gb(safe))
	if !full {
		fmt.Println("Some folders were skipped: give your terminal Full Disk Access to see everything.")
	}
	return nil
}

// gb is a size for people: "14.1 GB", "340 MB".
func gb(b uint64) string {
	if b >= 1e9 {
		return fmt.Sprintf("%.1f GB", float64(b)/1e9)
	}
	return fmt.Sprintf("%.0f MB", float64(b)/1e6)
}
