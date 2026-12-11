package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"time"

	"devicetally/agent/internal/audit"
	"devicetally/agent/internal/state"
	"devicetally/agent/internal/syncer"
)

// logAudit writes one audit entry; best effort (the action itself goes ahead either way).
func logAudit(actor, action string, detail any) {
	var b json.RawMessage
	if detail != nil {
		b, _ = json.Marshal(detail)
	}
	audit.Add(state.Dir(), actor, action, b)
}

// uploadAudit sends the entries the server doesn't have yet (an older server without the
// endpoint answers 404 and nothing more happens).
func uploadAudit(c *syncer.Client, st *state.State) {
	st.AuditSeq, _ = audit.Upload(state.Dir(), st.AuditSeq, func(pub string, e []audit.Entry) (int64, error) {
		return c.Audit(pub, e)
	})
}

// auditCmd is `devicetally audit [--json] [--verify]` and `devicetally audit add --actor … --action …`.
func auditCmd(args []string) error {
	if len(args) > 0 && args[0] == "add" {
		fs := flag.NewFlagSet("audit add", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		actor := fs.String("actor", "", "")
		action := fs.String("action", "", "")
		detail := fs.String("detail", "", "")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		switch *actor {
		case "user", "admin", "app", "tracker":
		default:
			return fmt.Errorf("usage: devicetally audit add --actor user|admin|app|tracker --action WORD [--detail JSON]")
		}
		if *action == "" {
			return fmt.Errorf("--action is required")
		}
		e, err := audit.Add(state.Dir(), *actor, *action, json.RawMessage(*detail))
		if err != nil {
			return err
		}
		fmt.Println(e.Seq)
		return nil
	}
	asJSON, verify := hasFlag(&args, "--json"), hasFlag(&args, "--verify")
	if len(args) > 0 {
		return fmt.Errorf("usage: devicetally audit [--json] [--verify]")
	}
	list, err := audit.Read(state.Dir())
	if err != nil {
		return err
	}
	broken, err := audit.Verify(state.Dir())
	if err != nil {
		return err
	}
	if asJSON {
		if list == nil {
			list = []audit.Entry{}
		}
		printJSON(map[string]any{"entries": list, "verified": broken == 0, "broken_at": broken})
	} else if verify {
		if broken == 0 {
			fmt.Printf("%s %d entries, chain intact\n", green("✓"), len(list))
		}
	} else {
		if len(list) == 0 {
			fmt.Println(dim("No entries yet."))
		}
		for _, e := range list {
			mark := green("✓")
			if broken != 0 && e.Seq >= broken || e.Seq == 0 {
				mark = red("✗")
			}
			detail := ""
			if len(e.Detail) > 0 && string(e.Detail) != "null" {
				detail = dim(short(string(e.Detail), 60))
			}
			fmt.Printf("%s %s  %s  %s  %s\n", mark, time.UnixMilli(e.At).Format("Jan 2 15:04"), pad(e.Actor, 7), pad(e.Action, 16), detail)
		}
	}
	if broken != 0 {
		return fmt.Errorf("the audit log was changed: the chain breaks at entry %d", broken)
	}
	return nil
}
