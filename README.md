<p align="center">
  <img src="docs/assets/banner.png" alt="DeviceTally: one menu-bar app for all your computers — AI coding usage, agent status, system stats and storage" width="100%">
</p>

<h1 align="center">DeviceTally: Claude Code usage, cost and agent status on every computer</h1>

<p align="center">
  <a href="https://github.com/bipul0525/devicetally/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/bipul0525/devicetally?label=download&color=4072c5"></a>
  <img alt="macOS, Windows, Linux, x64 and ARM64" src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-x64%20%2B%20ARM64-29a077">
  <img alt="Menu bar, tray and terminal (CLI)" src="https://img.shields.io/badge/menu%20bar%20%C2%B7%20tray%20%C2%B7%20CLI-app-8e8e93">
  <img alt="Self-hosted on Cloudflare or Docker" src="https://img.shields.io/badge/self--hosted-Cloudflare%20free%20plan%20%C2%B7%20Docker-f38020">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-lightgrey"></a>
</p>

<p align="center"><b>AI coding usage, agent status, system stats and storage — for every Mac, Windows and Linux computer you use.</b><br>
Claude Code, Codex, OpenCode and Kimi usage · know when your agent is done · a menu bar you design · storage cleanup · free and private on your own Cloudflare account or server.</p>

**DeviceTally** is a free, open-source **Claude Code usage tracker** and **menu-bar / tray app for all your computers**, with a **terminal (CLI)** view too. It counts tokens and cost for Claude Code, OpenAI Codex, OpenCode and Kimi on every Mac, Windows and Linux computer you use, tells you when your AI coding agent is done or needs you, and keeps an eye on CPU, memory, network, battery and disk space:

