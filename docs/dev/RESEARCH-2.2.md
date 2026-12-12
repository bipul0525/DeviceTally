# Research for DeviceTally 2.2 (12 Dec 2026)

Three questions, each researched on the public web before anything was built:

1. **What is missing in this market** that a free, always-on, multi-device tracker could do better than anything else? (Part 1)
2. **What do current products draw instead of bar charts**, and what should a menu-bar panel look like in 2026? (Part 2)
3. **What logo would people remember?** (Part 3)

The reports below are kept as written, with their sources and with what could not be verified. Counts are reactions or points on the day of the research.

## What 2.2 takes from this

| Finding | What 2.2 does |
|---|---|
| Nobody shows what happened across all agents while you were away (`/recap` is one session, text only) | **While you were away:** one card when you come back, with every agent that finished or needs you, what it changed, and its last sentence. No model call |
| "Done" can't be trusted; the top complaint on Claude Code's tracker | **Proof of done:** each finished task says whether tests ran after the last edit and passed, ran before later edits, or failed; and what is not committed. On the card, in the alert and in the recap |
| Agents hang or loop silently | **Stuck signs:** the same command failing over and over, the same file read and edited back and forth, or no sign of life mid-turn. Shown on the card and sent as a "needs you" alert |
| Parallel agents edit the same file and you find out at merge | **Same-file sign:** a card says when another live session is editing the same file |
| "Did the model get worse, or is it me?" | **Quality:** six signals per day from your own transcripts (tool errors, reads per edit, interrupts, tool calls per prompt, output per reply, compactions), with the days Claude Code changed version marked. Signals, not proof |
| Limits vanish; only 5-hour pace existed | **Plan limits with pace:** the 5-hour and the weekly window as bars with an even-pace marker and "At this pace it runs out Thursday about 16:00" |
| Jump to the agent's window is table stakes | **Jump:** one click on a card brings the terminal or editor that session runs in to the front |
| Permission prompts keep interrupting; native tools suggest rules only on request | **Interruptions:** which prompts keep coming, with one click to allow the safe ones (risky ones are marked and never offered as one click) |
| Column charts with axes and gridlines read dated | None left. Trends with a scrub read-out, calendar heat, ribbons, rows with an inline fill, dot grids, rings only for one share |
| Menu-bar panels: one idea per panel, 340 px, bare charts | Every panel rebuilt on one kit (Part 2, "Panel kit") |
| A mark people can name in three words | **Tally the sheep** (Part 3) |

