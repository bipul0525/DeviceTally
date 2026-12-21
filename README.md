<p align="center">
  <img src="docs/assets/banner.png" alt="DeviceTally: one menu-bar app for all your computers — AI coding usage, agent status, system stats and storage" width="100%">
</p>

<h1 align="center">DeviceTally: Claude Code usage tracker, agent status and limits on every computer</h1>

<p align="center">
  <a href="https://github.com/bipul0525/devicetally/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/bipul0525/devicetally?label=download&color=4072c5"></a>
  <a href="https://github.com/bipul0525/devicetally/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/bipul0525/devicetally?color=4072c5"></a>
  <img alt="macOS, Windows, Linux, x64 and ARM64" src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-x64%20%2B%20ARM64-29a077">
  <img alt="Menu bar, tray and terminal (CLI)" src="https://img.shields.io/badge/menu%20bar%20%C2%B7%20tray%20%C2%B7%20CLI-app-8e8e93">
  <img alt="Self-hosted on Cloudflare or Docker" src="https://img.shields.io/badge/self--hosted-Cloudflare%20free%20plan%20%C2%B7%20Docker-f38020">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-lightgrey"></a>
</p>

<p align="center"><b>Track Claude Code tokens, cost and plan limits on every Mac, Windows and Linux computer you use, and know when your AI coding agent is done, stuck or needs you.</b><br>
A free, open-source menu-bar and tray app with a terminal (CLI) view. Claude Code, OpenAI Codex, OpenCode and Kimi. Self-hosted on your own Cloudflare account or server.</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#set-up">Set up</a> ·
  <a href="#know-when-claude-code-is-done-and-whether-it-really-is">Agent status</a> ·
  <a href="#claude-code-plan-limits-5-hour-and-weekly-with-a-forecast">Plan limits</a> ·
  <a href="#is-claude-code-getting-worse-quality-signals-from-your-own-sessions">Quality</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-it-compares">Compare</a> ·
  <a href="#faq">FAQ</a>
</p>

## Install

**One command** (picks the right build for your computer, installs it and opens it):

```sh
# macOS or Linux
curl -fsSL https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-app.sh | sh
```
```powershell
# Windows (PowerShell; x64 or ARM64)
irm https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-app.ps1 | iex
```