- **AI coding usage:** tokens and API-equivalent cost from Claude Code, OpenAI Codex, OpenCode and Kimi, by model, project and computer. Think of [ccusage](https://github.com/ryoppippi/ccusage) for every computer you own.
- **Agent status:** know when your AI coding agent is working, needs you, or is done, in the terminal and in VS Code, with notifications and sounds (menu bar on Mac, tray icon on Windows and Linux). Today as a timeline, one lane per project, and **Your week**: agents' hours vs time they waited for you.
- **Alerts on your phone:** Telegram, ntfy, Slack, Discord or any webhook when an agent is done, needs you, runs long or nears your plan limit, set per project, with quiet hours, and only while you're away. Opt-in: **approve permission prompts from your phone**.
- **Plan limits:** your Claude 5-hour and weekly limits as rings, with the reset time and when you'll hit 100% at today's pace.
- **Light:** "Agent alerts only" uses about 0% CPU and an 18 MB footprint; switch on only the modules you want.
- **Tracking you can trust:** a signed audit log of every change, admin approval before tracking is paused or removed, and alerts when a computer goes silent.
- **System monitor:** CPU, temperature, memory, network, disk and battery, each in its own menu-bar item with a detailed panel, like Stats.
- **Storage:** see what AI models, developer caches and big folders use, and clear caches safely.
- **Device health:** every computer's status, disk forecast and tracking at a glance, and why a computer went silent.
- **Terminal:** `devicetally` shows today at a glance; `devicetally usage`, `agents`, `storage` and `clean` with charts in your terminal, and `--json` for scripts. Works over SSH and on servers with no desktop.

It runs on your own free Cloudflare Worker, or on any server with Docker, so your data stays yours. More tools are on the way.

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#install-with-an-ai-agent">Install with an AI agent</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#faq">FAQ</a>
</p>

---

## Every menu-bar item opens its own panel

<p align="center"><img src="docs/assets/panels.png" alt="DeviceTally menu-bar panels: Agents with what each one is doing, everything at once with plan limits, Network with connection checks, CPU with top processes, Battery with health" width="100%"></p>

Network, CPU, memory, disk, battery, clock and your coding agents each get **their own menu-bar item**, and each opens **its own panel**, like [Stats](https://github.com/exelban/stats), next to your AI usage, agent status and storage. Prefer one item? Turn on **Combine into one item**.

## Know when your agent is done, and what it is doing

Start a task in Claude Code, switch to something else. **Agent status** in your menu bar (the tray icon on Windows and Linux) turns while it works, shows **!** when it needs you (a permission or a question), and a **check** when it's done, with a notification that names the prompt (*"Done: Fix the flaky login test · took 7 min"*) and a sound. When nothing runs, it rests as the DeviceTally mark. It works in the terminal, in VS Code and in other editors. Codex too.

<p align="center"><img src="docs/assets/agent-states.png" alt="The four agent states in the menu bar: Tally the sheep when idle, a turning ring while working, an exclamation mark in a disc when it needs you, a check when done" width="760"></p>

The working animation is played by macOS itself, so it costs DeviceTally no CPU. Pick a **comet ring**, a **breathing pulse** or **wave dots**; when done, a **check**, a **badge** or a **ring**; in the menu bar's own colour or in muted blue, amber and green.

### What each agent is doing, today and this week

<table><tr>
<td><img src="docs/assets/agents-dark.png" alt="Agents: a card per running agent with the tool it is using now, its tool mix, files changed, context-window use, subagents and skills; today as lanes per project"></td>
<td><img src="docs/assets/week-dark.png" alt="Your week: agents' hours and waiting for you per day and per project, your usual reply time, agents at once"></td>
</tr><tr>
<td><img src="docs/assets/context-dark.png" alt="Context: how many tokens load into every session, memory files by size, skills, subagents, MCP servers and hooks"></td>
<td><img src="docs/assets/alerts-dark.png" alt="Alerts: quiet hours on a 24-hour bar, where each alert goes per project, timing, sounds, and phone channels"></td>
</tr><tr>
<td><img src="docs/assets/quality-dark.png" alt="Quality: six small trend charts of signals from your own sessions, with the week's biggest change as the headline"></td>
<td><img src="docs/assets/overview-dark.png" alt="Usage: tokens per day as a smooth trend with a day strip, when you code as an hour grid, models and plan limits with pace"></td>
</tr></table>

- **While you were away:** one card when you come back, with every agent that finished or needs you, what it changed, whether its tests passed, and its last sentence.
- **Proof of done:** each finished task says whether its tests ran after the last edit and passed, ran before later edits, or failed, and what is not committed yet. On the card, in the alert and in the recap.
- **Stuck and shared files:** a card says when an agent looks stuck (the same command failing again and again, a file read in a loop, no sign of life) or when two agents edit the same file. Click to jump to the agent's terminal or editor.
- **Quality:** six signals per day from your own sessions (tool errors, reads per edit, interrupts, tool calls per prompt, output per reply, compactions), with Claude Code version changes marked. Signals, not proof; on this computer only. Also `devicetally drift`.
- **Interruptions:** which permission prompts keep coming, with one click to always allow the safe ones. Also `devicetally permissions`.
- **Agents:** a card for each running agent: the tool it is using right now and on what, its mix of tools, files changed, how full its context window is, subagents and skills used. Below, today as lanes, one per project: working, waiting for you, done.
- **Context:** what your agents load before you type: CLAUDE.md and rules by size, skills, subagents, commands, MCP servers and hooks, per project, with an estimate of the tokens added to every session. Read and shown on this computer only.
- **Your week:** agents' hours against the time they waited for you, per day and per project.
- **Alerts:** per project and event, with quiet hours, and on your phone when you're away.

## Features

<table>
<tr>
<td width="50%" valign="top">

### Usage across every computer
Tokens and API-equivalent cost by **tool, model, project and computer**, with a day-by-day chart split by device. Claude Code in detail (input, output, cache, thinking; cost matches [ccusage](https://github.com/ryoppippi/ccusage)), plus Codex, OpenCode and Kimi. Each computer sees its own full breakdown; the admin sees all of them.

</td>
<td width="50%" valign="top">

### A menu bar you design
Every item's label (text, SF Symbols icon or none), layout, size (50–200%), colour and spacing. 12 fonts, a live preview, **battery with the percentage inside** (with a charger animation), a digital or analog clock.

</td>
</tr>
<tr>
<td><img src="docs/assets/overview-dark.png" alt="Overview: devices table, daily chart split by device, usage by tool, model, device and project"></td>
<td><img src="docs/assets/menubar-settings-dark.png" alt="Menu bar settings: separate or combined items, text size, typeface"></td>
</tr>
<tr>
<td valign="top">

### Network, like Stats
Upload and download history, a **connectivity grid** with latency and jitter, totals you can reset, interface, MAC, local and **public IP** (with country and provider), DNS, and the **apps using the network** right now.

</td>
<td valign="top">

### Storage
One answer first: a disk ring and **how much can be freed safely**, with one **Free** button that shows the list before moving anything to the Bin. Then charts: free space over 30 days, **what grew this week**, and the biggest places. Below, everything AI tools (Ollama models, Hugging Face, Claude Code, Cursor…), developer caches (Xcode, npm, Cargo, Go…) and big folders use, with a Safe / Caution / Risky label, **Show in Finder** and **Move to Bin**. macOS, Linux and Windows; no permission pop-ups. The same in the terminal: `devicetally storage`.

</td>
</tr>
<tr>
<td align="center"><img src="docs/assets/panel-net-dark.png" alt="Network panel: speeds, mirrored history, connectivity grid, latency, totals, public IP" width="320"></td>
<td><img src="docs/assets/storage-dark.png" alt="Storage: disk bar by category, safe-to-clean total, AI tools and developer caches with sizes and actions"></td>
</tr>
<tr>
<td valign="top">

### Device health
Every computer shows **Online / Idle / Offline**, whether it's 🔒 locked, tracking problems (hooks missing, paused, transcripts deleted, the server blocked in its hosts file or DNS), its disk with a *"full in about N weeks"* estimate, and the projects it's meant for. An **Events** list says when and why a computer couldn't reach the server, and the admin gets a notification when tracking is blocked or removed.

</td>
<td valign="top">

### Prompts, if you want them
The admin can collect prompt text (off by default) and browse it by day, with the date, device, project and agent, and filter by text, time range, project or device.

</td>
</tr>
<tr>
<td><img src="docs/assets/devices-dark.png" alt="Devices: status, lock, tracking warnings, disk forecast, allowed projects"></td>
<td><img src="docs/assets/prompts-dark.png" alt="Prompts by day with device, project, agent and filters"></td>
</tr>
</table>

**Also:** in-app updates (signed and verified), a disconnect request flow (joined computers can't remove themselves), allowed projects per computer, **Lock this computer** (macOS), export and delete, several servers, and Windows and Linux apps.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/menubar-dark.png">
    <img src="docs/assets/menubar-light.png" alt="A DeviceTally menu-bar item: agent status ring, tokens, network, CPU, battery with 76 inside, clock" height="22">
  </picture>
  &nbsp;&nbsp;&nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/menubar-stats-dark.png">
    <img src="docs/assets/menubar-stats-light.png" alt="A stats-style menu-bar item with labels on top" height="22">
  </picture>
  <br><sub>Real menu-bar renders: the default style, and a stats-style layout with labels on top.</sub>
</p>

## How it compares

| | DeviceTally | ccusage | tokscale | Stats |
|---|---|---|---|---|
| Claude Code tokens and cost | ✅ in detail | ✅ | ✅ | — |
| Codex, OpenCode, Kimi | ✅ | partly | ✅ | — |
| **Several computers in one view** | ✅ | — (one machine) | — (one machine) | — |
| Menu bar app | ✅ | — (CLI) | — (CLI) | ✅ |
| Terminal (CLI) | ✅ | ✅ | ✅ | — |
| macOS, Windows and Linux | ✅ | ✅ | ✅ | macOS only |
| Agent status: working / needs you / done | ✅ | — | — | — |
| Alerts to Telegram, ntfy, Slack, Discord, webhooks | ✅ | — | — | — |
| Plan-limit rings (5-hour, weekly) | ✅ | ✅ (blocks) | — | — |
| Signed audit log, approvals, silent-device alerts | ✅ | — | — | — |
| CPU, memory, network, disk, battery in the menu bar | ✅ | — | — | ✅ |
| Your data stays in your account | ✅ (your Cloudflare or server) | ✅ (local) | ✅ (local) | ✅ (local) |

DeviceTally uses tokscale for the other tools and matches ccusage's cost per model. If you use one computer and want a quick terminal report, ccusage is great. DeviceTally is for **several computers, a team of your own devices, and a menu bar that tells you when the agent is done**, with a terminal view of the same data.

## How it works

<p align="center"><img src="docs/assets/how-it-works.svg" alt="Each computer's tracker sends usage to your own Cloudflare Worker and D1 database; the menu-bar app shows it" width="860"></p>

- **A small tracker on each computer.** Claude Code hooks only write a line locally (about 1 ms), and uploads happen in the background, so Claude Code never slows down. Offline? Nothing is lost; it's sent later.
- **Your own server.** A Cloudflare Worker with a D1 database in **your** free Cloudflare account. The app creates it for you in about 3 minutes, with no terminal needed. Or run the same server with Docker on a VPS, a home server, Railway or Fly.io ([guide](docs/self-hosting.md)). Nobody else holds your data.
- **Filtered on your computer first.** Only accounts you approve are tracked, secrets are redacted, and prompt text is only collected if you turn it on.

## Install

| Your computer | Download from the [latest release](https://github.com/bipul0525/devicetally/releases/latest) |
|---|---|
| Mac with Apple Silicon (M1, M2, M3, M4…) | `DeviceTally_…_mac-apple-silicon.dmg` |
| Mac with Intel | `DeviceTally_…_mac-intel.dmg` |
| Windows | `DeviceTally_…_windows-setup.exe` (Windows on ARM: `…_windows-arm64-setup.exe`) |
| Linux, x64 | `DeviceTally_…_amd64.AppImage` (any distribution), `.deb` (Ubuntu, Debian) or `.x86_64.rpm` (Fedora, openSUSE) |
| Linux, ARM64 (Raspberry Pi 4/5, ARM laptops) | `DeviceTally_…_aarch64.AppImage`, `_arm64.deb` or `.aarch64.rpm` |

Not sure which Mac? Apple menu → **About This Mac**: "Chip Apple M…" means Apple Silicon.

**macOS:** open the `.dmg`, drag **DeviceTally** into **Applications**, then paste this into Terminal and press Return:
```sh
xattr -dr com.apple.quarantine /Applications/DeviceTally.app
```
DeviceTally isn't signed with a paid Apple certificate, so macOS otherwise says *"DeviceTally is damaged"*. It isn't damaged: the command only removes the "downloaded from the internet" mark. If you already saw the message, click **Cancel** (not Move to Bin), run the command, and open the app again.

**Or install with one command,** on Mac or Linux (no warning, nothing else to run):
```sh
curl -fsSL https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-app.sh | sh
```

**Windows:** run the `windows-setup.exe`. If SmartScreen warns, click **More info → Run anyway**. Or, in PowerShell (no warning; picks x64 or ARM64):
```powershell
irm https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-app.ps1 | iex
```

### In the terminal only (no app, no server)

For servers, SSH sessions, or if you just prefer a terminal. Usage, agent status and storage, counted on this computer; nothing leaves it.

```sh
# macOS or Linux
curl -fsSL https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-cli.sh | sh
```
```powershell
# Windows (PowerShell)
irm https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-cli.ps1 | iex
```

Then type `devicetally` in a new terminal:

```
DeviceTally · my-laptop

  Today      26.8M tokens
  7 days     313.8M tokens
  Agents     ● working    devicetally  6 min  “fix the flaky login test”
             ✓ done       api          2 h ago  “add rate limits”
  Disk       23.7 GB free of 245.1 GB (91% used)
  Tracking   on · just this computer (nothing leaves it)
```

With the app installed, the same commands are there too: `devicetally` is put on your PATH.

### Install with an AI agent

Paste this into Claude Code, Codex or another coding agent on the computer you want to set up:

```text
Install the DeviceTally app from https://github.com/bipul0525/devicetally on this computer.

1. Detect my OS and CPU.
2. macOS or Linux: run
   curl -fsSL https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-app.sh | sh
   (it picks the right build, installs it and opens it; on macOS it avoids the "damaged" warning).
3. Windows: in PowerShell, find the asset ending in "_windows-setup.exe" in
   https://api.github.com/repos/bipul0525/devicetally/releases/latest, download it to my
   Downloads folder and run it (`/S` for a silent install), then open DeviceTally from the Start menu.
4. Check the app is running and tell me its version (shown in the app's title bar).
5. Then tell me the next step in the app, without doing it for me:
   - first computer: "Set up DeviceTally" (needs my Cloudflare account and a token I create),
   - another computer: "Join with a code" (from Devices → Add device on my first computer).
Don't create Cloudflare tokens, passwords or accounts for me, and don't change any other settings.
```

## Set up

Open DeviceTally and choose:

- **Just this computer**: no server and no account. Your AI usage (Claude Code, Codex, OpenCode, Kimi), agent status, system monitor and storage, counted on this computer; nothing leaves it. You can connect to a server later (Settings), and the history kept so far uploads.
- **Set up DeviceTally**, on your first computer. The app walks you through it:
  1. Create a free [Cloudflare account](https://dash.cloudflare.com/sign-up) if you don't have one.
  2. Click **Open Cloudflare's token page**. The right permissions are already filled in: click **Continue to summary**, **Create Token**, **Copy**, and paste the token into the app. It's used once and never stored. (If the page doesn't open, use **Copy link** and paste it into the browser where you're signed in to Cloudflare.)
  3. The app creates your private server and shows its progress.
  4. Choose your admin email and password. This computer is connected, and its history uploads.
- **Join with a code**, on each other computer. On your first computer, go to **Devices → Add device** and copy the message it shows (server address plus a 6-letter code, valid 15 minutes). Enter both on the new computer. The same screen also shows a one-line terminal command, for computers without the app.
- **Sign in as admin**, to manage DeviceTally from another computer too.

**Updates:** a new version shows a card with **Update now** / **Later**, or installs itself when DeviceTally isn't in use if **Update automatically** is on (Settings). Admins can make updates automatic for joined computers, and update one from **Devices → Update now**.

Then open the **Menu bar** tab to design your menu-bar item. Using DeviceTally's battery or clock? Hide macOS's own in **System Settings → Control Center**.

## Admin tasks

| To… | Go to |
|---|---|
| Add a computer | **Devices → Add device** (copy the invite message) |
| Track or ignore a Claude account | **Devices → Claude accounts** → **Track** / **Ignore** |
| Say which projects a computer is for | **Devices** → *Projects: Change…* (work elsewhere is flagged) |
| Approve a computer's request to disconnect | **Devices** → **Approve** / **Decline** |
| Make tracking impossible to turn off | On that computer, signed in as admin: **Settings → Lock this computer** (macOS, asks for the Mac's admin password; works fully on a standard, non-admin account) |
| Turn on Codex, OpenCode or Kimi | **Settings → Other AI tools** |
| Collect prompt text or not, retention | **Settings → Tracking** |
| Read prompts | **Settings → Data → View prompts** |
| Export or delete data | **Settings → Data** |
| Update your server | The **Update server** banner (asks for a Cloudflare token, used once) |
| Manage another server | **Settings → Add server…** |
| Stop using DeviceTally | **Settings → Stop using DeviceTally** (deletes your server and data in Cloudflare) |

## Updates

- **App:** updates itself (**Settings → App → Check for updates**), verified with DeviceTally's signing key before installing.
- **Server:** has its own version and changes rarely. When an app update needs a newer server, the app shows **Update server**.
- **Tracker:** updates itself at most once a day, checksum-verified.

## FAQ

<details><summary><b>Is it free?</b></summary>

Yes. DeviceTally is MIT-licensed, and it runs on Cloudflare's free plan (or your own server). One person with 3 to 5 busy computers uses a few thousand requests a day (the limit is 100,000) and about 12,000 database writes (the limit is 100,000).
</details>

<details><summary><b>How do I see my Claude Code usage and cost?</b></summary>

Install DeviceTally (app or terminal only, see [Install](#install)). It reads Claude Code's own transcripts on each computer, so the history you already have shows up: tokens per day, model, project and computer, and the API-equivalent cost per model (connected to a server). In a terminal: `devicetally usage`. Codex, OpenCode and Kimi are counted too.
</details>

<details><summary><b>Is it a ccusage alternative?</b></summary>

It counts the same way (cost per model matches ccusage) and adds what a single-machine CLI can't: **every computer in one view**, a **menu-bar or tray app**, **agent status alerts** when Claude Code is done or needs you, and a system monitor. For one machine and a quick report, ccusage is great; DeviceTally's `devicetally usage` gives a similar terminal report.
</details>

<details><summary><b>Does it work on Windows, Linux, or in the terminal only?</b></summary>

Yes: macOS, Windows and Linux, on Intel/AMD (x64) and ARM64 (Apple silicon, Windows on ARM, Raspberry Pi 4/5). On servers or over SSH, install the terminal version only (no app, no server needed): see [In the terminal only](#in-the-terminal-only-no-app-no-server).
</details>

<details><summary><b>How do I know when Claude Code is done?</b></summary>

Agent status: the menu-bar ring (Mac) or tray icon (Windows, Linux) turns while Claude Code works, shows **!** when it needs you (a permission or a question) and ✓ when it's done, with a notification naming the prompt and how long it took. It works in the terminal, in VS Code and other editors, and for Codex. `devicetally agents --watch` shows the same in a terminal.
</details>

<details><summary><b>Who can see my data?</b></summary>

Only you. It lives in your own Cloudflare account. Joined computers see only their own usage, and prompt text is visible only to the admin, only if they turned collection on. Details: [docs/privacy.md](docs/privacy.md).
</details>

<details><summary><b>Does it slow Claude Code down?</b></summary>

No. Hooks run asynchronously and only append a line to a local file. Uploads happen in a separate background process.
</details>

<details><summary><b>Which tools and models are supported?</b></summary>

Claude Code in full detail. Codex, OpenCode and Kimi as token totals per model (via [tokscale](https://github.com/junhoyeo/tokscale)). Agent status: Claude Code (working, needs you, done) and Codex (done).
</details>

<details><summary><b>Can I run the server without Cloudflare?</b></summary>

Yes. The same server runs with Docker or Node.js, with its data in one SQLite file: a VPS, a home server, Railway, Fly.io, InstaCloud or any Docker host.
```sh
git clone https://github.com/bipul0525/devicetally && cd devicetally/worker
docker compose up -d && docker compose logs   # prints the setup token
```
Then in the app: **Sign in as admin** → tick **First time on this server**. Put it behind HTTPS for computers outside your network. Full guide: [docs/self-hosting.md](docs/self-hosting.md).
</details>

<details><summary><b>Advanced: create the server from the terminal</b></summary>

Needs [Node.js](https://nodejs.org) 22+ and git.
```sh
git clone https://github.com/bipul0525/devicetally && cd devicetally/worker
npm ci && npx wrangler login && npm run setup
```
Then, in the app: **Sign in as admin** → tick **First time on this server** → enter the address and setup token it printed, plus your email and password.
</details>

<details><summary><b>Terminal commands</b> (on every computer with DeviceTally)</summary>

```
devicetally                   today at a glance: usage, agents, disk, tracking
devicetally usage [days]      tokens by tool, model and project (default 30 days; cost when connected)
devicetally agents [--watch]  what Claude Code and Codex are doing now
devicetally storage           what takes space and how much can be freed safely
devicetally clean [--yes]     move the caches that rebuild themselves to the Trash (asks first)
devicetally status            connection, last sync, hooks, other tools
devicetally sync              upload now
devicetally pause | resume    stop / restart tracking on this computer
devicetally update            install the latest tracker (checksum-verified)
devicetally update --rollback undo the last update
devicetally uninstall         remove the hooks (restoring Claude's settings) and local data
```

Add `--json` for output scripts can read. Colours only in a real terminal (and never with `NO_COLOR`).
</details>

## Development

```sh
cd agent && go test ./...              # tracker (Go)
cd worker && npm ci && npm test        # server (Cloudflare Worker, runs in workerd)
cd worker && npm run test:node         # the same tests on Node + SQLite (Docker server)
cd app && npm ci && npm run app        # app (Tauri: Rust + Preact); tests: cargo test in app/src-tauri
```

**Try the app locally before releasing:** quit DeviceTally, then `cd app && npm run try`. The real app opens with your own data; UI changes in `app/src` show up as soon as you save, and changes in `app/src-tauri` rebuild and restart it (20–60 s). Press Ctrl+C in the terminal to stop.

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [CHANGELOG.md](CHANGELOG.md). Design notes are in [docs/dev](docs/dev).

## Credits

[ccusage](https://github.com/ryoppippi/ccusage) (cost reference), [tokscale](https://github.com/junhoyeo/tokscale) (other tools), [ClearDisk](https://github.com/bysiber/cleardisk) (cache locations), [Simple Icons](https://simpleicons.org) and [LobeHub Icons](https://github.com/lobehub/lobe-icons) (brand marks), [Tauri](https://tauri.app), [Hono](https://hono.dev).

## License

MIT. DeviceTally is an independent project and is not affiliated with Anthropic, OpenAI or Cloudflare.
