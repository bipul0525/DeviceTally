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
