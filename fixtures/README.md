Synthetic test data shaped like Claude Code 2.1.283 transcripts (no real content).

- `transcripts/session.jsonl`: two prompts, a meta line, an automated task notification (not a prompt), a tool result, one reply with a 1-hour cache split (`msg_B`), one reply written on two lines with growing counts (`msg_A`), a `<synthetic>` error line, two titles.
- `transcripts/subagent.jsonl`: a subagent file for the same session.
- `project-key.json`: git remote -> project key vectors.
- `transcripts/interrupted.jsonl`: a turn the user stopped in the VS Code extension (a declined tool, then `[Request interrupted by user for tool use]`, then the bookkeeping lines Claude Code writes after it). Claude Code runs no Stop hook for it.
- `transcripts/detail.jsonl`: shaped like Claude Code 2.1.318. An earlier task, then the current one: a prompt with editor markup, a Skill call, two TodoWrite lists, Bash, Edit, Write and NotebookEdit calls, a subagent started as `Agent` and as `Task` with its lines in the same file (`isSidechain`), an MCP tool, a compaction, and the messages Claude Code generates in between (a `<task-notification>`, a subagent hand-back, a compaction summary, a `<system-reminder>`, a declined tool and `[Request interrupted…]`), then `last-prompt` and `cost-state`. For `devicetally agents --detail`.
- `prompts.json`: prompts as the `UserPromptSubmit` hook and the transcript carry them, with what the person typed (`text`) and whether they typed it at all (`typed`).
- `hooks/prompt-handback.json`: the `UserPromptSubmit` input when a background subagent reports back (not a prompt). `hooks/stop-background.json`, `hooks/stop-shell.json`: `Stop` inputs with a subagent still running (the session isn't done) and with only a background shell left (it is).
- `drift/`: synthetic Claude config folder for `devicetally drift`; two models, versions 2.1.316 → 2.1.318, errors, interrupts, a queued prompt, a peer hand-back, a compaction, a subagent file.
