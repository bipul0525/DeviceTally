# DeviceTally: Design direction

Owner's choices (2026-10-03), transcribed. Lines marked *(derived)* follow from those choices and can be changed.

## Identity

- **Mood:** polished product. Clean, with presence: clear hierarchy, one large focal number per screen, subtle transitions. Taste references: Vercel and Stripe dashboards (references for judging, not to imitate).
- **Dial: ENERGY 2 / RHYTHM 2 / MOTION 2**
- **Design Read:** a personal usage dashboard for one technical owner, in a polished-product style, dial ENERGY 2 / RHYTHM 2 / MOTION 2.

## Palette

One accent: **electric green**. It marks the single most important thing on a screen (the focal number's trend, "active now", the primary action). Nowhere else.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#FAFAF9` | `#0B0D0C` | page *(derived)* |
| `--surface` | `#FFFFFF` | `#141716` | panels *(derived)* |
| `--ink` | `#16181A` | `#ECEEEC` | text *(derived)* |
| `--muted` | `#5F6661` | `#9AA39D` | secondary text, axes *(derived)* |
| `--line` | `#E4E6E3` | `#262B28` | rules, borders *(derived)* |
| `--accent` | `#00A34A` | `#2BEA7A` | accent fills and marks |
| `--accent-ink` | `#00692F` | `#2BEA7A` | accent used as text (AA on its background) *(derived)* |

Status colors (errors, warnings) are not accents: `--danger` `#B42318` / `#FF7A6B`, `--warn` `#8A5A00` / `#F2C14E` *(derived)*.

Both themes ship and must work (R-34). Default follows the OS; a toggle overrides it.

## Typography

- **Text:** Inter (sans). **Numbers and code:** JetBrains Mono, always with tabular figures, so columns line up.
- Fonts are bundled with the app (no third-party font requests) *(derived from "no data leaves your Cloudflare account")*.
- Scale *(derived)*: 13 / 14 (body) / 16 / 20 / 28 / 44 (focal number only).

## Motif: device chips

Every device has one fixed chip: a small shape plus a color, used in every chart, table, filter and legend, so "Office PC" is recognisable at a glance everywhere.

- Shapes in order: circle, triangle, square, diamond, ring, bar *(derived)*. Shape carries identity on its own, so it works for color-blind users and in print.
- Colors *(derived)*, chosen to stay clear of the accent, all at least 3:1 against both themes: slate blue `#5B7BD5`, amber `#A3700F` (light) / `#D99A2B` (dark), rose `#D45D79`, teal `#2A9DA8`, violet `#8E6CD8`, sand `#A08A5F`.
- A device keeps its chip for life (assigned by order of enrollment).

## Motion (MOTION 2)

- Transitions between views and filter changes: 150 to 200 ms fades and number count-ups on the focal number.
- Charts animate in once, never loop.
- Everything respects `prefers-reduced-motion` (no motion at all).

## Layout (RHYTHM 2)

- Consistent grid with a few deliberate breaks: each page opens with one focal panel (the big number with its chart), then a uniform grid of breakdown panels.
- Left navigation on desktop, bottom bar on mobile. No horizontal page scroll; tables scroll inside their panel.

## Rules that matter most here

Real data only, no sample numbers (R-17, R-38). Designed empty, loading and error states (R-27). WCAG AA contrast (R-25). Full keyboard use with visible focus (R-32). 44 px tap targets on mobile (R-03). Every control does something real (R-26). No em dashes in UI copy (R-02).

## Tray / menu-bar app (Milestone 12)

Owner's choices (2026-10-03), transcribed. Lines marked *(derived)* follow from them.

- **Icon:** the app icon plus **today's tokens** (e.g. `1.7M`) in the macOS menu bar; on Windows and Linux the tray icon with today's tokens in its tooltip (those trays can't show text) *(derived)*.
- **Popover leads with today's total and the by-tool breakdown:** tabs Today / 7 days / 30 days; the focal number is tokens with the API-equivalent cost beside it; then one bar per tool (Claude Code, Codex, OpenCode, Kimi); then devices; then "Open dashboard" and settings.
- **Native look per OS**, not the dashboard's look:
  - System font (SF Pro on macOS, Segoe UI Variable on Windows, the desktop's font on Linux) *(derived)*; numbers still use tabular figures.
  - Native window material: macOS popover vibrancy, Windows 11 Mica (plain on Windows 10), plain on Linux *(derived)*.
  - The **system accent color** replaces electric green, and the window follows the OS light/dark setting *(derived)*.
  - Device chips keep their shapes (the motif) so a device is recognised the same way in the app and the dashboard *(derived)*.
- **Freshness:** every 30 s while the popover is open; the icon text every 5 minutes.
- **Dial: ENERGY 1 / RHYTHM 1 / MOTION 1** *(derived: a native utility should feel like part of the OS)*.

## Storage tab (1.10)

Owner's request (2026-12-11): "super simple to use", "more charts and infographics", then "complete everything planned". Lines marked *(derived)* follow from it.

- **Opens with one answer and one action** *(derived)*: a disk ring (free space in its centre) beside the focal number "X GB can be freed safely" and one primary button, **Free X GB**. The button shows the caches it will move (all ticked, each can be unticked) before moving anything to the Bin.
- **Charts, in this order** *(derived)*:
  1. Disk ring: AI tools, developer caches, everything else used, and free space as the empty track. Hover names a segment and its size in the ring's centre; a legend with sizes sits beside it.
  2. Free space over the last 30 days: one line with a soft area, the newest value labelled, a crosshair and tooltip on hover. The tracker notes free space once a day.
  3. Grew since about a week ago: horizontal bars, "+3.0 GB npm cache", from the tracker's scan history.
  4. Biggest places: the top 8 as horizontal bars on one scale. The full list, with Show in Finder and Move to Bin per item, sits below, folded.
- **Colour** *(derived, validated with the dataviz palette checks)*: AI tools blue `#2A78D6` / dark `#3987E5`, developer caches orange `#EB6834` / dark `#D95926` (colour-blind separation ΔE 24.7 light, 26.8 dark), everything else grey, free space the track colour. Colour always comes with a name or legend. The trend line is neutral ink, not a group colour. Safe / caution / risky keep their status dots.
- **Same data in the terminal**: `devicetally storage` draws the same bars and trend with block characters; both read the tracker's history.
- **Empty states**: before the first scan the ring shows used and free only, with "Scan this computer"; the trend says it starts today; "grew" says it needs a scan from a few days ago.

## DeviceTally 2.0 (approved 2026-12-11)

The owner reviewed the 2.0 plan (research and sources: `docs/dev/RESEARCH-2.0.md`) and approved it: "complete the whole thing", with these decisions:

- **Free, always.** No Apple Developer ID and no paid MDM kit. Real prevention uses what each system offers for free (root-owned managed settings, a system service); the rest is made visible and logged.
- **Approve from the phone: opt-in, off by default** (changes the "hooks never block" rule for that one hook only, see below).
- **Plan limits from Claude Code's official statusline data only.** No undocumented endpoints.
- **No notch view.** The menu bar stays the one place on the screen. (Changed 21 Dec 2026, owner: notifications and permission prompts can show as a glass capsule at the top centre, under the notch, by default; a small button on each notice (and Alerts) moves them to the top-right card or back. It lies over other apps, so it is always dark glass with light text, like the system's volume overlay. Hover on the notch to open it is planned, Mac only.) (Later the same day: on a Mac with a notch it is an island, not glass: a black shape drawn by the page in a fixed see-through window, closed = the notch's size, open = 460 wide and 60 taller, opening on a spring and closing without one, as boring.notch and DynamicNotchKit do. Glass can't join a black notch without a seam.)

### Six rules every screen follows

1. **Light first.** Budgets checked at every release: *agent alerts only* under 30 MB of app memory beside the web view and no redraw timers; everything on under 150 MB; under 1% CPU while an agent works.
2. **Numbers and shapes, not sentences.** At most one short line of text per screen; explanations live in `title` hover cards. A state is a shape and a colour (ring, dot, check), never only a word.
3. **One answer first.** Each screen opens with the one thing you came for, then the chart, then the detail, folded.
4. **Only what you turned on.** Five modules: Agents (always on), Usage, System, Storage, Devices. Off means not loaded: no timer, no sampling, no tab.
5. **Native on each system.** System font and accent; one data palette (below), checked for colour blindness.
6. **You shape every alert, and nothing changes silently.** Per project and per event, in the app. Pausing, removing or blocking tracking is requested, approved and written to a log that can't be rewritten.

### Data palette (validated with the dataviz checks)

Agents working `#2A78D6` / dark `#3987E5`; waiting for you `#EB6834` / dark `#D95926`; done `#1F9D55` / dark `#28A862` (status, always with a shape). Tools in fixed order: Claude Code blue, Codex orange, OpenCode violet `#8E6CD8`, Kimi teal `#2A9DA8`, other grey. Device chips keep their shapes from the dashboard section above. Plan-limit rings: one neutral ink ring, amber over 75%, red over 90%, always with the percentage in the centre.

### Screens

- **Menu bar:** the agent ring is static (no animation loop): a ring with a count while working, red `!` when an agent needs you, green check when done. Optional plan-limit ring (5-hour window) and today's tokens.
- **Popover:** what needs you first (project, tool, how long), then what's working (project, prompt, elapsed), then the plan-limit ring and today's total. No headings, no sentences.
- **Agents (main window, first tab):** four numbers (working, needs you, done today, you waited), then today as lanes, one per project: working, waiting for you, done. Below: finished tasks, folded.
- **Usage:** one big number for the range with the change, a daily chart by computer, a weekday × hour heatmap ("When you code"), models as a share bar, and the plan-limit forecast ("hits 100% at 16:20 at today's pace").
- **Your week:** agents' hours vs waiting for you per day, median reply time, agents in parallel, cost per finished task. Personal, never ranked.
- **Alerts:** a grid with one row per project (plus "Every other project") and one column per event (Done, Needs you, Long task, Limit 80%), each cell a set of channels (banner, sound, phone); repeat for "Needs you"; quiet hours; "only when I'm away"; channels (Telegram, ntfy, Slack, Discord, webhook) with a Test button each.
- **System, Storage:** as today (1.10), behind their module switches.
- **Devices:** one row per computer: chip, name, a 24-hour check-in strip, state (reporting, blocked, paused, silent), disk; pending requests with Approve / Deny; the audit log with its chain check.
- **About me:** what is recorded about this computer and its person: their own usage, settings and audit log.
- **Settings:** modules (with the light "Agent alerts only" preset), menu bar, connection, lock.

### Shared formats (tracker, app, server)

All files live in the tracker's state folder (`~/.devicetally`, `%LOCALAPPDATA%\devicetally` on Windows), written atomically.

- `limits.json` (written by `devicetally statusline`, the Claude Code statusline command, which also runs the person's own statusline command and prints its output): `{"at": ms, "five_hour": {"used": 62.5, "resets_at": ms}, "seven_day": {"used": 31, "resets_at": ms}}`. A window missing from Claude Code's data is left out. The app shows it and adds it to the device health it reports (`health.limits`), so the admin sees the latest per computer.
- `channels.json` (mode 0600, written by the app): `{"telegram": {"token": "", "chat": ""}, "ntfy": {"server": "https://ntfy.sh", "topic": "", "token": ""}, "slack": {"url": ""}, "discord": {"url": ""}, "webhook": {"url": "", "secret": ""}, "approve": false}`. Missing or empty entries are off.
- `devicetally alert send --event done|needs_you|long|limit|test --channels telegram,ntfy,... [--project P --tool T --prompt TEXT --waiting-s N --took-s N --computer NAME --text TEXT]`: sends one alert to the chosen channels, from the computer itself (no DeviceTally server). Webhook body: `{"event", "project", "tool", "computer", "prompt", "waiting_s", "took_s", "text", "at"}`, signed with `X-DeviceTally-Signature: sha256=<hex HMAC of the body>` when a secret is set. Exit code 1 with a plain error when a channel fails.
- `away` (an empty marker file the app keeps while the person is away: no input for 5 minutes or the screen locked). "Only when I'm away" and phone approvals use it.
- **Approve from the phone** (opt-in): `devicetally approve on|off` adds or removes one *blocking* `PermissionRequest` hook, `devicetally approve-hook`, separate from the async ones. It returns at once (Claude Code asks in the terminal as usual) unless `away` exists and a Telegram or ntfy channel is set; then it sends the request with Allow / Deny, waits up to 30 minutes (2.4: was 120 s; the hook's `timeout` in Claude's settings is 1810 s, refreshed by the daily upkeep, and an older 130 s one is kept to until then) for an answer from the configured chat (Telegram: only that chat ID; ntfy: a random 128-bit reply topic), prints the PermissionRequest decision, and on timeout prints nothing, so the terminal asks. Since 2.4 the request follows the person: the hook watches the `away` marker every 2 s; back at the computer the phone's wait ends (the message says so) and the card asks if "approve here" is on, else the terminal; from the card it moves to the phone when you leave and phone approvals are on. Telegram gives a bot's presses to one reader at a time, so the requests waiting on one computer share a folder (`~/.devicetally/ask/<bot>`): one reads for all under a lock and files each answer by its nonce; a recent press for a nonce nobody here waits for is left unread (another computer with the same bot), older than 45 min it is answered "This request is over".
- `audit.log` (JSON lines) and `audit.key` (Ed25519 seed, 0600): `devicetally audit add --actor user|admin|app|tracker --action WORD [--detail JSON]` appends `{"seq", "prev", "hash", "at", "computer", "user", "actor", "action", "detail", "sig"}` where `hash = sha256(prev + canonical JSON of the other fields)` and `sig` is the Ed25519 signature of `hash`. `devicetally audit [--json] [--verify]` lists and checks the chain. `sync` uploads entries the server doesn't have yet. The tracker writes entries for pause, resume, uninstall, update, lock and approval changes; the app for settings it changes (modules, alerts, channels, lock).
- **Approvals:** when the server's settings for a device have `require_approval: true`, `pause`, `uninstall` and disconnecting need an approval: `devicetally request pause|uninstall|disconnect [--minutes N] [--reason TEXT]` asks the server and waits; the action then runs with the server's signed token. Without a server (local mode) the person decides, and it's still logged.

### Server API added in 2.0 (Worker and self-hosted node, migration 0009)

- `POST /api/v1/audit` (device key): `{"pubkey": base64, "entries": [...]}` → `{"last_seq"}`. The first upload pins the public key. Entries are checked (sequence, previous hash, hash, signature); a gap or mismatch marks the device `audit_broken_at` and is kept as an alert.
- `GET /api/v1/audit` (device key): this computer's own entries, for About me. `GET /api/audit?device=ID` (owner): entries with `verified` and `broken_at`.
- `POST /api/v1/requests` (device key) `{"action", "minutes", "reason"}` → `{"id"}`; `GET /api/v1/requests/:id` → `{"status": "pending|approved|denied|expired", "token"}`. `GET /api/requests` and `POST /api/requests/:id {"approve": bool}` (owner). A token is `base64url(JSON {id, device, action, minutes, exp}) + "." + base64url(Ed25519 signature)`, made with the server's key; `GET /api/v1/config` returns `server_pubkey`, pinned by the tracker at first sight.
- **Silence is an alert:** a 15-minute cron marks a device *silent* when neither the tracker nor the app checked in for `checkin_alert_minutes` (global setting, default 60), with the reason when known (`server_blocked`, `paused`, hooks removed), and sends one admin alert per episode to the admin channels in the global settings (`admin_channels`: the same shapes as `channels.json`: Telegram, ntfy, Slack, Discord, webhook). `GET /api/devices` adds `silent_since` and `checkins` (24 hourly booleans for the strip).

## DeviceTally 2.1 (11 Dec 2026)

The owner reviewed 2.0: "the UI is not up to the mark"; open as a full page in its own desktop space; infographics everywhere, not only Storage; muted, tinted colours "more macOS like" instead of saturated ones; a new logo; done and idle in the menu bar "are not correctly representing" (the working animations are good); the Alerts screen looked broken; show what agents are doing and loading (MD files, skills). The owner asked for research first and then the whole thing built and published without further approval. Research and sources: `docs/dev/RESEARCH-2.1.md`. This section replaces the 2.0 palette and the screens list where they differ.

### Look

- **Surfaces:** window `#F5F5F7` / dark `#1C1C1E`; cards `#FFFFFF` / `#2C2C2E` with a 1 px hairline (`rgb(0 0 0 / .09)`, dark `rgb(255 255 255 / .10)`), no shadow, never nested; radius 12 for cards, 7 for controls, 3 for bar ends. Page padding 24, card padding 16, gaps 12 to 16.
- **Sidebar:** the system's own material on macOS (the window is transparent there), Mica on Windows, a solid tint on Linux; window buttons over it; one icon column in one colour; dimmer than the content.
- **Type:** system font, 13 px base; 26 for the one focal number of a screen, 20 for card numbers, 11 for labels; weights 400, 500, 600; tabular numerals. No all-caps, no emoji, no gradients in the content.
- **Colour:** neutrals plus the system accent for the one primary action. Data colours are muted and each means one thing everywhere: working / primary series blue `#4072C5` (dark `#4F8BD6`), waiting for you amber `#BE811B` (`#B98618`), done green `#29A077` (`#3AAC83`), a second series violet `#683987` (`#9A7FD1`), problems red `#A03F40` (`#C34F51`), everything else grey. Text is always ink; a dot or shape beside it carries the colour. Status chips: the role colour at 12% (dark 18%) with ink text.
- **Charts:** every card opens with its takeaway as a short headline (a number and a few words), then the chart. Small charts bare; large ones at most four hairline gridlines. One colour per chart unless the series are the point; 2 px gaps between stacked segments; hover gives exact values.

### Window

Opens as a normal window on macOS, like other Mac apps (owner, 21 Dec 2026; it opened full screen in its own Space in 2.1 and 2.2.0), and maximized on Windows and Linux, where leaving it is remembered. While it is open DeviceTally has a Dock icon. The menu-bar panels stay as they were: they open over full-screen apps without activating DeviceTally (owner, 21 Dec 2026, after trying plain windows, which cannot).

Sidebar: Agents, Your week, Usage, Sessions, Context, Alerts, System, Storage, Devices (admin); at the foot Menu bar, About me, Settings. Every screen leads with an infographic:

- **Agents:** four numbers; a card per running agent with what it is doing now (the tool and its target), tool mix as one segmented bar, files changed, context use as a meter, subagents, skills used; today's lanes; finished tasks folded.
- **Your week, Usage, Storage:** as in 2.0 and 1.10, in the new look; Usage's daily chart uses one muted colour per computer.
- **Sessions:** sessions per day as bars above the list; each row has a bar for its share of tokens.
- **Context** (new): "Before you type, about N tokens": one stacked bar by kind (memory files, rules, skill and subagent listings), then per scope (You, each recent project) the memory files as bars by size, skills, subagents, commands, MCP servers and hooks. Shown on this computer only.
- **Alerts:** a 24-hour bar with quiet hours shaded and this week's alerts by kind; the project grid as one row of toggles per event, opened per project; channels as rows with a state dot and Test.
- **System** (new in the window): CPU, memory, disk and battery as rings, network as a mirrored area chart, the last minutes as sparklines, top processes as bars.
- **Devices:** a card per computer: check-in strip, disk ring, 30-day share bar, state chip.
- **About me, Settings:** what is recorded as a two-column picture (recorded / never); modules with DeviceTally's own live memory and CPU.

### Menu bar agent status

- **Idle:** the DeviceTally mark, template-tinted (the sheep since 2.2). The hollow ring is gone: it read as "loading" or "empty".
- **Working:** the animations stay (ring, pulse, dots) and are on by default again. They are played by Core Animation in the system's render server (a layer over the item with the frames as a discrete keyframe animation), so they cost no CPU in DeviceTally and no redraw timers; Reduce Motion gives a still frame.
- **Needs you:** a filled disc with a knocked-out `!`, with the count beside it when more than one.
- **Done, not yet looked at:** a bold check mark (default), or a check in a filled disc, or a check in a ring. Burst, dot and spark are removed (the sparkle family is Claude's own *working* glyph) and become the check. Once the popover is opened, done goes back to idle.
- A turn that ends while background subagents still run stays "working".

### Logo

A tally gate: four upright pills and one slash, the slash in the accent blue, with a small gap where the slash crosses the bars. Light plate (`#FBFBFC` to `#E9EAEE`), graphite bars `#26282D`, slash `#4072C5`; 1024 canvas, 824 body, radius 185. The same gate, black and clear, is the menu-bar mark and the idle state. No word "Tally" set alone beside it.

## DeviceTally 2.2 (12 Dec 2026)

Research: `docs/dev/RESEARCH-2.2.md`. Builds on 2.1 (palette, tokens, window); changes below.

### No bar charts
Column charts with axes and gridlines are gone everywhere. In their place (`app/src/charts.tsx`): a smooth monotone trend over a flat light fill, with a scrub read-out (`Trend`), a day strip or calendar grid for days (`DayStrip`, `DayGrid`), week ribbons for when agents worked (`WeekRibbons`), ranked rows with a thin bar under each (`RankRows`), a limit bar with an even-pace tick (`PaceBar`), dot grids for parts of a whole (`Waffle`), and a ring only for a single share. No gridlines in panels; numeric inline styles get `px` via `app/src/px.ts` (Preact 11 dropped it).

### Menu-bar panels
One kit for every panel, 340 px wide: a 44 px header (glyph, title, live value), one hero number with its takeaway, one bare chart, at most five rows, a 36 px footer (Open DeviceTally, settings). One ring per panel at most. Entrance under 400 ms; Reduce Motion shows the final state.

### Agents
- **While you were away:** one card on return with every agent that finished or needs you, what it changed, tests, and its last sentence.
- **Proof of done:** tests passed, ran before later edits, or failed; files not committed. On the card, the alert and the recap.
- **Stuck and same-file signs** on the card, sent as "needs you".
- **Jump** brings the session's terminal or editor to the front.

### New screens and cards
- **Quality:** six per-day signals from local transcripts as small trends, with version-change marks. Labelled "signals, not proof"; computed and shown on this computer only.
- **Plan limits:** 5-hour and weekly as pace bars with "at this pace it runs out …".
- **Interruptions** (Your week): permission prompts by rule; safe ones can be allowed in one click, risky ones are marked and never offered.

### Logo
**Tally the sheep:** a white sheep face (dark face, amber ear tag `#E9A531`) on a blue plate (`#4A7CD2` to `#2C4F98`), 1024 canvas, 824 body, radius 185. The menu-bar idle mark is the whole sheep in profile, template-tinted. The tally gate is retired.

## Permissions (2.4.1)

- One list of everything the app uses that the system guards, each row with its name, why in plain words, and its state or one button: `app/src/access.tsx` (`AccessStep`, the last step of first run; `AccessGroup`, Settings → Permissions). Rows: Claude Code hooks (state only), each guarded folder that holds a project (Desktop, Documents, Downloads: Allow / macOS is asking / Allowed / Not allowed + Open Privacy settings), Mission Control's "switch to a Space with open windows" (On, or Turn on + Open the setting), Open at login (a switch), Full Disk Access (optional, a button). Windows and Linux show the hooks and login rows only.
- Nothing is asked of macOS without a press. macOS can't be asked for the answer without showing its question, so a folder is looked into on its own thread only after Allow was pressed in this build (`app-access.json`: the build and the folders asked), and "asking" is that thread still waiting (`app/src-tauri/src/access.rs`).
- Unsigned builds are a new app to macOS at every version, so folder answers are forgotten on update. Go never waits for that question (the app comes forward, a card says macOS is asking).

## DeviceTally 2.5 (24 Dec 2026)

Decided under the owner's standing instruction of 24 Dec 2026 ("decide, finish and release; report afterwards"). Research: `my-research/devicetally-narrative/reports/DeviceTally notch for Mac adoption.md` (N1 to N10).

### Usage: answers before charts
The screen opened on a token total and a chart of it; the owner did not find it useful. It now follows rule 3 ("one answer first") in this order (`OverviewTab` in `app/src/window.tsx`):
1. **Today** (always, whatever period is chosen): today's tokens as the focal number, a `PaceBar` filled to today with its tick at **a usual day**, and one line ("2.2× a usual day", "About a usual day", "35% of a usual day so far"). Beside it **Plan limits**: one line that says which window stops you first and when ("5-hour limit runs out about 17:40", "Both on pace to last"), amber or red with a dot, then the two pace bars. A window's own sentence is shown only when the headline did not already say it.
2. **The chosen period** (hidden for Today): total and change, the trend with the usual day drawn across as a dashed line, then facts (API-priced cost, sessions, active time, busiest day, days used). 12 months is drawn by week, with every day as a calendar (`DayGrid`) in a card below. Beside it **When you code**: the hour grid and what it adds up to (at weekends, before 09:00, after 21:00).
3. **Where it went:** projects as ranked rows with their share, and for Today and 7 days what the agents finished there on this computer ("5 tasks done · 3 with tests passed", from the finished-task history, which is kept about a week); models, tools and computers as one share bar each (tools and computers only when there are several).
4. The admin's table of computers, last.

- **A usual day** is one number everywhere: the middle one (median) of the days with any usage in the last 30, today left out because it is not over. Not said on fewer than three such days.
- Counts are shortened to three digits that matter (523M, 36.3M, 1.28B) everywhere in the window. A share that rounds to nothing reads "<1%"; the change against the period before is only shown when that period had at least a tenth as much (2.5.1).
- Facts under a graphic wrap and carry no dividers. No new chart kinds: `Trend` gained a level line, `PaceBar` a nameable tick, `RankRows` a note beside the name.
- Removed: the day strip under the trend (the same days twice), the "Replies" card, the three small "By …" cards.

### The island
- **What a notice is about** is said by the app, not read from its title (`Extra.what`): the label beside the notch and the badge follow it (Done, Needs you, Long task, Plan limit, Stuck, Same file, Today, While away, Disk, Computer, Finished, Failed, Note). A red ✕ badge for "Failed" is the only new shape.
- **A permission prompt** shows its whole command: beside the buttons while it is 30 characters or fewer, else below them in the code font on up to four lines. The app counts the lines as the page wraps them (`ask_lines`: at spaces, 58 cells a line) and sizes the island for them; the page cuts the command with "…" at exactly that many, so nothing is cut without a sign. Its **Go** answers "in the terminal" and brings that agent's window forward.
- **Nothing is dropped behind a prompt:** notices that come while it waits are held (the newest per agent, eight at most); the prompt shows "+N" beside the notch's right edge and bumps; when it is answered the newest shows, with "+N" for the rest. The rest are in the hover list and in the window.
- **The hover list** shows four agents; with more, a last row says how many and has **Open** (the Agents screen). The list's label is "Agents".
- **The rest before it opens** is a choice in Alerts: a short rest (150 ms), a rest (300 ms, the default; was 180), a long rest (600 ms), off. It is counted from the pointer's latest arrival on the notch.
- **Displays:** the strip over the notch is placed again when the displays change, and removed while the screen with the menu bar has no notch. On the MacBook Pro with a hardware Dynamic Island (a gap of 2 to 8% of the screen's width in the menu bar, where a notch takes 11 to 13%) DeviceTally draws nothing there: notices show at the top right. Not checked on that Mac.
- **Quiet hours** hold every notice: also disk, a computer's tracking, a new version (they come when quiet hours end). The daily summary still comes at its own time.

### Notices for more than agents
- `devicetally notify <text> [--title T] [--status N] [--took S]` hands a title and a line to the app on this computer through the door the permission hook uses (`app.json`: a port on 127.0.0.1 and a token for this run). `--status 0` reads "<command> finished" (green check), any other "failed" (red ✕) with the exit code. Nothing is uploaded and nothing goes to the phone.
- **Long commands** (Alerts): one marked line in `~/.zshrc` (`devicetally shell-hook on|off|status`) makes zsh report every command that ran 30 s or more (10 s, 1 min and 5 min are the other choices). Not shown while the terminal's app is in front, for a command stopped with Ctrl-C, or for editors, pagers, shells and agents. zsh only.

### Signing (macOS)
Release builds are signed with a self-made certificate ("DeviceTally Self-Signed"; `scripts/mac-cert.sh`), so macOS identifies the app by `identifier "dev.devicetally.app" and certificate root = H"…"` instead of by each build's hash and keeps its permission answers across updates. It is not an Apple Developer ID: Gatekeeper and the "not notarized" notes are unchanged. Local builds (`./try`) stay ad-hoc. The Permissions list keeps "asked" across builds only from a signed build to a signed build (`app-access.json` now says whether it was written by one).

## DeviceTally 2.6 (24 Dec 2026)

The owner, the day 2.5.1 went out: only their own Mac was on it ("I need every version to be the same, mine and the other devices"), and every screen should get what Usage got in 2.5. Decided under the same standing instruction. Each screen was rendered with the owner's real numbers (five computers, 130 finished tasks, a disk at 99%) through `app/scripts/shots.mjs` with a stand-in that reads the real data, and judged by one question: does it say what the figure means, before it draws it?

### One version on every computer
- The cause was not a bug in one place: each computer looks at GitHub at most every 3 hours on its own clock, and one that is off cannot look. So after a release the computers differ for hours, or until they are switched on.
- The admin's app keeps its server's computers level (`level_versions` in `app/src-tauri/src/lib.rs`, on the 5-minute round that already reads the device list): a computer reporting an older app than this one gets `update_now` in its settings row (what "Update now" in Devices writes), with `update_for: "<version>"` so it is asked once per version. A computer set to "ask the user" is left alone. A computer on a newer version than the admin's means a release the admin's app has not looked for: `update::look_soon` makes it look at its next round. A local build takes no part.
- No server change: older apps already act on `update_now`, so 1.5.0 to 2.5.1 follow as soon as they are on.
- **Devices** answers first (`VersionsCard`): "2 of 5 computers are on 2.6.0", one cell per computer (on it, updating soon, off), and one line per computer that is behind: its version, on now or off since when, and what happens next. The head counts computers reporting, not computers that exist. Computers not seen for 30 days are folded under one line, on Devices and in Usage's table, so neither is mostly rows of zeros.

### What got done, with its proof
The product's claim is proof of done, and the list of finished tasks was folded away under the timeline. It is open now (`DoneList` in `app/src/agents.tsx`), on Agents for today and on Your week for seven days:
- A finished "task" that edited no file is an answer, not work: 105 of the owner's 129 in a week. The headline counts the ones that changed files ("24 tasks changed files · 5 to check"), and the rest are folded under "No files changed".
- Each row: the tests' word as a badge (passed green, failed red, "ran before 86 more edits" amber, "no tests run" plain), files, lines, what is not committed, how long, when. To check (failed, or ran before later edits) comes first, with the amber mark instead of the green check; the Agents panel uses the same mark.
- "A usual task" on Your week is taken from the tasks that changed files when there are any (8 min, not the 2 min that answers pull it down to).

### The other screens
- **Usage, the cost:** a cost that leaves out a model is worse than none ("$1.48" for 460M tokens). The server prices a model newer than its list as the nearest known version of the same model, and where it still has no price the app writes "≥" and names the model in the tooltip. The panel reads like the window: three digits that matter, today against a usual day (30 days are loaded for that whatever the range; the chart shows the range's days), only the computers that used anything.
- **Usage, plan limits:** when Claude Code's status line is not being read the place of the Plan limits card is not left empty: "Will your plan limit last?" with the switch.
- **Sessions:** the card had a small calendar and nothing else. It gains active time by project as one share bar (hours, not percent), and four facts: a usual session, the longest, the most tokens, the fullest day. The list has an order: newest, longest, most tokens.
- **Storage:** nothing to press first. It scans on opening when there is no scan or the last is a day old, and keeps the result (`localStorage`, a few kilobytes), so the screen opens on "5.3 GB can be freed safely" and the Disk panel says the same.
- **System:** a "Right now" line over the rings: what is straining the computer (disk almost full, memory nearly full, hot, CPU busy, battery low), or that nothing is. A ring at 90% is red.
- **Quality:** each signal that has a worse direction (tool errors, interrupts and compactions up; reads per edit down) says "better" or "worse" beside a change of a fifth or more, green or amber. The headline counts them and gives the worst in numbers.
- **About me:** the same log entry several times running is one row with a count.
- Left as they are: Context, Alerts, Menu bar, Settings (settings screens; Alerts was rebuilt in 2.5).

### The day timeline (written for 2.6.1, released in 2.7)
The owner on the Agents "Today" lanes: "not to the point, I don't know what this is representing". With real data every row was a run of slivers (each tool-call pause split a stretch) under a pile of overlapping checks, and nothing on a row said what it added up to. Now (`Lanes` in `app/src/ui.tsx`): rows busiest first; working stretches with pauses under `PAUSE` (10 min) joined into one bar whose tooltip gives its span, the work in it and the tasks done in it; waits for you of a minute or more drawn over it in amber; at the row's end its working time and a check with how many finished; hour labels in the clock's own short form ("1 PM") and "now" at the right. The same joining (`merge`) is used by Your week's day rows and the Agents panel (2 minutes for its last-hour strips).

## DeviceTally 2.7 (25 Dec 2026)

The owner: "people should be able to instruct the AI what to do next to the agent from that group only", the notch's list "piled up" with no way to take anything off it, look at the sidebar and the menu bar too, and think of what else can go wrong without being told. Not to be released before every screen had been gone over again.

### Telling an agent what to do next
- **The mechanism is two Stop hooks.** `reply-give` runs as a turn ends: with something in the session's inbox it answers `decision: block` with the task, and Claude Code goes on with it; with nothing there it is done in milliseconds. `reply-hook` (`async`, `asyncRewake`) waits beside a session that has stopped and only wakes it; the first hook gives the task at the end of that short turn. Checked with real sessions: 3 to 7 s from the reply to the work, nine in a row; `/exit` in a terminal is not delayed.
- **Why not one.** Claude Code tells the agent that what an async hook says is not from its user and no approval. That is right, and an agent that heeds it refuses the task (seen in the first full test). So the waking notice carries no task. The Stop hook's reason is the documented place for "go on, with this", and Claude Code presents it as a standing instruction of a hook the user set up. The words stay honest: what DeviceTally asks, who wrote it and where; never that the user approved something. A blocking Stop hook that waits for the reply, the very first design, would have held back background tasks, kept the person waiting at the terminal and missed an agent that stops just before you leave.
- **The parts.** `devicetally listen`, a child of the app while the switch is on, is the only reader of the chat (Telegram gives a bot's updates to one reader). It puts a reply in the session's inbox, a file. No network on the hook path. `devicetally tell` and the Agents screen write to the same inbox.
- **What the person sees.** 👀 as it is read, 👍 only once the agent has really taken it (the inbox file is gone). Still working: "It gets this when it stops". Asking something, closed, or not listening: why, and nothing is kept, so an old instruction never surprises anyone days later.
- **Who.** The configured chat only. Everyone in it can instruct, which is what was asked for; the switch and the README say so. Claude Code's own permissions still apply. Each instruction from the chat is in the audit log.
- **The message** has what is needed to decide: what it was asked, the tests' word, what it said (1,500 characters, Markdown as plain text). Redacted whole before it is cut: half a key is not recognised as one.
- **Questions and permissions** wait on the phone for half a day, since the window asks at the same time (checked: its dialog shows at once and ends the hook when answered). A typed reply denies a permission and says what to do instead; only a plain yes allows.
- Not done: answering from Slack, Discord or ntfy (no replies a program can read without a server of ours); Codex (no hook that can wake it).

### Who decides about an update
- Updates have installed by themselves on every computer since 1.6.3 (`policy_of` defaults to "auto"), but the switch **Update automatically** in Settings stayed, off by default, and only counted where the admin had chosen "ask the user". It read as if updates were off, and turning it on or off changed nothing for most people.
- The switch now shows what happens (`update::installs_itself`, `get_auto_update`):
  - on a computer without a server it decides (mode "own"): on until somebody turns it off (`ask` in `updates.json`);
  - where the admin chose "ask the user" it decides too: off until somebody turns it on (`auto`, as before);
  - otherwise the admin keeps the computer up to date: shown on, disabled, "set by the admin".
- While the server can't be reached the app goes by what it said last (`mode` in `updates.json`, `update::policy`), not by "automatic": a computer set to "ask the user" was updated without asking during an outage. An error answer (the database's daily limit, a sign-in that ended) and an answer without a settings list count as not reached, whatever JSON they carry (`policy_of` gives nothing for them).
- An update that installs by itself waits until DeviceTally isn't in use, which can be hours. After a wait the switch is read again, and the update is dropped if it was turned off meanwhile.
- An install that succeeded leaves `updating` set: the app is on its way out, and a second "Update now" that was waiting must not install into the restart.
- First run: on a computer set up as "Just this computer" only the app's very first start opens the window. It had opened at every login there (no server and no device key looked like a first run every time), and would have come up after every update now that updates bring the app back.

### An update must not close the app (macOS)
- The cause: opened at login, the app is a launchd job (`~/Library/LaunchAgents/DeviceTally.plist`). When a job's process exits, launchd sends SIGTERM to whatever is left in its process group, about 5 ms later (measured). Tauri's `restart` starts the new version as a plain child and exits, so the new version was ended before it reached `main`. Started by hand (`open`, Finder) the app is not such a job and came back, which is why it went unseen. The released 2.4.1, run as a login job and asked to update, ends with 2.6.0 on disk and no app, every time.
- The app's own restart (`update::restart`, both the automatic update and Settings → App): exit through the normal path, and as the last act of `RunEvent::Exit` start the new version in a process group of its own (`start_apart`). By then the one-app-at-a-time socket is gone (the plug-in removes it before the app's own exit step) and the approval listener's file is forgotten, so the new version is not taken for a second one. On Windows and Linux it asks Tauri for the restart (`request_restart`) instead of doing it on the spot: from the window's own thread that skipped the exit steps, and a new version could find the old one's name still taken. Nothing in the new version can save itself when an old version restarts it: 5 ms is over before a program has loaded.
- So the tracker looks after it too (`agent/cmd/devicetally/reopen.go`, first thing in every sync): the app is opened in the background when it is not running and either `updated_to` in the app's `updates.json` names the version on disk, or there is no such file and the app is 2.0 or newer (updated from 1.x), or the admin asked for a newer version than the one on disk (`update_for`; the tracker asks the server for this itself, and only when nothing on the computer says to open the app, or that had its tries).
  - `updated_to` is written when an update is installed (before it in the automatic path, right after it in the window's) and cleared once the new version has been up for 20 seconds, so that one ended while it starts leaves it in place. The app now writes the file at every start.
  - Only an app that is there and opens at login, and three times at most for each version it is opened for: its own, when an update closed it, and any newer one the admin asks for later, which still gets its three after the app's own are spent. The count is for the version on disk (`{disk, for}` in `~/.devicetally/reopen.json`): another version there starts it anew, so tries made to get an app updated don't count against the update that then closes it. A file of its own, because a tracker older than 2.7 that shares `state.json`, as on a locked computer, saves that without fields it doesn't know. A try that can't be counted is not made.
  - Opened with `/usr/bin/open -g` and a plain environment (`plainEnv`: HOME, the user's names and shell, the temporary folder, the ssh agent's socket, the text encoding, `DEVICETALLY_HOME`, and a fixed PATH). `open` hands its caller's environment to the app, and a sync that a Claude Code hook started has that terminal's: its `CLAUDE_CONFIG_DIR`, proxy settings and keys, which the app and everything it starts would then run with until the next login. (Seen on 25 Dec 2026: an app opened from a session's shell carried that session's variables. `./try` and `./try back` open the app with the same kind of environment for that reason; `./try` adds the shell's `DEVICETALLY_*` switches for the build it opens.) An app opened this way by a background job outlives the job: it is launchd's child in a group of its own (measured with a stand-in app and a job that exits at once).
  - An app that came back, stayed for those 20 seconds and was then quit stays closed until the admin's app asks that computer for a newer version, which it does by itself at every release (`level_versions`).
  - Not reached: a computer set up as "Just this computer" (no sync runs there: no 5-minute job, and the hook starts none), and an update from 2.6 or older started in the window (those versions wrote no `updated_to` there). Both come back at the next login or when opened. A 1.5 tracker has the 5-minute job only where other AI tools were tracked; elsewhere it syncs when Claude Code is used.
  - Trackers update themselves once a day, so the computers 2.6 and older left closed get a tracker that opens them within a day.
  - Devices words its line for a closed app by what the tracker says in its health report: `app_on_disk` (the version of the app that opens at login, empty for none; the app's own report says the version that last ran) and `reopens` (whether the tracker opens the app within its next run: `reopenFor`, the very rule the opening goes by, with the admin's request taken from that sync's settings). It promises an opening only for `reopens`. With the asked version already on disk it says that it is installed and starts at the next login. For a tracker from before 2.7 it says that the tracker updates itself within a day and can then open it, unless "Automatic tracker updates" is off for that computer: an old tracker cannot say whether the new one will (it does not after an update started in the window on 2.6 or older, and not without a login item). Otherwise that it updates once it is opened, or, on a computer set to "ask the user", that its user is asked once it is opened. A closed app comes before "its user is asked to update": nobody is asked while no DeviceTally runs there.
  - Whether the app runs: `/usr/bin/pgrep -a -U <uid> -x devicetally-app` on a Mac. `-a` because macOS's pgrep leaves out its own ancestors, and the app starts a sync itself after Lock and Unlock: without it that sync took the app for closed (and would now have opened it, window and all). A pgrep that refuses the option (exit 2 or more) is asked again without it.
- The look comes first in a sync, before anything that can wait on the system. A tracker that one of 2.6 or before has just updated is the release's unsigned build: macOS takes it for a new program, asks again about the folders the projects are in (Desktop, Documents) and holds the read, and with it the sync, until somebody answers; launchd also ends the first background run after the file was swapped (`OS_REASON_CODESIGNING`), so the app comes back one run later.
- The tracker stays the signed program. macOS knows a tracker signed with DeviceTally's certificate by `identifier devicetally and certificate root = …` whatever its version, and keeps its permission answers for it. Two ways it gets there:
  - The app brings it: `update_tracker` at start replaces an older tracker, and on a Mac also the same version in other bytes (`tracker_goes_in`), with its own copy.
  - A tracker that updates itself on a Mac takes the same program (`update.Install`): it downloads the release's app update file (`DeviceTally_<aarch64|x64>.app.tar.gz`, from GitHub or the server's `/dl/`), takes `Contents/MacOS/devicetally` out of it, and accepts it only when `codesign` finds DeviceTally's certificate on it (`update.SignedBy`; nothing of the file runs before that) and it says the release's version. Tried against 2.6.0: the result is byte for byte the app's own copy; a copy with one byte changed is refused. When the release has no such file (an answer below 500, such as 404), the file holds no tracker, or the tracker fails the check, the plain download with its checksum is used, as before and as on Windows and Linux. A tracker that says a newer version than the release's passes too: the server's newest release can change between its two answers. On a Mac the audit log's `update` entry says which went in (`build`: signed or plain), and the app's log rows show it ("update to 2.7.1 · plain build"); other systems have the one build, and their entries no such field.
  - What could not be had just now leaves the tracker as it is (`update.ErrLater`): no answer in two minutes, a dropped line, a file that ends before its end or holds nothing (an answer without a stated length looks whole to HTTP), a 5xx or "too many requests" (a DeviceTally server answers 502 when its own fetch from GitHub failed, and an official release always has both app files). The plain build in its place would end what macOS remembers of this tracker for one bad moment. The tracker looks again in an hour, not a day (the server keeps a file for a day, so a day later it would be a slow first fetch again), then after 2, 4, 8, 16 and 24 hours: a file that never comes is not fetched all day over a slow line. After seven such looks in a row (`laterTries`; counted in `update_later` in `state.json`), three days at the least, the eighth takes the plain build when the signed one fails once more, as before 2.7: no tracker may be left behind for good, for example behind a server that follows a repository whose releases have no Mac app and answers 502 for the missing file. Looks are counted and not days: a Mac that slept through a weekend after one broken download has tried once. A plain build that fails at that point keeps the count. The count is put into what `state.json` holds at that moment and not saved over it from the sync's copy, which is from before the download: a pause that was saved in those minutes stays, and nothing is written back after an uninstall. `devicetally update` in a terminal counts nothing: it says to run it again in a few minutes and names `devicetally update --plain`, which takes the plain build at once. That is the way out behind a server that never has the file, where automatic tracker updates are off or nobody wants to wait three days.
  - Two minutes for the file, in one attempt: a server's first fetch of a new release's file is slow (measured through the owner's server on 25 Dec 2026: 35 seconds for 7 MB, once over a minute; 3 seconds from its cache afterwards). The update step has four minutes of its own (the sync's limit is set anew before it), because the check takes its time in the background job on a loaded Mac: measured at a load of 200, 14 seconds to write the 7 MB, 33 for `codesign` and 13 for the file's first run, against under half a second each in the foreground. The same run showed that the background job may run the freshly written signed tracker, and that an ad-hoc signed copy is refused there too.
  - The tracker's download is `devicetally.update`, the app's own copy on its way in `devicetally.new`. With one name the app could take the file away under the tracker's check (a sync that opens the app and then updates itself does both within seconds), and the plain build would follow. Each try starts from a new file: macOS remembers the signature of a file that has run, and a download left by a try that was ended in the middle of its check, written over in place, would fail the check of the next.
  - A new certificate cannot go out without the tracker knowing it: `scripts/mac-signed.mjs`, run by the release's last job (`updater-json.mjs`) before anything is renamed or the update file is written, stops a release whose app is not signed with the certificate, or whose seal does not hold `SignedBy` as the requirement of the tracker inside (the app's `CodeResources` has the requirement of each program in it, in words; looked for with its `<string>`, because a tracker carries the bare words itself). The release then stays a pre-release with its files under their upload names, so a rebuilt Mac app replaces them and the last job can be run again. In DeviceTally's own repository the check is always on (`MAC_SIGNED` in `app.yml`), so a certificate secret gone missing stops the release instead of letting an ad-hoc signed app out; a fork without a certificate skips it and says so in the log. The same job stops a release that lacks one of the tracker's own files (`checksums.txt` and the six `devicetally_<os>_<cpu>`): they come from the other workflow (`release.yml`), which the app's workflow does not wait for, and a release published without them would be "latest" for every server while trackers that update themselves and the `/i/<code>` installers ask for those files by name. Only finished uploads count: one that broke off stays listed under its name. Tried on the real 2.6.0 files (pass) and on copies with another hash, another certificate name and an ad-hoc tracker (stopped), and the whole script in a dry run with stand-ins for GitHub: a good release, a wrongly signed one (stopped, nothing renamed), the same after a rebuild, a fork, and a release without the tracker's files or with some of them (stopped, nothing renamed, the missing ones named; passes once they are there). `scripts/mac-cert.sh check` says the same on the build's own run, but after its upload, so it only reports.
- Tried and taken out: hurrying the tracker's own update when the admin asks (the app, opened by the rule above, updates and brings the tracker), and letting the tracker wait a day for a running app (people who update the app by hand got the folder question twice per release).
- Only the installed tracker updates itself (`installedRuns`). On a locked computer the hooks run a copy made at lock time, which keeps its version; its daily look found every release newer than itself and put a download over the current tracker, day after day. A copy locked before 2.7 still does that, with the plain download: locking the computer again from 2.7 ends it.
- Still open:
  - The first tracker the shell installer puts on a Mac (`/i/<code>`) is the plain download; it becomes the signed one at its first update, or when the app starts.
  - A tracker from before 2.7 looks once a day and the server keeps a release's files for a day, so a look that failed on the server's slow first fetch can meet one again the next day. After a release, fetch its files once through the server (when `/dl/` answers with the new `x-devicetally-release`): the plain trackers and `checksums.txt` for what trackers before 2.7 take, the two app files for the ones from 2.7 on.
  - On Windows and Linux "the app runs" counts any user's DeviceTally on that computer.
  - The count of failed looks is in `state.json`, which a copy from before 2.7 (a computer locked back then) saves without it: there the count starts over at each of that copy's syncs and a signed tracker that never comes is asked for about every hour, until that copy's own look comes first and puts the plain download in (above). Locking the computer again from 2.7 ends both.
  - A signed tracker that says an older version than the release's fails the check, and the plain build follows at once. It takes two of the server's data centres disagreeing about the newest release (its first five minutes) at that Mac's one look of the day; counting it as "later" would wait for the server instead.
  - A sync saves the `state.json` it read before its upload, seconds earlier: a `devicetally pause`, `resume` or `enroll` that lands in those seconds is written over, and a `devicetally uninstall` that lands in them is partly undone (`state.json` with the device key is written back, and the 5-minute job is put back when that sync's upload went through). Older than 2.7 (the look for an update, which can take minutes, no longer does it); pause, uninstall and sync sharing the lock would end it.
  - For half a minute after the server's own look for the newest release fails, `/dl/` answers 404 ("No public release"; seen once on 25 Dec 2026, in the minutes when 2.7.0 became the latest). A Mac tracker from 2.7 whose look falls there takes it for "no such file", asks for the plain files, gets the same answer and installs nothing: the look is spent and the next is a day later. A 503 there would be asked again in an hour; that is a change to the server.
  - The server's own app installer (`/app`) still starts the app with a bare `open`, so with the environment of the shell it runs in, which the app, its trackers and each next version keep until the next login. `scripts/install-app.sh`, the one in the README's install prompt (run in a coding agent's shell), opens it with a plain environment since 25 Dec 2026 (tried with a stand-in app under `sh` and `dash`: none of the shell's own variables arrive); the server's copy follows with the next server version.
  - The window's own update (Settings → App) and an automatic one that waits for the window to close are not kept apart: closing the window in the middle of the first can start the second.

### The background check-in must not starve (macOS, 2.7.1)
- Found on the owner's Mac on 25 Dec 2026, right after it updated itself to 2.7.0 (the update itself went as designed: the app looked at 09:47, the new version came up three seconds later, `updated_to` cleared within half a minute, the tracker in `~/.devicetally/bin` was the app's signed one, same bytes). Other Claude Code sessions were running test suites: load 200 to 300 on 8 cores.
- The job (`internal/schedule`) had `ProcessType = Background`. That is macOS's lowest class (priority 4), and it gets nothing while ordinary work wants the processor. Measured at load 300: `devicetally version` took 0.8 s at normal priority, 1.2 s with `nice 10` and had not finished after 6.5 minutes in the background class. A run of the job needed 2 minutes to be started and 4.5 more to reach `TryLock`; it then held `sync.lock` until its 4-minute limit ended it (exit code 1). Syncs started by hooks, which run as Claude Code's children and do get time, found the lock taken and left. 23 MB was waiting at one point; a hook's sync sent it in one go as soon as a background run was out of the way.
- The job now has `Nice 10` and `LowPriorityIO` only (priority 20, checked with scratch jobs under the same load). `schedule.Stale` tells a job written by an earlier version by its file; `scheduleTools` replaces it without the "was removed" health event, and only when the installed tracker is the one running (`installedRuns`: a copy kept from another version would put its own job back at every sync). Not from the job's own run: `launchctl bootout` ends that run before the job is put back, so it is left to the next sync a hook starts. Linux (`Nice=10` in the unit) and Windows (Task Scheduler's below-normal) have no such class and are unchanged.
- Still open here:
  - A Mac where no hook ever starts a sync keeps the old job until somebody runs `devicetally sync` in a terminal. So does a locked Mac: its hooks run the copy made at lock time, which is not the installed tracker (and from before 2.7.1 knows nothing of this); the app starts the installed tracker's sync at Unlock, and a lock made by 2.7.1 or later copies a tracker that does it. No computer on the owner's server is locked (25 Dec 2026).
  - If the job can't be put back in after it was taken out (`launchctl bootstrap` is tried six times, a second apart), `ToolsScheduled` goes false and the next sync installs it again. Before, a failed reload left the job out until the next login with the file in place, and nothing looked wrong.
  - The same call from the job's own run exists for a job file that was deleted while the job is loaded: the run puts the file back, takes the job out, and ends with it. The job is then gone until the next login, with the file in place.
  - macOS ties a background item without a paid developer identity to the exact program file (a launch constraint on its hash, kept by Background Task Management). After every tracker update the job's first run is refused (`OS_REASON_CODESIGNING`, "Launch Constraint Violation" in the system log); at the next run macOS registers the item anew, which works, and shows its "Background Items Added" notice for `devicetally` until its own limit for that notice is reached (the owner's Mac is past it). Seen for signed to signed too. Not checked: whether the app's own login item (also a job file, `~/Library/LaunchAgents/DeviceTally.plist`) is refused the same way at the first login after an update. `reopenApp` would not open the app then: it acts only on `updated_to`.

### Alerts
A channel that was set up got nothing, because every phone switch was off and nothing said so. A channel that gets nothing now says it. The first one set up starts with Done and Needs you. What came between your last touch and the moment you count as away goes to the phone then; a locked screen counts at once.

### Lists you can clear
Every list that names something to look at has a way to say "seen": × on the notch's rows and on Ready for what's next (back when the agent does something new), Go on a finished one, **Checked** on a task whose tests do not back it up. What settles itself leaves by itself: a closed window, an hour gone by, later tests that passed in the same project. The notch's list is five rows at most; with many agents the finished ones are one row.

### Finding your way
- Sidebar: Agents and Your week; **Insights** (Usage, Sessions, Quality, Context); **Computers** (System, Storage, Devices); at the foot what you set up (Alerts, Menu bar, About me, Settings). A dot where a screen has something to say, red to act now, amber to look; its tooltip says what.
- Agents, in the order of what needs you: numbers, the agents that ask or work, **Ready for what's next**, the day by project, what got done.
- Menu bar: a number beside the mark when it stands for more than one agent. "Mark only" keeps the narrow one.
- Alerts: when, where, away from the desk and answers, then this computer and timing.
- Before five in the morning "today" on Agents keeps the evening before.
- Context: six full bars for six hooks said nothing; one line says whose they are.

