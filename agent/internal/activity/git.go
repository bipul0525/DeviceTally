package activity

import (
	"context"
	"os/exec"
	"strings"
	"time"
)

// Git is the state of the work tree a session runs in.
type Git struct {
	Branch    string `json:"branch"` // "HEAD" when no branch is checked out
	Changed   int    `json:"changed"`
	Untracked int    `json:"untracked"`
}

// GitStatus asks git about dir. Nil when dir isn't in a work tree, git isn't installed, or it
// doesn't answer in 2 seconds. It takes no lock, so an agent's own git commands aren't held up.
func GitStatus(dir string) *Git {
	if dir == "" {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", "--no-optional-locks", "status", "--porcelain=v1", "-b")
	cmd.Dir = dir
	cmd.WaitDelay = time.Second // a helper git left behind must not keep this waiting
	out, err := cmd.Output()
	if err != nil {
		return nil
	}
	g := &Git{}
	for _, line := range strings.Split(strings.TrimRight(string(out), "\n"), "\n") {
		switch {
		case strings.HasPrefix(line, "## "): // ## main...origin/main [ahead 1] | ## No commits yet on main | ## HEAD (no branch)
			g.Branch = strings.TrimPrefix(strings.TrimPrefix(line, "## "), "No commits yet on ")
			g.Branch, _, _ = strings.Cut(g.Branch, "...")
			g.Branch, _, _ = strings.Cut(g.Branch, " ")
		case strings.HasPrefix(line, "??"):
			g.Untracked++
		case line != "":
			g.Changed++
		}
	}
	return g
}
