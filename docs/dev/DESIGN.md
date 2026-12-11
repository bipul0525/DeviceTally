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
- **No notch view.** The menu bar stays the one place on the screen.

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
- **Approve from the phone** (opt-in): `devicetally approve on|off` adds or removes one *blocking* `PermissionRequest` hook, `devicetally approve-hook`, separate from the async ones. It returns at once (Claude Code asks in the terminal as usual) unless `away` exists and a Telegram or ntfy channel is set; then it sends the request with Allow / Deny, waits up to 120 s for an answer from the configured chat (Telegram: only that chat ID; ntfy: a random 128-bit reply topic), prints the PermissionRequest decision, and on timeout prints nothing, so the terminal asks.
- `audit.log` (JSON lines) and `audit.key` (Ed25519 seed, 0600): `devicetally audit add --actor user|admin|app|tracker --action WORD [--detail JSON]` appends `{"seq", "prev", "hash", "at", "computer", "user", "actor", "action", "detail", "sig"}` where `hash = sha256(prev + canonical JSON of the other fields)` and `sig` is the Ed25519 signature of `hash`. `devicetally audit [--json] [--verify]` lists and checks the chain. `sync` uploads entries the server doesn't have yet. The tracker writes entries for pause, resume, uninstall, update, lock and approval changes; the app for settings it changes (modules, alerts, channels, lock).
- **Approvals:** when the server's settings for a device have `require_approval: true`, `pause`, `uninstall` and disconnecting need an approval: `devicetally request pause|uninstall|disconnect [--minutes N] [--reason TEXT]` asks the server and waits; the action then runs with the server's signed token. Without a server (local mode) the person decides, and it's still logged.

### Server API added in 2.0 (Worker and self-hosted node, migration 0009)

- `POST /api/v1/audit` (device key): `{"pubkey": base64, "entries": [...]}` → `{"last_seq"}`. The first upload pins the public key. Entries are checked (sequence, previous hash, hash, signature); a gap or mismatch marks the device `audit_broken_at` and is kept as an alert.
- `GET /api/v1/audit` (device key): this computer's own entries, for About me. `GET /api/audit?device=ID` (owner): entries with `verified` and `broken_at`.
- `POST /api/v1/requests` (device key) `{"action", "minutes", "reason"}` → `{"id"}`; `GET /api/v1/requests/:id` → `{"status": "pending|approved|denied|expired", "token"}`. `GET /api/requests` and `POST /api/requests/:id {"approve": bool}` (owner). A token is `base64url(JSON {id, device, action, minutes, exp}) + "." + base64url(Ed25519 signature)`, made with the server's key; `GET /api/v1/config` returns `server_pubkey`, pinned by the tracker at first sight.
- **Silence is an alert:** a 15-minute cron marks a device *silent* when neither the tracker nor the app checked in for `checkin_alert_minutes` (global setting, default 60), with the reason when known (`server_blocked`, `paused`, hooks removed), and sends one admin alert per episode to the admin channels in the global settings (`admin_channels`: the same shapes as `channels.json`: Telegram, ntfy, Slack, Discord, webhook). `GET /api/devices` adds `silent_since` and `checkins` (24 hourly booleans for the strip).