**Or download** it from the [latest release](https://github.com/bipul0525/devicetally/releases/latest):

| Your computer | File |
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

**Windows:** run the `windows-setup.exe`. If SmartScreen warns, click **More info → Run anyway**.

**Linux:** make the `.AppImage` executable (`chmod +x`) and run it, or install the `.deb` / `.rpm` with your package manager.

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

Running your own server without Cloudflare? See [Can I run the server without Cloudflare?](#faq) and the [self-hosting guide](docs/self-hosting.md).

---

## What DeviceTally does

**DeviceTally** is a **Claude Code usage tracker** and **AI coding agent monitor** for all your computers. It reads the transcripts Claude Code already writes, so your history shows up on day one, and it lives in your **menu bar** (macOS) or **system tray** (Windows, Linux), with the same data in your terminal. Think of [ccusage](https://github.com/ryoppippi/ccusage) for every computer you own, plus notifications when an agent finishes and a system monitor like [Stats](https://github.com/exelban/stats).

- **Claude Code usage and cost:** tokens and API-equivalent cost by model, project and computer for Claude Code, OpenAI Codex, OpenCode and Kimi. Costs match ccusage.
- **Agent status:** the menu-bar icon turns while Claude Code works, shows **!** when it needs you and a check when it is done, with a notification and a sound. It works in the terminal and VS Code, and for Codex.
- **Proof of done:** every "done" says whether the tests passed after the last edit, and what isn't committed yet.
- **While you were away:** one card listing what each agent finished or needs, whether its tests passed, and its last sentence.
- **Stuck agents:** you get an alert when an agent keeps failing the same command, reads a file in a loop or goes silent, and when two agents edit the same file. One click jumps to its terminal or editor.
- **Plan limits:** the 5-hour and weekly Claude limits with pace and a forecast, such as *"at this pace it runs out Thursday about 16:00"*.
- **Quality:** is Claude Code getting worse? Six signals a day from your own sessions, with Claude Code version changes marked.
- **Fewer permission prompts:** see which prompts keep interrupting you, and always allow the safe ones in one click. Risky commands are never offered.
- **Approve without switching windows:** a permission prompt shows as a card with Allow and Deny over whatever you're in, or on your phone while you're away. Opt-in.
- **Alerts on your phone:** Telegram, ntfy, Slack, Discord or any webhook, per project, with quiet hours.
- **System monitor and storage:** CPU, temperature, memory, network, disk and battery in the menu bar, and a safe cleanup for AI models and developer caches.
- **Private and free:** it runs on your own free Cloudflare Worker or any Docker host, and nothing is uploaded until it is filtered and redacted on your computer. "Agent alerts only" mode uses about 0% CPU and 18 MB of memory.

---

## Every menu-bar item opens its own panel

<p align="center"><img src="docs/assets/panels.png" alt="DeviceTally menu-bar panels: Agents with what each one is doing, everything at once with plan limits, Network with connection checks, CPU with top processes, Battery with health" width="100%"></p>

Your coding agents, network, CPU, memory, disk, battery and clock each get **their own menu-bar item**, and each opens **its own panel**, like [Stats](https://github.com/exelban/stats). Prefer one item? Turn on **Combine into one item**: one panel shows today's usage, plan limits and every stat together.

## Know when Claude Code is done, and whether it really is

Start a task in Claude Code and switch to something else. **Agent status** in the menu bar (the tray icon on Windows and Linux) turns while the agent works. It shows **!** when the agent needs you for a permission or a question, and a **check** when it's done. A notification names the prompt and says how the task ended, for example *"Done: Fix the flaky login test · took 7 min · tests passed"*. When nothing is running, the icon is Tally the sheep.

<p align="center"><img src="docs/assets/agent-states.png" alt="The four agent states in the DeviceTally menu-bar icon: Tally the sheep when idle, a turning ring while Claude Code works, an exclamation mark when it needs you, a check when it is done" width="760"></p>

The working animation is played by macOS itself, so it costs DeviceTally no CPU. You can pick a comet ring, a breathing pulse or wave dots, and a check, a badge or a ring for "done".

<table><tr>
<td><img src="docs/assets/agents-dark.png" alt="Agents screen: a card per running Claude Code agent with its current tool, tool mix, files changed, context-window use and test results; today as lanes per project"></td>
<td><img src="docs/assets/week-dark.png" alt="Your week: hours your AI agents worked and time they waited for you, per day and per project"></td>
</tr><tr>
<td><img src="docs/assets/context-dark.png" alt="Context: tokens loaded into every Claude Code session by CLAUDE.md, skills, subagents, MCP servers and hooks"></td>
<td><img src="docs/assets/alerts-dark.png" alt="Alerts: Claude Code notifications to Telegram, ntfy, Slack, Discord and webhooks, per project, with quiet hours"></td>
</tr></table>

- **Proof of done:** each finished task says whether its tests ran after the last edit and passed, ran before later edits, or failed, and how many files are not committed. You see this on the card, in the alert and in the recap.
- **While you were away:** when you come back to your computer, one card lists every agent that finished or needs you, what it changed, and its last sentence.
- **Stuck and shared files:** a card warns when an agent keeps failing the same command, reads the same file in a loop or goes silent, and when two agents edit the same file. Click it to jump to that agent's terminal or editor.
- **Agents:** a card for each running agent shows the tool it is using right now and on what, its mix of tools, the files it changed, how full its context window is, and the subagents and skills it used. Below the cards, today is drawn as one lane per project, showing working, waiting for you and done.
- **Context:** what your agents load before you type, per project: CLAUDE.md and rules by size, skills, subagents, commands, MCP servers and hooks, with an estimate of the tokens this adds to every session.
- **Your week:** the hours your agents worked against the time they waited for you, per day and per project.

## Claude Code plan limits: 5-hour and weekly, with a forecast

DeviceTally takes the **5-hour and weekly limits** straight from Claude Code's statusline. Each limit is drawn as a bar with a marker for an even pace, and says when you'll run out at the pace so far, or that you're on pace to last until it resets. An alert can warn you before you hit the limit. It works with Claude Pro and Max plans. In the terminal, run `devicetally statusline on`; your own statusline keeps showing.

<p align="center"><img src="docs/assets/overview-dark.png" alt="Claude Code usage: tokens per day as a trend, a day strip, when you code as an hour grid, models, and 5-hour and weekly plan limits with pace" width="100%"></p>

## Is Claude Code getting worse? Quality signals from your own sessions

"Is it me, or did the model get worse?" The **Quality** screen answers this from your own transcripts, counted on your computer. It tracks six signals a day: tool errors, reads per edit, interrupts, tool calls per prompt, output per reply and compactions. The days Claude Code changed version are marked, and the headline names the signal that moved most this week compared with the two weeks before. These are signals, not proof, and nothing on this screen is uploaded. In a terminal: `devicetally drift`.

<p align="center"><img src="docs/assets/quality-dark.png" alt="Quality screen: six small trend charts of Claude Code signals from your own sessions, with version changes marked and the week's biggest change as the headline" width="100%"></p>

## Fewer Claude Code permission prompts

**Interruptions** lists which permission prompts keep coming back, by rule and by project. One click always allows the safe ones by adding the rule to your Claude Code settings, and you can undo it. Rules that would let an agent run any code (`python3 *`, `node *`, `curl *`, `rm *`…) are marked as risky and are never offered as one click. In a terminal: `devicetally permissions`.

## Features

<table>
<tr>
<td width="50%" valign="top">

### Usage across every computer
Claude Code token usage and API-equivalent cost by **tool, model, project and computer**, with a day-by-day trend split by device. Claude Code in detail (input, output, cache, thinking; cost matches [ccusage](https://github.com/ryoppippi/ccusage)), plus Codex, OpenCode and Kimi. Each computer sees its own full breakdown; the admin sees all of them.

</td>
<td width="50%" valign="top">

### A menu bar you design
Every item's label (text, SF Symbols icon or none), layout, size (50–200%), colour and spacing. 12 fonts, a live preview, **battery with the percentage inside** (with a charger animation), a digital or analog clock.

</td>
</tr>
<tr>
<td><img src="docs/assets/devices-dark.png" alt="Devices: the status of every computer, lock, tracking warnings, disk forecast and allowed projects"></td>
<td><img src="docs/assets/menubar-settings-dark.png" alt="Menu bar settings: separate or combined items, text size, typeface"></td>
</tr>
<tr>
<td valign="top">

### Network, like Stats
Upload and download as a mirrored chart, **connection checks** with latency and jitter, totals you can reset, interface, MAC, local and **public IP** (with country and provider), DNS, and the **apps using the network** right now.

</td>
<td valign="top">

### Storage
One answer first: a disk ring and **how much can be freed safely**, with one **Free** button that shows the list before moving anything to the Bin. Then charts: free space over 30 days, **what grew this week**, and the biggest places. Below, everything AI tools (Ollama models, Hugging Face, Claude Code, Cursor…), developer caches (Xcode, npm, Cargo, Go…) and big folders use, with a Safe / Caution / Risky label, **Show in Finder** and **Move to Bin**. macOS, Linux and Windows; no permission pop-ups. The same in the terminal: `devicetally storage`.

</td>
</tr>
<tr>
<td align="center"><img src="docs/assets/panel-net-dark.png" alt="Network panel in the menu bar: upload and download speeds, mirrored history, connection checks, latency, totals, public IP" width="320"></td>
<td><img src="docs/assets/storage-dark.png" alt="Storage: disk ring, how much can be freed safely, Ollama models, Hugging Face and developer caches with sizes and actions"></td>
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
<td colspan="2"><img src="docs/assets/prompts-dark.png" alt="Prompts by day with device, project, agent and filters"></td>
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

| | DeviceTally | ccusage | Claude Code Usage Monitor | tokscale | Stats |
|---|---|---|---|---|---|
| Claude Code tokens and cost | ✅ in detail | ✅ | ✅ | ✅ | — |
| Codex, OpenCode, Kimi | ✅ | partly | — | ✅ | — |
| **Several computers in one view** | ✅ | — | — | — | — |
| Menu bar / tray app | ✅ | — (CLI) | — (terminal) | — (CLI) | ✅ |
| Terminal (CLI) | ✅ | ✅ | ✅ | ✅ | — |
| macOS, Windows and Linux | ✅ | ✅ | ✅ | ✅ | macOS only |
| Plan limits (5-hour and weekly) with a forecast | ✅ | ✅ (blocks) | ✅ | — | — |
| Agent status: working / needs you / done | ✅ | — | — | — | — |
| Proof of done (tests after the last edit) | ✅ | — | — | — | — |
| Stuck-agent and same-file alerts | ✅ | — | — | — | — |
| Quality signals over time | ✅ | — | — | — | — |
| Allow safe permission prompts in one click | ✅ | — | — | — | — |
| Alerts to Telegram, ntfy, Slack, Discord, webhooks | ✅ | — | — | — | — |
| CPU, memory, network, disk, battery in the menu bar | ✅ | — | — | — | ✅ |
| Your data stays yours | ✅ (your Cloudflare or server) | ✅ (local) | ✅ (local) | ✅ (local) | ✅ (local) |

DeviceTally uses [tokscale](https://github.com/junhoyeo/tokscale) for the other tools and matches ccusage's cost per model. If you use one computer and want a quick terminal report, ccusage is great, and [Claude Code Usage Monitor](https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor) is a good live view of one machine's limits. DeviceTally is for **several computers**, an app that **tells you when the agent is done and whether to trust it**, and a terminal view of the same data.

## How it works

<p align="center"><img src="docs/assets/how-it-works.svg" alt="Each computer's tracker sends usage to your own Cloudflare Worker and D1 database; the menu-bar app shows it" width="860"></p>

- **A small tracker on each computer.** Claude Code hooks only write a line locally (about 1 ms), and uploads happen in the background, so Claude Code never slows down. Offline? Nothing is lost; it's sent later.
- **Your own server.** A Cloudflare Worker with a D1 database in **your** free Cloudflare account. The app creates it for you in about 3 minutes, with no terminal needed. Or run the same server with Docker on a VPS, a home server, Railway or Fly.io ([guide](docs/self-hosting.md)). Nobody else holds your data.
- **Filtered on your computer first.** Only accounts you approve are tracked, secrets are redacted, and prompt text is only collected if you turn it on.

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

<details><summary><b>How do I get a notification when Claude Code is done?</b></summary>

Install DeviceTally. The menu-bar icon (Mac) or tray icon (Windows, Linux) turns while Claude Code works, shows **!** when it needs you (a permission or a question) and ✓ when it's done. The notification names the prompt, how long it took and whether the tests passed. It works in the terminal, in VS Code and other editors, and for Codex. Away from your desk? Send the same alerts to Telegram, ntfy, Slack, Discord or a webhook. `devicetally agents --watch` shows the same in a terminal.
</details>

<details><summary><b>How do I check my Claude Code 5-hour and weekly limits?</b></summary>

DeviceTally shows both limits in the menu-bar panel and on the Usage screen, with the time each one resets and when you'll run out at your current pace. The numbers come from Claude Code itself (Pro and Max plans). Turn it on with `devicetally statusline on`; your own statusline keeps showing.
</details>

<details><summary><b>Is Claude Code getting worse?</b></summary>

The **Quality** screen (and `devicetally drift`) shows how your own sessions went day by day: tool errors, reads per edit, interrupts, tool calls per prompt, output per reply and compactions, with the days Claude Code changed version marked. These are signals from your own work, counted on your computer, not proof.
</details>

<details><summary><b>How do I stop Claude Code asking for permission every time?</b></summary>

Open **Interruptions** (or run `devicetally permissions`) to see which prompts come up most. **Always allow** adds the rule to your Claude Code settings, and you can undo it. Rules that would let an agent run any code are marked as risky and are never offered as one click.
</details>

<details><summary><b>Can I monitor several Claude Code agents at once?</b></summary>

Yes. Every running agent gets a card with its current tool, files changed, context use and test results. A warning appears when one looks stuck or when two agents edit the same file. When you come back, **While you were away** sums up what happened.
</details>

<details><summary><b>Who can see my data?</b></summary>

Only you. It lives in your own Cloudflare account. Joined computers see only their own usage, and prompt text is visible only to the admin, only if they turned collection on. Details: [docs/privacy.md](docs/privacy.md).
</details>

<details><summary><b>Does it slow Claude Code down?</b></summary>

No. Hooks run asynchronously and only append a line to a local file. Uploads happen in a separate background process.
</details>

<details><summary><b>Which tools and models are supported?</b></summary>

Claude Code in full detail, with every Claude model (Opus, Sonnet, Haiku). Codex, OpenCode and Kimi as token totals per model (via [tokscale](https://github.com/junhoyeo/tokscale)). Agent status: Claude Code (working, needs you, done) and Codex (done).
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
devicetally                         today at a glance: usage, agents, disk, tracking
devicetally usage [days]            tokens by tool, model and project (default 30 days; cost when connected)
devicetally agents [--watch]        what Claude Code and Codex are doing now
devicetally agents --detail [--git] what each did in its task: tools, files, tests, looks stuck, shared files
devicetally permissions [--days N]  what Claude Code keeps asking permission for
devicetally permissions allow|remove <rule>   stop being asked (or start again)
devicetally drift [--days N]        quality signals day by day: tool errors, reads per edit, interrupts
devicetally context                 what your agents load before you type (read here, never uploaded)
devicetally storage                 what takes space and how much can be freed safely
devicetally clean [--yes]           move the caches that rebuild themselves to the Trash (asks first)
devicetally statusline on | off     plan limits from Claude Code's statusline (keeps yours showing)
devicetally status                  connection, last sync, hooks, other tools
devicetally sync                    upload now
devicetally pause | resume          stop / restart tracking on this computer
devicetally update [--rollback]     install the latest tracker (checksum-verified), or undo it
devicetally uninstall               remove the hooks (restoring Claude's settings) and local data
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

**Try the app locally before releasing (macOS):** `./try` builds what is in your working folder, quits the installed DeviceTally and opens your build with your own data. It says **Local build** with the commit and time in the sidebar, and it does not update itself. `./try back` returns to the installed app. For quick UI work with live reload, on any system: quit DeviceTally, then `cd app && npm run try` (changes in `app/src` show up as you save; Ctrl+C stops it).

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [CHANGELOG.md](CHANGELOG.md). Design notes are in [docs/dev](docs/dev).

## Credits

[ccusage](https://github.com/ryoppippi/ccusage) (cost reference), [tokscale](https://github.com/junhoyeo/tokscale) (other tools), [ClearDisk](https://github.com/bysiber/cleardisk) (cache locations), [Simple Icons](https://simpleicons.org) and [LobeHub Icons](https://github.com/lobehub/lobe-icons) (brand marks), [Tauri](https://tauri.app), [Hono](https://hono.dev).

## License

MIT. DeviceTally is an independent project and is not affiliated with Anthropic, OpenAI or Cloudflare.
