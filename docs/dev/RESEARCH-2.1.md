# Research for 2.1 (11 Dec 2026)

Three questions from the owner's review of 2.0: what current taste says about calm, native-looking data apps; how other tools show agent states and what agents are doing; and what a good app icon is now. Reddit blocked fetching, so community taste comes from designer blogs, Hacker News, Apple's guidance and the source of open tools.

## 1. Look: what reads as crafted, what reads as generated

- The commonest "generated" tells: gradients, glass panels, coloured card-edge stripes, all-caps labels, emoji as icons ([Krebs](https://www.adriankrebs.ch/blog/design-slop/), [Gigazine summary](https://www.gigazine.net/gsc_news/en/20260423-design-slop)); nested cards and one radius and padding for everything ([LLM UI smells](https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb), [Canatselis](https://world.hey.com/kostac/spot-the-slop-a-ui-designer-s-guide-to-fixing-ai-defaults-4c448c9c)).
- Neutrals plus one deliberate accent; a colour means one thing; tint only the primary action ([HIG Color](https://developer.apple.com/design/human-interface-guidelines/color)). No glass in the content layer ([HIG Materials](https://developer.apple.com/design/human-interface-guidelines/materials)).
- Navigation recedes: Linear dimmed its sidebar, softened borders and moved to a less saturated grey ([Linear, Mar 2026](https://linear.app/now/behind-the-latest-design-refresh)).
- A web view passes as native with the system font at about 13 px, default cursor, no hover highlight on most controls ([Raycast](https://www.raycast.com/blog/a-technical-deep-dive-into-the-new-raycast), [Demedes](https://dev.to/vadimdemedes/making-electron-apps-feel-native-on-mac-52e8)).
- Charts: a one-sentence takeaway above each; small charts bare, large ones about four gridlines ([WWDC22 110340](https://developer.apple.com/videos/play/wwdc2022/110340/), [110342](https://developer.apple.com/videos/play/wwdc2022/110342/)); one colour by default, neutral for less important data, at most 5 or 6 ([Atlassian](https://atlassian.design/foundations/color/data-visualization-color)); never colour alone, gaps between stacked segments ([HIG Charts](https://developer.apple.com/design/human-interface-guidelines/charts)). Tabular numerals, semi-transparent borders ([Vercel](https://vercel.com/design/guidelines)).
- Models: Battery settings (fixed 0 to 100% axis, one colour), Storage settings (one stacked bar with gaps), Health trend tiles, Stocks (one line and a range picker), Weather's plain headline above a chart.
- Disagreements: Apple says not every screen needs a chart ([HIG Charting data](https://developer.apple.com/design/human-interface-guidelines/charting-data)); users complain when apps reopen maximised ([Apple Community](https://discussions.apple.com/thread/256234304)), so the window remembers how it was left; Liquid Glass is contested and a web view can't render it, so content stays opaque.

Muted palette (OKLCH chroma about 0.08 to 0.14; checked for contrast and colour-blind separation with the dataviz validator, all pass): light `#4072C5` blue, `#BE811B` amber, `#29A077` green, `#683987` violet, `#A03F40` red; dark `#4F8BD6`, `#B98618`, `#3AAC83`, `#9A7FD1`, `#C34F51`. Published palettes (Okabe-Ito, Tableau) fail 3:1 on white for orange, which is why amber is an ochre.

## 2. Agent states in other tools

| Tool | Idle or seen | Working | Needs you | Done |
|---|---|---|---|---|
| Claude Code agent view ([docs](https://code.claude.com/docs/en/agent-view)) | dimmed | animated `✽` | yellow `✻` | green |
| VS Code agent sessions (source) | small muted dot | spinner | `?` | unread: large filled dot |
| Zed (source) | no icon | rotating circle | warning triangle | unseen: filled circle |
| Crystal / Nimbalyst (source) | | spinner | pause circle, amber | unviewed: bell; viewed: check circle |
| Claude Island (source) | nothing | cycling `· ✢ ✳ ∗ ✻ ✽` | hand | check, 30 s |
| claude-lights (README) | grey dot | spinning gear | `!` | `✓` until looked at |
| claude-beacon, claude-status-bar (README) | plain logo | animated logo | paused dot | green check / idle |
| Dropbox menu bar ([help](https://help.dropbox.com/sync/macos-sync-icons)) | plain logo | circle with arrows | badge | plain logo |

What follows from it:
1. Nobody uses a sparkle or burst for done: the sparkle family is Claude's own *working* spinner. That is why "burst" and "spark" misread.
2. A hollow ring is ambiguous for idle; menu-bar apps rest on their plain logo.
3. Done splits into "not yet looked at" (a filled mark or a check) and "seen" (back to the resting look).
4. Needs-you is always its own shape (`!`, `?`, triangle, hand) plus amber or yellow.
5. Complaints are about waiting looking like done ([Cursor forum](https://forum.cursor.com/t/agent-window-statuses-broken/157310)). And a turn that ends while background tasks still run is not done (`Stop.background_tasks`, [hooks docs](https://code.claude.com/docs/en/hooks)).

## 3. Showing what agents do and load

Ranked by demand: (1) the current tool and its target, and the last message ([claude-code#21151](https://github.com/anthropics/claude-code/issues/21151), 186 upvotes); (2) context-window use and compaction ([claude-devtools](https://github.com/matt1398/claude-devtools), [ccstatusline](https://github.com/sirmalloc/ccstatusline)); (3) tokens and cost per session; (4) files changed and lines added or removed; (5) subagents and background tasks; (6) the plan or to-do list; (7) the inventory of CLAUDE.md, skills, MCP servers and hooks ([opcode](https://github.com/winfunc/opcode)). Direct demand for (7) is thin; it is the owner's request and a differentiator.

Local sources (Claude Code 2.1.318): memory files and rules ([memory](https://code.claude.com/docs/en/memory)); `{~/.claude, .claude}/skills/<name>/SKILL.md`, `agents/*.md`, `commands/*.md` ([skills](https://code.claude.com/docs/en/skills)); MCP in `~/.claude.json` and `.mcp.json` ([mcp](https://code.claude.com/docs/en/mcp)); plugins in `~/.claude/plugins/installed_plugins.json`; transcripts under `~/.claude/projects/<project>/<session>.jsonl` with `tool_use` blocks, `Skill` and `Agent` calls, `compact_boundary`, `cost-state` and `instructions` attachments (observed; the row schema is undocumented). Codex: `~/.codex/config.toml`, `AGENTS.md`, skills in `.agents/skills` ([docs](https://learn.chatgpt.com/docs/agent-configuration/agents-md)). Tool inputs, instruction files and MCP settings are sensitive: shown on this computer only, never uploaded, and MCP arguments, environment and full URLs are never read out.

## 4. App icon

- macOS 26 and 27 re-mask rounded-rectangle icons; odd shapes are shrunk onto a grey plate ([HIG](https://developer.apple.com/design/human-interface-guidelines/app-icons), [WWDC25-220](https://developer.apple.com/videos/play/wwdc2025/220)). `.icns` master: 824 px body on a 1024 canvas, radius 185.4. Filled shapes, bold lines, rounded ends, a soft gradient; no thin lines or baked shadows.
- Taste: leave room around the symbol, own one colour and a silhouette ([Skiles](https://www.revenuecat.com/blog/growth/matthew-skiles-icon-visual-designer-launched-podcast-2026), [Rogue Amoeba](https://weblog.rogueamoeba.com/2026/06/26/free-the-icons/)); avoid the generic first-draft look ([Nielsen](https://blog.jim-nielsen.com/2026/rotten-macos-icon-design/)).
- Menu bar: black-and-clear template art, about 16 pt in a 22 pt area ([HIG](https://developer.apple.com/design/human-interface-guidelines/the-menu-bar), [Bjango](https://bjango.com/articles/designingmenubarextras/)).
- Neighbours: TokenMonitor is a black circle with a dot and "<" (close to the old DeviceTally icon), CodexBar a black plate with a mint meter, Tailscale a dot grid, Claude a spark on terracotta, Stats waves on grey. No developer tool uses tally marks; they are the name made literal.