Not built in 2.2, on purpose: the limit drain split by cause (needs per-cause rollups on the server), universal undo (writes to the user's `.git`), a transcript viewer, answering agent questions from the phone, account rotation (likely against provider terms), anything that needs a model call.

---

# Part 1: market gaps

### Market gaps for DeviceTally (research as of 12 Dec 2026)

Nearly every idea already exists as a small tool or a native Claude Code command. The real gap is doing them cross-agent, cross-device, always-on and graphical, from local data with no model call. Orchestrators, notch apps and usage meters are saturated. Three things are thin everywhere: trust in "done", an explanation of where the limit went, and one view of what happened while you were away.

Claude Code itself now ships `/recap` and an away summary, `claude agents`, `/skill-doctor`, `/doctor prompt-audit`, `/auto-mode-setup`, `/insights`, auto-continue at limit reset and auto mode by default ([changelog](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md)). Several of your example ideas die on that.

#### (A) Ranked opportunities

Counts are 👍 reactions unless marked otherwise. CC = anthropics/claude-code.

| # | Name | Pain | Evidence | Who does it now | Local data | Effort | Wow |
|---|---|---|---|---|---|---|---|
| 1 | Return briefing | You come back to several agents and scroll each terminal to learn what happened | Reddit: "having to scroll back and read in case any of the sessions did something disastrous" ([50 comments](https://www.reddit.com/comments/1x0r5v3)); "knowing what needs my attention" ([64 comments](https://www.reddit.com/comments/1y50i95)); Harvard/Jellyfish paper, review time +49% ([HN 334 pts](https://news.ycombinator.com/item?id=50538303)) | `/recap`: one session, 400 characters of text. [coucou](https://github.com/Louis-CFM/coucou) morning brief: model-written. None cross-agent or cross-device | Stop/PostToolUse hooks, `last_assistant_message`, git diff stat, transcript usage, OS idle time | S–M | 9 |
| 2 | Proof-of-done | "Done" can't be trusted; checking is manual | [CC #42796](https://github.com/anthropics/claude-code/issues/42796) (2,072) lists "claims completion against instructions"; [#104504](https://github.com/anthropics/claude-code/issues/104504) "tests pass" from a stale run; HN: "You never trust an initial done" | [proof](https://github.com/EricFinland/proof) (1 star, blocking Stop hook); Foremerge gate. No monitor app | Bash calls and results after the last Edit, git status, edits to test files | M | 9 |
| 3 | Limit drain explainer and weekly pace | Limits vanish and nobody knows why or on which machine | [CC #16157](https://github.com/anthropics/claude-code/issues/16157) (698; 1,507 comments), [#38335](https://github.com/anthropics/claude-code/issues/38335) (476), [#46829](https://github.com/anthropics/claude-code/issues/46829) (244), [Codex #28879](https://github.com/openai/codex/issues/28879) (363); [HN 331 pts](https://news.ycombinator.com/item?id=47586176), [HN 706 pts](https://news.ycombinator.com/item?id=48883275) | [claumon](https://github.com/fabioconcina/claumon) (17 stars), [Usage-Monitor](https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor) (8.8k), ccstatusline (5-hour only), `/usage` attribution (one machine). None across devices | Statusline `rate_limits`, transcript usage by session, subagent and cache, per-device rollups | M | 8 |
| 4 | Stall and spin detector | Agent hangs or loops silently | [CC #26224](https://github.com/anthropics/claude-code/issues/26224) (152; hangs 5–20 min), [#46987](https://github.com/anthropics/claude-code/issues/46987) (168), [#24585](https://github.com/anthropics/claude-code/issues/24585) (38); Reddit "keeps re-reading files… wasting tokens" ([score 81](https://www.reddit.com/comments/1tshu54)); [cmux #1027](https://github.com/manaflow-ai/cmux/issues/1027) flaky status (45) | claumon (time threshold only); `/usage` Loops (only `/loop` tasks). None detect busy without progress | Hook event gaps, repeated tool and input failures, Read/Edit ping-pong, tokens vs files changed, StopFailure | M | 8 |
| 5 | Drift monitor | "Is it me or did the model or CLI get worse?" | CC #42796: author mined 6,852 sessions to prove it (2,072; [HN 1,364 pts](https://news.ycombinator.com/item?id=47660925)); [HN 1,085 pts](https://news.ycombinator.com/item?id=46978710); [CC #46917](https://github.com/anthropics/claude-code/issues/46917) (216) | [claude-session-analyzer](https://github.com/lucemia/claude-session-analyzer) (16 stars, CLI); CC-Canary (skill). None always-on | Transcripts (read:edit ratio, tool errors, thinking signature length, version, model), Interrupt hook, Context inventory changes | M | 8 |
| 6 | Collision radar | Parallel agents edit the same files; found at merge | [Foremerge Show HN](https://news.ycombinator.com/item?id=49789356) (45 pts); [CC #21236](https://github.com/anthropics/claude-code/issues/21236) (110) and [#12513](https://github.com/anthropics/claude-code/issues/12513) (79) want worktrees off, so agents share a working copy | [Foremerge](https://github.com/naw103/foremerge) (410 stars, agents must cooperate); [clash](https://github.com/clash-sh/clash) (66). None passive | Edit/Write paths per session, cwd and worktree, `git merge-tree`, listening ports | M | 7 |
| 7 | Attention queue | Several agents wait; which costs most to leave? | Reddit 1y50i95; [Ask HN](https://news.ycombinator.com/item?id=47944917) "herding cats"; [Codex #28969](https://github.com/openai/codex/issues/28969) (223): questions auto-resolve in 60 s; [CC #66115](https://github.com/anthropics/claude-code/issues/66115) cache-expiry cost (21) | None found; `claude agents` lists but doesn't rank | Wait timestamps, prompt-cache age, blocked subagents, limit windows | S–M | 7 |
| 8 | Universal undo (snapshot per turn) | No reliable rollback; bash edits escape checkpoints | [Codex #9203](https://github.com/openai/codex/issues/9203) (511), [#11626](https://github.com/openai/codex/issues/11626) (235); [CC #87575](https://github.com/anthropics/claude-code/issues/87575) (44) | `/rewind` (tool edits only), Cursor checkpoints. None cross-agent | UserPromptSubmit hook plus hidden git refs (writes to `.git`) | M–L | 8, risky |
| 9 | Blast-radius ledger | Fear of destructive or out-of-scope actions | [Codex #59060](https://github.com/openai/codex/issues/59060) (546 👍, 3,489 reactions); [HN 664 pts](https://news.ycombinator.com/item?id=48348578); Anthropic: users approve 93–97% of prompts | Auto mode blocks but doesn't summarise; Vigilo (4 stars); Dippy (245) | PreToolUse `tool_input` (sudo, rm -rf, force push, paths outside the project, `.env` reads), your audit log | S | 6 |
| 10 | Compaction journal | Context compacts and you can't see what was lost | [CC #27242](https://github.com/anthropics/claude-code/issues/27242) (93), [#17428](https://github.com/anthropics/claude-code/issues/17428) (92), [#98747](https://github.com/anthropics/claude-code/issues/98747) (33) | [claude-devtools](https://github.com/matt1398/claude-devtools) (4k stars) | Transcripts (pre-compaction kept), PreCompact hook | S–M | 5 |
| 11 | Jump to exact terminal, on Windows and Linux too | Which window is that agent in? | Headline feature of Vibe Island, [Open Island](https://github.com/Octane0411/open-vibe-island) (2.1k), coucou (7.6k); [cmux #330](https://github.com/manaflow-ai/cmux/issues/330) Linux (169), #1012 Windows (52) | macOS well covered; Windows and Linux: none found | Session PID to tty to terminal, `claude agents --json` | M–L | 6 |
| 12 | Leftovers sweeper | Orphan dev servers, ports and worktrees from ended sessions | cmux thread (port collisions, CPU/RAM); [CC #19393](https://github.com/anthropics/claude-code/issues/19393) (34); Reddit "18 agents… watch disk I/O" (score 67) | Vibe Island (ports, stop; paid, macOS) | Process tree per session, background Bash records, `git worktree list` | S–M | 5 |
| 13 | Local session search ("which session touched this file?") | Finding past work | CC #27242; claude-mem (122k stars) shows memory demand | claude-devtools, coucou, VS Code | Transcripts, local only | M | 5 |
| 14 | Weekly digest card | Shareable summary | coucou weekly recap, `/insights` | Several | Existing rollups | S | 4 |

#### (B) Build these five first

**1. Return briefing.** When you return (idle ends, lid opens, or you tap a phone alert), the popover shows one card per agent that changed state, sorted by cost of delay (this absorbs #7). Each card is a row of chips: outcome (done, waiting, stalled, died), files changed as +/− bars, a tests chip, share of limit spent, and the agent's last sentence. A red chip appears only for risky actions. One "Seen" click clears it. It needs no model call and covers Codex and other computers.

**2. Proof-of-done.** On every Stop, show three chips beside "Done":
- **Tests:** ran after the last edit and passed, ran before the last edit, failed, or never ran.
- **Tree:** uncommitted files and unpushed commits.
- **Flags:** test files edited, skips added, assertions removed.

The tick is green only when all three are clean; otherwise the alert reads "Done, but tests last ran before 3 edits". It never blocks the agent.

**3. Stall and spin.** Add a slow amber pulse to the status glyph for "busy without progress". Triggers:
- no hook event for N minutes mid-turn;
- the same command failing three times;
- one file read and edited back and forth;
- tokens rising with no file change.

The card says one line, such as "Spinning 14 min: `npm test` failed 4 times", with a tokens-versus-files sparkline. Thresholds come from the user's own median turn length. Alerts use the existing channels and quiet hours.

**4. Limit drain explainer.** Beside the plan rings, draw one stacked bar per window split by computer, project and cause (main turns, subagents, cache re-creation after idle, loops, headless runs). One sentence sits under it: "At this pace the weekly limit ends Thursday about 16:00; the desktop's overnight loop is 38% of it." Limits are per account and every other tool sees one machine, so only a multi-device tracker can draw this. Alert once, when the forecast crosses the reset time.

**5. Drift monitor.** One small chart per model: read-before-edit ratio, tool error rate, interrupts per session, thinking-depth proxy, tokens per turn. Vertical markers show Claude Code version changes and your own changes (CLAUDE.md edits, added MCP servers and skills). A headline reads "Since 2.1.100: tokens per turn +22%". Add an export button for filing an issue. Label these as signals, not proof; the proxies can mislead.

#### (C) Table stakes still missing

Judged from your feature list plus a quick grep, not a code audit.

| Missing | Who has it |
|---|---|
| Jump to the exact terminal tab or pane from an alert | Vibe Island, Open Island, coucou, cmux |
| Answer agent questions and review plans from tray or phone (you only approve permissions) | Vibe Island, coucou, Open Island, Remote Control |
| Weekly-limit forecast (you have 5-hour pace only, `app/src/window.tsx`) | claumon, Usage-Monitor |
| Per-file diff of what an agent changed | coucou, Conductor, Paradev |
| Transcript viewer with search | claude-devtools, VS Code |
| Cursor, Gemini/Antigravity, Copilot CLI coverage | Vibe Island (31 agents), Open Island, coucou |
| Background tasks and ports per agent, with stop | Vibe Island |
| A second state source (`claude agents --json`, OSC 7501) so status isn't hook-only | cmux's flaky status (#1027) shows why |

CodexBar's top complaints are bloat ([#1364](https://github.com/steipete/CodexBar/issues/1364), 37), lag (#1274, 35) and repeated keychain prompts (#108, #340, about 36 each). Avoid all three.

#### (D) Considered and killed

| Idea | Why |
|---|---|
| Allow-rule suggester from approvals | Native: `/auto-mode-setup`, `/insights`, a bundled fewer-permission-prompts skill; auto mode is default since Aug 2026. The remaining pain is Claude Code's matcher bugs ([#30519](https://github.com/anthropics/claude-code/issues/30519), 80) |
| CLAUDE.md and skills doctor | Native: `/skill-doctor`, `/doctor prompt-audit`, `/context` suggestions |
| Per-session recap text | Native `/recap`; only the cross-agent briefing survives |
| Resume at limit reset; keep the Mac awake | Both native |
| Handoff notes between computers | Native `/teleport` and session sync; modest demand ([#31992](https://github.com/anthropics/claude-code/issues/31992), 25); uploading transcripts fights your redact-on-device rule |
| Budget caps that stop agents | `--max-budget-usd` exists; subscribers don't pay per token; top request has 5 👍. Keep as an alert inside #3 |
| Dollar "receipts" per task | Weak evidence; show percent of weekly limit per task inside #3 |
| Account rotation | Demand is real (claude-swap 5.3k stars, [CC #18435](https://github.com/anthropics/claude-code/issues/18435), 1,190) but likely breaks provider terms; display only |
| Orchestrator, kanban, worktree manager | Saturated: vibe-kanban 29k, cmux 29k, Paseo 28k, Happy 25k, plus `claude agents` and GitHub Agent HQ |
| Network egress or privacy monitor | Big demand ([HN 2,445 pts](https://news.ycombinator.com/item?id=48734373), [1,616 pts](https://news.ycombinator.com/item?id=50385272)) but needs a proxy, not your local data |
| Model-judged review of agent output | Needs model calls; crowded |

#### Unverified or thin

- **Reddit:** direct fetch was blocked (302/403). I used the Arctic Shift archive; most keyword searches timed out, so Reddit is under-sampled and scores may be stale.
- **Secondary sources:** the Harvard paper figures, Anthropic's 93% vs 97% approval figure (its own pages disagree) and Vibe Island's price all come from coverage, not the primary source.
- **"None found" claims:** these rest on README keyword scans of about 23 tools plus GitHub repo search; they are not exhaustive.
- **Not researched in depth:** Cursor forum, Devin/Jules, Warp/Ghostty, lobste.rs, dev.to. Agent HQ is launch coverage only.
- **Proof-of-done demand:** this is one mega-issue plus many low-reaction reports, not a single high-count request.
- **Universal undo:** it writes to users' `.git`; treat it as a separate decision.

---

# Part 2: charts and panels

### UI and chart research for the DeviceTally redesign (web research only; no project files edited)

**Headline:** every axis-and-gridline column chart can be replaced with idioms that current products ship, and that handle sparse data better. One caveat: no fetched source says the bar mark itself is dated. Apple's HIG still recommends bars for per-day sums ([HIG Charts](https://developer.apple.com/design/human-interface-guidelines/charts)), and iOS 26 Battery and Linear Insights still use them ([MacRumors](https://www.macrumors.com/2025/06/09/ios-26-battery-settings-overhaul/), [Linear](https://linear.app/docs/insights)). What sources call out is the frame: axis labels and gridlines on small charts, legends, dense grids ([WWDC22 110342](https://developer.apple.com/videos/play/wwdc2022/110342/), [110340 notes](https://wwdcnotes.com/documentation/wwdc22-110340-design-an-effective-chart/)). The owner's rule is stricter than the evidence, but easy to honour.

Five places in `docs/dev/DESIGN.md` (2.1 section) now conflict with the rule: the Usage daily chart, Sessions "bars above the list", Your week hours per day, the Alerts "24-hour bar", and Storage "horizontal bars on one scale".

Values marked *(derived)* are my recommendations anchored to the cited ranges, not quoted numbers.

#### 1. What to use instead of column charts

| Data shape | Top pick | Why it survives sparse data | Named examples | Second choice / avoid |
|---|---|---|---|---|
| One value per day, 7/30/90/365 days | **Calendar heatmap** with 4 stepped levels plus empty, levels set by quantiles of non-zero days *(derived)* | An empty cell is a valid state; one outlier day cannot flatten the rest | GitHub contributions calendar ([docs](https://docs.github.com/en/account-and-profile/concepts/contributions-on-your-profile)); Claude Code `/usage` Stats tab, reported as a 12-week GitHub-style heatmap with 4 levels ([post](https://blog.vincentqiao.com/en/posts/claude-code-stats/); official docs only say "activity stats", [commands](https://code.claude.com/docs/en/commands)); FT: "great way of showing temporal patterns… at the expense of showing precision" ([Visual Vocabulary](https://github.com/Financial-Times/chart-doctor/blob/main/visual-vocabulary/README.md)) | Pair with a **cumulative burn-up plus dotted even-pace line**: Copilot Money (solid actual, dotted ideal, "$1,380 left" hero) ([help](https://help.copilot.money/en/articles/6045480-dashboard-tab)); Linear burn-up ([changelog](https://linear.app/changelog/2023-06-15-burn-up-charts)). Smooth area with scrub only with about 10+ non-zero points ([Datawrapper](https://www.datawrapper.de/blog/area-charts)). Avoid streamgraphs: "very hard" to read a group's value ([data-to-viz](https://www.data-to-viz.com/graph/streamgraph.html)) |
| Two values per day for a week | **Seven rows**: day label, one capsule on a shared scale split blue (working) and amber (waiting), values right-aligned | Rows with nothing stay as a quiet track | Apple Weather 10-day rows on one shared scale ([Apple Community](https://discussions.apple.com/thread/253179820)); iOS 26 Battery splits each day into active and idle ([MacRumors](https://www.macrumors.com/2025/06/09/ios-26-battery-settings-overhaul/)) | Dot plot showing the range per category ([FT](https://github.com/Financial-Times/chart-doctor/blob/main/visual-vocabulary/README.md)) |
| Ranked list (project, tool, model, process) | **Inline fill-bar rows**: yes, this is the current idiom | No axis; rows simply end | Plausible draws an absolutely positioned bar behind each row, width = count/max ([source](https://github.com/plausible/analytics/blob/master/assets/js/dashboard/stats/bar.js)); Tremor BarList, "Horizontal bars with a label inside", 32 px rows, 2% minimum width ([docs](https://www.tremor.so/docs/visualizations/bar-list)); Tremor is Vercel's ([Vercel](https://vercel.com/blog/vercel-acquires-tremor)). I could not confirm visually that Vercel Analytics panels use it | Lollipop only in the window ([FT](https://github.com/Financial-Times/chart-doctor/blob/main/visual-vocabulary/README.md)) |
| Count per day (sessions) | **Unit dots**: one dot per session, stacked per day | Zero is no dots; counts are literally countable | Observable Plot waffle: cells "allow easier counting" ([docs](https://observablehq.com/plot/marks/waffle)); Claude Code `/context` "colored grid" ([commands](https://code.claude.com/docs/en/commands)) | Day strip of blocks: Tremor Tracker, 32 px tall, instant hover card ([docs](https://www.tremor.so/docs/visualizations/tracker)) |

#### 2. What reads dated and what reads current

| Dated | Evidence | Current | Evidence |
|---|---|---|---|
| Axis, value labels and gridlines on a small chart | Static charts "don't require grid lines, labels"; about 4 gridlines even when large ([110342](https://developer.apple.com/videos/play/wwdc2022/110342/), [110340](https://wwdcnotes.com/documentation/wwdc22-110340-design-an-effective-chart/)) | Hero number plus bare sparkline | Health trend platters, Stocks widget ([HIG Widgets](https://developer.apple.com/design/human-interface-guidelines/widgets)); [Tufte](https://www.edwardtufte.com/notebook/sparkline-theory-and-practice-edward-tufte/) |
| Pies and donuts, especially over 5 slices | "notoriously poor" ([NN/g](https://www.nngroup.com/articles/dashboards-preattentive/)); 5 slices maximum ([Primer](https://primer.style/product/ui-patterns/data-visualization/)) | Segmented share bar with gaps | iPhone Storage ([HIG Charts](https://developer.apple.com/design/human-interface-guidelines/charts)) |
| Needle or dial gauges | Bullet graph "developed to replace the meters and gauges" ([Few](https://www.perceptualedge.com/articles/misc/Bullet_Graph_Design_Spec.pdf)); [NN/g](https://www.nngroup.com/articles/dashboards-preattentive/) | Limit bar with pace marker | Copilot; Tremor CategoryBar `marker` ([docs](https://www.tremor.so/docs/visualizations/category-bar)) |
| 3D | [NN/g](https://www.nngroup.com/articles/dashboards-preattentive/); Apple: only when "shape… is more important than the exact values" ([WWDC25 313](https://developer.apple.com/videos/play/wwdc2025/313/)) | Calendar heatmap, unit-dot grid | GitHub, Claude Code |
| Saturated or rainbow fills | Saturated colours "can quickly look too saturated" on areas; dashboards "easy on the eyes" ([Datawrapper](https://www.datawrapper.de/blog/colors-for-data-vis-style-guides)) | Inline fill-bar lists, tracker strips | Plausible, Tremor |
| Library defaults (axis lines, ticks, legend box) | shadcn's defaults remove them: `vertical={false}`, `axisLine={false}`, `tickLine={false}` ([docs](https://ui.shadcn.com/docs/components/chart)) | Smooth area, gradient fade, scrub | Stocks ([HIG Charts](https://developer.apple.com/design/human-interface-guidelines/charts)) |

#### A. Spec

**Panel kit (340 px)**

| Element | Spec | Anchor |
|---|---|---|
| Padding | 12 outer (316 content), 8 gaps, 12 between sections *(derived)* | HIG widgets: 16 standard, 11 tight ([HIG](https://developer.apple.com/design/human-interface-guidelines/widgets)); Stats: 280 wide, 8 margins ([source](https://github.com/exelban/stats/blob/master/Kit/constants.swift)) |
| Header | 44 px: 16 px glyph, title 13/600, live value or state chip on the right; no close button | Stats header 42; [HIG Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers) |
| Hero | Number 26/600 tabular, unit 11, one takeaway line at 12; hero chart 56 to 64 tall | Headline-first ([HIG Charting data](https://developer.apple.com/design/human-interface-guidelines/charting-data)) |
| Tiles | 2-up, 154 × 72, padding 10 × 12, value 20/600, label 11/500 | Small widgets "show a single piece of information" ([HIG](https://developer.apple.com/design/human-interface-guidelines/widgets)) |
| Rows | 28 px, at most 5, then "N more" opens the window | Stats process row 22; Tremor 32 |
| Height | About 560 px maximum, no scrolling *(derived)* | "Avoid making a popover too big" ([HIG](https://developer.apple.com/design/human-interface-guidelines/popovers)) |
| Footer | 36 px: text button "Open DeviceTally" on the left; gear and a "more" menu (holding Quit) on the right, 24 px hit targets | Raycast bottom action bar ([blog](https://www.raycast.com/blog/a-fresh-look-and-feel)); 24 px minimum ([Vercel](https://vercel.com/design/guidelines)) |
| Type | 11 px floor, labels only; `tabular-nums`; non-breaking space before units | [HIG Widgets](https://developer.apple.com/design/human-interface-guidelines/widgets); [Vercel](https://vercel.com/design/guidelines) |
| Combined popover | 44 px strip per module (glyph, hero value, 64 × 20 sparkline); expands in place with an animated resize | iStat combined mode ([Bjango](https://bjango.com/mac/istatmenus/)); HIG "smooth transition" on resize |
| Notification card | 340 × 68: state shape, project 13/600, one line, elapsed; one action | — |

**Chart components** (colours are the existing role tokens)

| Component | Geometry | Stroke / fill | Hover |
|---|---|---|---|
| Ring gauge | Diameters 28 / 44 / 72 / 120; stroke 10% of diameter, 3 px minimum; round caps; starts at 12 o'clock; number inside from 44 up | Track ink 8% (dark 12%). Closed ring for percent of a whole, open 270° arc for arbitrary ranges ([HIG Complications](https://developer.apple.com/design/human-interface-guidelines/complications)). One ring only; never three concentric colours ([HIG Activity rings](https://developer.apple.com/design/human-interface-guidelines/activity-rings)). Ratio from Tremor's default, radius 32 / stroke 6 ([docs](https://www.tremor.so/docs/visualizations/progress-circle)) | Value and limit in a callout |
| Hero tile + sparkline | Sparkline 64–80 × 20–24; no axes | 1.5 px line ([Plot](https://observablehq.com/plot/marks/line), [Polaris](https://github.com/Shopify/polaris-viz/blob/main/packages/polaris-viz-core/src/constants.ts)); end dot r 2; optional normal band at 8% (Tufte) | None; click opens the detail |
| Smooth area / mirror | 56–64 tall in panels, 160–200 in the window; mirror has a 1 px hairline spine, down above and up below, peak labels at the ends | 1.5 px line, 2 px from 120 tall (Primer, Polaris use 2). Curve **monotoneX**: "without spurious oscillations", so a rate never dips below zero ([D3](https://d3js.org/d3-shape/curve)). Gradient 0.30 at top to 0.03 at the baseline (shadcn: stops 0.8 to 0.1 × `fillOpacity` 0.4, [source](https://raw.githubusercontent.com/shadcn-ui/ui/main/apps/v4/registry/new-york-v4/charts/chart-area-gradient.tsx)). No gridlines in panels; at most 3 at ink 6–8% in the window. In-progress interval dashed ([Plausible](https://plausible.io/docs/guided-tour)) | Whole plot is the hit area; 1 px crosshair, dot r 3; the hero number swaps to the scrubbed value ([HIG Charts](https://developer.apple.com/design/human-interface-guidelines/charts)) |
| Share bar | Height 8 (panel) / 12 (window); 2 px gaps; outer ends rounded; at most 5 segments plus grey "other"; 3 px minimum segment | Labels directly beneath: dot, name, value | Segment at full strength, others 30% (Polaris faded opacity 0.3) |
| Limit bar + pace marker | 8 px track; pace tick 2 × 16 px in ink, perpendicular | Neutral fill; amber when 10 points ahead of pace; red when projected past 100% *(derived)*. Few: comparative measure is "a short line… perpendicular"; at most 5 ranges, ideally 3 | "62% used · 48% of the window gone" |
| Calendar / hour heatmap | Cells 12, gap 3, radius 3: 20 weeks fit 316 px, 53 weeks need 792 px. Hour grid 7 × 24: cells 11, gap 2 (310 px) | Empty ink 6%; levels at 25 / 45 / 70 / 100% of the role colour; today outlined | Cell outline 1.5 px; callout with date, value, sessions |
| Timeline lanes | Lane 18 (window) / 12 (panel), gap 6; segments radius 4, 2 px minimum; 1 px now-line; hour labels only | Blue working, amber waiting, green end dot ("Priestley timeline… when date and duration are key", FT) | Project, state, start to end, duration; click opens the session |
| Dot-matrix | Dot 6, gap 3, 10 per row, about 200 maximum; unit stated in the caption | Filled role colour; empty ink 8% | Dot group named in a callout |
| Process bars | Row 28; fill radius 6; width relative to the largest, 2% minimum | Fill role colour 14% (dark 22%); name inside left, value right | Row highlight |

**Motion and states**
- **Entrance:** once per open, about 400 ms ease-out, using `opacity`, `transform` and `stroke-dashoffset` only ([Vercel](https://vercel.com/design/guidelines)). NN/g calls 500 ms "a real drag" ([NN/g](https://www.nngroup.com/articles/animation-duration/)).
- **Updates:** 200 ms (Polaris base duration).
- **Number roll:** hero numbers only, tabular, in the style of [NumberFlow](https://number-flow.barvian.me/), which respects reduced motion by default.
- **Reduced motion:** show the final state at once ([HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion)).
- **Skeletons:** show after 150–300 ms, keep at least 300–500 ms, mirror the final layout ([Vercel](https://vercel.com/design/guidelines), [NN/g](https://www.nngroup.com/articles/skeleton-screens/)); static shapes, no shimmer loop, which also keeps the project's no-timer rule.
- **Empty:** a faint chart frame, one sentence, one action.

#### B. Infographic ideas (top pick in bold)

| Panel | Question | Ideas | Headline |
|---|---|---|---|
| Agents | Does anything need me? | **Three state counts with shapes, then one row per agent with a 60-minute micro-lane**; dot per agent coloured by state; one "today" lane | "1 needs you · 3 working" |
| Usage | Will I hit the limit before it resets? | **Limit bars with pace ticks (5-hour, weekly)**; today's cumulative line against a dotted typical day; 20-week heatmap | "62% used · resets 16:20 · on pace for 88%" |
| Network | Is it moving, and who is using it? | **Mirrored area**; top 3 processes as fill rows; today's totals as a two-part share bar | "Down 4.2 MB/s" |
| CPU | Is something hogging it? | **Hero percent, 60-second area, top 3 process rows**; per-core heat cells; ring | "23% · node 61%" |
| Memory | Am I close to running out? | **Share bar (apps, wired, compressed, free) plus pressure chip**; ring; process rows | "11.2 of 16 GB · pressure normal" |
| Disk | How much is left, and what eats it? | **Free-space ring beside a share bar by kind**; 30-day free-space sparkline with days until full; fill rows | "182 GB free" |
| Battery | How long will it last? | **Fixed 0 to 100 stepped area for 12 hours, charging shaded** (Battery settings is the HIG's own example); ring; health as a limit bar | "64% · 3 h 20 m left" |
| Clock | What time is it there, and what is next? | **24-hour band per zone with now-line, quiet hours and limit-reset tick**; rows with offsets; dial | Local time |
| Combined | What changed? | **Module strips, "needs you" pinned first**; 2-up tiles | — |
| Notification | What happened? | **State shape plus one line**; limit card with a mini pace bar | "api-server needs you · 4 min" |

| Screen | Question | Ideas | Headline |
|---|---|---|---|
| Agents | What is each doing; is any stuck? | **Live cards (current tool, context as limit bar with compaction tick, tool mix as share bar) over today's lanes per project**; "you waited" hero with strip; tool calls as unit dots | "3 working · 1 waiting 4 min" |
| Your week | How much did agents work against waiting for me? | **Seven split-capsule rows**; 7 × 24 heatmap of waiting; reply times as a dot strip with a median tick | "Agents worked 31 h; waited for you 2 h 10 m" |
| Usage | How much, and am I on pace? | **Burn-up with pace line above a calendar heatmap (7/30/90/365)**; model and computer share bars; hour heatmap | "44.5M tokens · 3 active days" |
| Sessions | How many, and which were big? | **Unit dots per day, opacity by tokens, above a list with fill-bar rows**; day strip; sessions as lanes | "18 sessions · longest 2 h 14 m" |
| Context | What is loaded before I type? | **Dot grid of the context window coloured by kind** (matches `/context`); share bar plus files as fill rows; sankey from scope to kind (not recommended; too heavy) | "Before you type: 18.4k tokens, 9%" |
| Alerts | When am I interrupted? | **24-hour band, quiet hours shaded, this week's alerts as dots**; toggle matrix; kinds as fill rows | "12 alerts · none in quiet hours" |
| System | Is the machine healthy? | **Tile grid: rings for capacities (memory, disk, battery), sparklines for rates (CPU, network)**; four small multiples on one time axis; mirrored network | "All normal" or the one exception |
| Storage | What can I free safely? | **One whole-disk share bar, "X GB can be freed", button**; places as fill rows; free-space area with a dashed projection. No treemap ([NN/g](https://www.nngroup.com/articles/dashboards-preattentive/)) | "38 GB can be freed" |
| Devices | Is every computer reporting? | **Card per computer with a 24-hour tracker strip and a usage-share fill**; 30-day heat strips; disk ring | "4 of 5 reporting · Office PC silent 3 h" |
| Settings | What is on, and what does it cost? | **Module rows with limit bars for DeviceTally's own memory and CPU against its budgets**; recorded / never picture; otherwise no chart (HIG: "Not every collection of data needs to be displayed in a chart") | "41 MB · 0.3% CPU" |

#### C. Do and don't

| Do | Don't | Source |
|---|---|---|
| Put a takeaway headline with a number above each chart | Generic titles | [110342](https://developer.apple.com/videos/play/wwdc2022/110342/) |
| Keep small charts bare; preserve the shape when they expand | Axes on tiles; a different chart in the detail view | [110342](https://developer.apple.com/videos/play/wwdc2022/110342/), [HIG Charting data](https://developer.apple.com/design/human-interface-guidelines/charting-data) |
| Encode quantity by length or position | Angle, area, or colour for magnitude | [NN/g](https://www.nngroup.com/articles/dashboards-preattentive/) |
| Separate stacked segments with gaps | Touching colours | [HIG Charts](https://developer.apple.com/design/human-interface-guidelines/charts) |
| Label directly | Remote legends | [Primer](https://primer.style/product/ui-patterns/data-visualization/) |
| Use grey for context, one colour per meaning | Many saturated hues | [Datawrapper](https://www.datawrapper.de/blog/colors-for-data-vis-style-guides) |
| Scrub across the whole plot | Hover-only critical values | [HIG Charts](https://developer.apple.com/design/human-interface-guidelines/charts) |
| Use tabular numerals | Proportional digits that shift | [Datawrapper](https://www.datawrapper.de/blog/fonts-for-data-visualization), [Vercel](https://vercel.com/design/guidelines) |
| Keep motion short, purposeful, optional | Loops; motion on frequent interactions | [HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion) |
| Use familiar forms; introduce a novel one only if central | A new chart type per card | [110342](https://developer.apple.com/videos/play/wwdc2022/110342/) |

#### D. References to imitate in spirit

| Reference | Take |
|---|---|
| Apple Battery settings ([HIG](https://developer.apple.com/design/human-interface-guidelines/charts), [iOS 26](https://www.macrumors.com/2025/06/09/ios-26-battery-settings-overhaul/)) | Fixed 0 to 100 axis, one colour, "against your typical" framing |
| Stocks, Health Trends | Hero number, bare line, continuity from tile to detail, scrub |
| Weather | Plain-sentence headline; range rows on a shared scale |
| iPhone Storage | One segmented bar with gaps |
| GitHub calendar; Claude Code `/usage` and `/context` | Heatmap and grid this audience already reads |
| Copilot Money | Solid actual line against a dotted even pace; "left" as the hero |
| Plausible, Tremor | Fill-bar lists, tracker strip, category bar with marker, dashed current period |
| iStat Menus 7, Stats | One panel per item plus a combined mode; user-set density |
| Oura ([blog](https://ouraring.com/blog/new-oura-app-experience/)), Tailscale ([blog](https://tailscale.com/blog/windowed-macos-ui-beta)) | Scores first, one daily highlight, personal baselines; keep the menu small and put depth in the window |

#### Where sources disagree
- **Rings and gauges:** NN/g and Few reject them. Apple complications, WHOOP's dials and Grafana's revamped gauge ([v13](https://grafana.com/docs/grafana/latest/whatsnew/whats-new-in-v13/whats-new-in-v13-0/)) embrace them. An iStat 7 user complained the new circle graphs "take up too much space" (MacRumors forum, via search summary). Resolution: rings only for percent of a whole, one per panel.
- **Menu or popover:** HIG says "Display a menu — not a popover" unless too complex ([HIG](https://developer.apple.com/design/human-interface-guidelines/the-menu-bar)). Tailscale says dropdowns "don't allow us to easily convey information through changes in shape or color". Charts justify the panel.
- **Curve:** shadcn's examples use `natural`; D3 documents only monotone as oscillation-free; Plot defaults to linear.
- **Entrance time:** NN/g says 100–400 ms; Polaris loads in 500; Tremor bars take 800; HIG allows widget updates up to 2 s.
- **Minimum text:** HIG says 11 pt; Datawrapper says below 12 px is likely too small.
- **Sparklines and donuts:** Primer does not support new ones at GitHub; Apple, Tufte and Tremor do. Give every sparkline a text value and an accessible label.
- **Tinted fills:** Primer requires 3:1 or an outline; Datawrapper calls 3:1 "often overcompensating". The 14% row fills are safe only because the label and number carry the value.
- **Glass:** macOS 27 added a transparency slider after readability complaints ([MacRumors](https://www.macrumors.com/2026/06/10/how-liquid-glass-is-changing-in-ios-27/)). Keep content opaque.

#### Not verified
- WHOOP's page and the MacRumors forum returned 403; both are cited from search summaries only.
- Bjango publishes no text description of iStat 7's dropdown layout.
- The Weather bars explanation comes from Apple Community answers, not Apple documentation.
- Claude Code heatmap details come from a third-party post.
- I found no fetched source for Datadog, 1Password, Monarch, Rize/Timing, Screen Time, Gentler Streak's widgets, or Control Center module metrics.
- Beeswarm and small multiples have no dedicated source beyond Tufte.

---

# Part 3: the logo

### Result

Recommendation: **"Tally", a sheep** — a white sheep face with an amber ear tag on the brand-blue plate, and a small whole sheep in the menu bar. Six concepts are drawn, rendered and checked at true pixel sizes; nothing in the repo was touched.


### Part 1 — research (brief)

What the sources agree on:
- **One nameable thing.** Flarup: "focus on a single object, preferably a unique shape or element"; "Try removing details from your icon until the concept starts to deteriorate"; "Consider what everyone else is doing in your space and go in a different direction" (quotes as returned by the page fetch). [Smashing](https://www.smashingmagazine.com/2017/01/designing-better-app-icons/)
- **Apple's rules.** "Find a concept… express it in a simple, unique way with a minimal number of shapes"; base it on "filled, overlapping shapes"; avoid "extremely thin line weights and sharp corners"; leave highlights, shadows, bevels, blurs and glows to the system. For Icon Composer the layers are supplied square and unmasked. [HIG app icons](https://developer.apple.com/design/human-interface-guidelines/app-icons), [Icon Composer](https://developer.apple.com/icon-composer/)
- **Menu bar.** The working area is fixed at 22 pt; about 16 pt matches the weight of system items; template images are preferred; Apple uses about 35% opacity for disabled. [Bjango](https://bjango.com/articles/designingmenubarextras/)
- **Loved dev marks are characters or objects with a story.**
  - Ghostty: Hashimoto picked the name partly because it "has a good mascot"; the 1.0 icon is credited to Michael Flarup, with the ghost changed to look less like Pac-Man. [Terminal Trove](https://terminaltrove.com/blog/terminal-trove-talks-with-mitchell-hashimoto-ghostty/), [reflection](https://mitchellh.com/writing/ghostty-1-0-reflection)
  - Octocat: a stock drawing by Simon Oxley that the community remixed hundreds of times. [McEfee](https://cameronmcefee.com/work/the-octocat/), [Fast Company](https://fastcompany.com/1672164/meet-the-accidental-designer-of-the-github-and-twitter-logos)
  - Docker's whale: a 2013 contest pick, named "Moby Dock" by vote. [Network World](https://www.networkworld.com/article/2942838/docker-the-container-company-with-a-whale-of-a-logo-adopted-a-real-whale.html)
  - Transmit's truck: Iconfactory "modernized the beloved and familiar delivery truck" across versions instead of replacing it. [Iconfactory](https://design.iconfactory.com/?p=594)
  - Skiles: "Start with good base shapes… no amount of layer effects or fancy gradients can fix it." [Sketch](https://www.sketch.com/blog/meet-the-maker-matthew-skiles/)
- **Memory studies.**
  - Descriptive logos are easier to process and rated better. [Luffarelli et al., JMR 2019](https://westminsterresearch.westminster.ac.uk/item/qqv8q/let-the-logo-do-the-talking-the-influence-of-logo-descriptiveness-on-brand-equity)
  - People recall colour far better than shape and forget fine detail. [Creative Bloq on "Branded in Memory"](https://creativebloq.com/features/logos-drawn-from-memory-studies)
  - Simple logos are the most remembered. [Siegel+Gale via Fast Company](https://www.fastcompany.com/3051962/4-lessons-on-great-logo-design-from-siegelgale)
- **macOS 26/27.** Every icon sits in the squircle, so memorability has to come from the figure inside and from colour, not the outline. [Mantia](https://parakeet.co/blog/the-shape-of-apps/), [Nielsen](https://blog.jim-nielsen.com/2026/rotten-macos-icon-design/), [Tsai roundup](https://mjtsai.com/blog/2026/07/16/golden-gate-squircle-jail/)
- **Neighbours.** CodexBar's menu-bar icon is a two-bar usage meter ([docs](https://www.mintlify.com/steipete/codexbar/features/menu-bar)). Animals in the menu bar are an established, liked pattern ([RunCat](https://apps.apple.com/app/runcat/id1429033973)). One search found no sheep among AI coding or menu-bar tools.

Gaps: I found no first-person write-ups from Malin Sundberg, Rogue Amoeba, or on the Raycast, Arc, Zed and Linear marks. I could not see the real icons of coucou, Vibe Island, TokenMonitor, Conductor or Usage, so I used your descriptions. Several facts above come from search summaries rather than the primary page.

### Part 2 — concepts (16)

1. **Tally the sheep** (mascot): counting sheep is the oldest tally; agents are "electric sheep"; you sleep while it counts. Remembered as "the sheep app".
2. **The glance** (character without a body): two eyes looking up at the menu bar, like the 👀 "on it" reaction. Remembered because it looks back at you.
3. **Lighthouse**: watches over the fleet and its lamp is the status light. A familiar, friendly object.
4. **D + status ring** (letterform): one tally stroke plus a half ring makes a D, with the agent's light inside.
5. **Meerkat sentinel** (mascot): the one that stands watch and calls when something needs you.
6. **Dots to tick** (status made iconic): working dot, needs-you dot, done tick, forming one check mark.
7. **Hand tally counter**: literally a "tally device", with three status lights in its window.
8. **Periscope**: pops up to peek at your agents from anywhere.
9. **Tally light**: the broadcast "on air" lamp, the truest pun on the name; a dome beacon.
10. **Control tower / radar**: air-traffic control for agents with three blips. Too close to the rejected dot-and-triangle.
11. **Shepherd's crook** (abstract silhouette): one hook and a dot that doubles as a question mark for "needs you".
12. **Bead caterpillar**: abacus beads as a creature, one segment per agent, coloured by state.
13. **":D"**: the initial as a grinning emoticon with two status dots.
14. **Owl with status-ring eyes**: the night watch. Lovable but a cliché.
15. **Firefly**: its tail is the status light. "Bug" reads wrong for a coding tool, and Adobe Firefly exists.
16. **Name puns set aside**: tally-ho fox (too many fox logos), tallyman's banana (memorable but irrelevant).

### Part 3 — the six drawn, with frank critique

Numbers 7 and 8 were also drawn and dropped: the counter read as a bomb or robot, the periscope as a letter P.

**1. Tally the sheep**
- Five passes: regular scallops, then irregular wool and leaf ears, then the ear tag, drooped ears and a deeper plate, then oval eyes and the 63% grid.
- Good: reads as a sheep from 32 px up, stands out in a Dock of dark AI icons, and survives the dark and mono appearances.
- Weak: at 16 px the app icon is a white blob with a dark centre. Filled black, the face is just a scalloped blob; it relies on the dark face on white wool.
- Weak: every front-face mono glyph failed (flower, lion, helmet), so the tray uses the whole sheep in profile. Dock and tray are two poses of one character.
- Weak: it can look like a sleep app at first glance, and the ear tag is its only truly ownable detail. An illustrator's pass on the wool contour and a hand-hinted 16 px tray bitmap would still help.

**2. The glance**
- Good: the most legible of all at 16 px, and the pupils could carry state.
- Weak: generic (it is the 👀 emoji), no link to the name, and it can feel like surveillance.

**3. Lighthouse**
- Good: clear and friendly.
- Weak: a stock subject that says "guidance" more than "agents"; the tray glyph at 16 px is a tower with wings.

**4. D + status ring**
- Good: the most "serious" one, continuous with the current graphite and blue, crisp at 16 px.
- Weak: a monogram, forgettable in the same way as the tally marks; can read as "ID".

**5. Meerkat sentinel**
- Good: the best metaphor for the job, and recognisable at 64 px and up.
- Weak: looks like a children's-book drawing with too many tones; the tray glyph fails (keyhole or alien).

**6. Dots to tick**
- Good: tells the status story literally.
- Weak: it is a check mark, so it lands in to-do-app territory; three colours on white look Google-ish; no character.

The Dock rows on the sheets use crude stand-ins I drew for the neighbours (colour and overall form only), not their real artwork.

### Ranked top 3

1. **Tally the sheep.** The only one with a story that makes the name stick, and nothing else in the category is a sheep. "White sheep face" passes the three-word test, and a stranger would call it "the sheep app" tomorrow.
2. **The glance.** The boldest and best at small sizes, but anyone could ship it and it says nothing about "tally".
3. **Lighthouse.** Pleasant and clear, but generic.

### Recommendation: Tally the sheep

**Exact colours**
| Part | Colour |
|---|---|
| Plate gradient | `#4A7CD2` top to `#2C4F98` bottom (brand `#4072C5` falls about a quarter of the way down) |
| Wool, eyes | `#FFFFFF` |
| Face, ears | `#1D1D1F` |
| Ear tag | `#E9A531` |
| Dark appearance | plate `#2B2D33` to `#1C1C1E`, wool `#F2F3F5` |

The ear tag is a lighter tint of the brand amber; `#BE811B` itself turned brown against the wool at small sizes. The wool spans about 64% of the plate width.

**Menu bar, idle state**
- `final-tray.svg` is a template image: the whole sheep in profile, wool outlined with a 3/44 stroke, head and two legs solid. It fills about 20 × 15.5 pt of the 22 pt box.
- It reads as a sheep at 16, 18 and 22 px at 1x.
- Idle is 100% opacity; paused or signed out is 35%.
- The existing working / needs-you / done glyphs take over when agents are active; I did not redesign them.

**Small in-app logo**
- The same head without the plate, holding up at 16 px.

**Brand continuity.** The old tally "gate" can stay as a secondary motif — the fence the sheep jumps each time an agent finishes.

**Clashes**
- Ollama is the nearest: a white llama head, an AI dev tool that also sits in the menu bar. Ours is fluffy with a black face on blue, so it is distinct, but it is the same family of woolly animal.
- Shaun the Sheep: I kept the eyes pupil-less to stay away from that look.
- Serta's counting sheep, Databricks' "Dolly" model, and sleep apps in general also use sheep.
- Finder is also a blue face in the Dock.
- For the alternates: the eyes sit close to the 👀 emoji, GitHub Copilot's goggles and coucou's face; the lighthouse to Google Lighthouse.
- This was a web search, not a trademark search.
