<p align="center">
  <img src="docs/assets/banner.png" alt="DeviceTally: your agent says done, see the proof. The Agents screen with what each coding agent is doing, which one looks stuck and which needs you." width="100%">
</p>

<h1 align="center">DeviceTally: your agent says done. See the proof.</h1>

<p align="center">
  <a href="https://github.com/bipul0525/devicetally/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/bipul0525/devicetally?label=release&color=4072c5"></a>
  <a href="https://github.com/bipul0525/devicetally/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/bipul0525/devicetally?color=4072c5"></a>
  <img alt="macOS, Windows, Linux, x64 and ARM64" src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-x64%20%2B%20ARM64-29a077">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-lightgrey"></a>
</p>

<p align="center"><a href="https://devicetally.bipul.site/"><b>devicetally.bipul.site</b></a></p>

<p align="center"><b>A free, open-source menu-bar app that shows what your coding agent actually did:</b> whether the tests ran after the last edit and passed, what is still uncommitted, which agent is stuck, and daily signals of whether the model is getting worse.<br>
One command, no account, nothing leaves your computer. Claude Code first; it also counts usage for Codex, OpenCode and Kimi.</p>

<p align="center"><img src="docs/assets/proof-of-done.png" alt="Two DeviceTally notices under the notch. Left: Claude Code finished, tests passed, green check. Right: Claude Code finished, tests ran before 3 more edits, amber mark. Each has a Go button that brings that agent's window to the front." width="100%"><br>
<sub>Two "done" notices: one backed by a test run after the last edit, one that isn't. (Drawn by the app's own code, with sample text.)</sub></p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#did-the-tests-really-run-proof-of-done-for-claude-code">Proof of done</a> ·
  <a href="#is-claude-code-getting-worse-quality-signals-from-your-own-sessions">Quality</a> ·
  <a href="#answer-without-switching-windows">Answer from anywhere</a> ·
  <a href="#usage-and-plan-limits">Usage and limits</a> ·
  <a href="#more-than-one-computer">More computers</a> ·
  <a href="#how-it-compares">Compare</a> ·
  <a href="#faq">FAQ</a>
</p>

**What it tells you, and what it doesn't.** DeviceTally reports what happened: a test command ran after the last edit and passed or failed, files are uncommitted, an agent keeps failing the same command. It does not judge whether the code is right. The Quality screen shows signals from your own sessions, not proof.

## Install

**One command** (picks the right build for your computer, checks it against the release's checksum list, installs it and opens it):

```sh
# macOS or Linux
curl -fsSL https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-app.sh | sh
```
```powershell
# Windows (PowerShell; x64 or ARM64)
irm https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-app.ps1 | iex
```

**Homebrew** (macOS):

```sh
brew tap bipul0525/devicetally https://github.com/bipul0525/devicetally
brew trust bipul0525/devicetally   # newer Homebrew asks for this before it uses a tap; an older one doesn't know the command, skip it
brew install --cask bipul0525/devicetally/devicetally
```

Then open DeviceTally and choose **Just this computer**: no account and no server.

> **macOS and "Apple could not verify":** DeviceTally is not notarized by Apple, so macOS refuses to open a copy that was downloaded in a browser (it says Apple could not verify it, or that it is damaged). That is expected. The one-line command and Homebrew install it without that message; a `.dmg` from the release page needs one command, once (below). The code is open, every release is built in public by [GitHub Actions](https://github.com/bipul0525/devicetally/actions), and you can [check any download](#check-what-you-install).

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
Without it macOS refuses to open the app ("Apple could not verify…", or "DeviceTally is damaged"). It isn't damaged: DeviceTally is not notarized by Apple, and the command only removes the "downloaded from the internet" mark. If you already saw the message, click **Done** or **Cancel** (not Move to Bin), run the command, and open the app again.

**Windows:** run the `windows-setup.exe`. If SmartScreen warns, click **More info → Run anyway**.

**Linux:** make the `.AppImage` executable (`chmod +x`) and run it, or install the `.deb` / `.rpm` with your package manager.

### Check what you install

- **Built in public:** every installer is built by this repository's [GitHub Actions workflow](.github/workflows/app.yml), and GitHub keeps a signed record of it. With the [GitHub CLI](https://cli.github.com): `gh attestation verify DeviceTally_aarch64.app.tar.gz --repo bipul0525/devicetally` (any installer from 2.4.1 on).
- **Checksums:** `app-checksums.txt` on each release lists the sha256 of every installer, signed with [cosign](https://github.com/sigstore/cosign) (`.sig`, `.pem`). The one-line installers compare their download with it and install nothing when it differs; the Homebrew cask carries the checksum of each Mac archive.
- **Updates:** the app checks each update against DeviceTally's own signing key before installing it.
- **What it uses on your computer:** listed with reasons at first run and in **Settings → Permissions** ([the list](#faq)). No Accessibility, no Screen Recording, no control of other apps.

### Remove it completely

1. In DeviceTally: **Settings → Permissions → Open at login** off (this removes its login item).
2. In a terminal: `devicetally uninstall`. It removes the hooks from Claude Code's settings (a backup is saved next to them), the tracker and its data in `~/.devicetally`.
3. Quit DeviceTally and move it to the Bin. With Homebrew: `brew uninstall --cask --zap bipul0525/devicetally/devicetally`.
4. macOS, what is left: `~/Library/Application Support/dev.devicetally.app` (the app's settings). Windows: uninstall from **Settings → Apps**. Linux: remove the `.AppImage` or the package.

### If the menu-bar icon doesn't show (macOS)

The app is running but its icon can be hidden: behind the notch when the menu bar is full (quit or hide another item), or switched off in **System Settings → Menu Bar**. You can also open DeviceTally from Launchpad or Spotlight: its window opens, and **Menu bar** in the sidebar says which items it shows.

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

With the app installed, the same commands are there too: `devicetally` is put on your PATH. Two of them talk to the app: `devicetally notify "<text>"` shows a notice where the app's others show, and `devicetally shell-hook on` makes zsh do that for every command that ran long (see [Answer without switching windows](#answer-without-switching-windows)).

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
4. Check the app is running and tell me its version (shown in the app's sidebar, beside its name).
5. Then tell me the next step in the app, without doing it for me:
   - one computer: "Just this computer" (no account, no server),
   - several computers: "Set up DeviceTally" on the first (needs my Cloudflare account and a token
     I create), "Join with a code" on the others (from Devices → Add device on the first).
Don't create Cloudflare tokens, passwords or accounts for me, and don't change any other settings.
```

## Did the tests really run? Proof of done for Claude Code

An agent says "All done" and you find out later that it wasn't. DeviceTally reads the session's own transcript on your computer when a task ends and tells you what backs the claim:

| The notice says | It means |
|---|---|
| **tests passed** (green check) | A test command ran after the last edit, and passed. |
| **tests failed** (amber mark) | The last test run after the edits failed, and the agent still stopped. |
| **tests ran before 3 more edits** (amber mark) | Tests passed, then the agent changed files again and did not run them again. |
| *nothing about tests* | No test command ran in this task. |

You see it on the notification, on the agent's card (with how many files are **not committed**), and in the recap. No model call, nothing uploaded.

- **While you were away:** when you come back to your computer, one card lists every agent that finished or needs you, what it changed, whether its tests passed, and its last sentence.
- **Stuck agents:** a card and an alert when an agent keeps failing the same command, reads the same file in a loop or goes silent.
- **Two agents, one file:** a warning when two sessions are editing the same file.
- **Agents:** a card for each running agent shows the tool it is using right now and on what, the files it changed, how full its context window is, and the subagents and skills it used. Below, today is drawn as one lane per project: working, waiting for you, done.
- **What got done today:** "4 tasks changed files · 2 to check". The tasks that changed files are listed with what the tests say, the files and lines, what is not committed and how long each took, the ones to check first. Tasks that only answered are folded under them.
- **Context:** what your agents load before you type, per project: CLAUDE.md and rules by size, skills, subagents, commands, MCP servers and hooks, with an estimate of the tokens this adds to every session.
- **Your week:** the hours your agents worked against the time they waited for you, per day and per project, and the same list of what got done for seven days.

<table><tr>
<td><img src="docs/assets/agents-dark.png" alt="Agents screen: a card per running Claude Code agent with its current tool, tool mix, files changed, context-window use and test results; today as lanes per project; the tasks done today that changed files, each with what the tests say"></td>
<td><img src="docs/assets/week-dark.png" alt="Your week: hours your AI agents worked and time they waited for you, per day and per project, and the tasks that changed files with their test results"></td>
</tr><tr>
<td><img src="docs/assets/context-dark.png" alt="Context: tokens loaded into every Claude Code session by CLAUDE.md, skills, subagents, MCP servers and hooks"></td>
<td><img src="docs/assets/alerts-dark.png" alt="Alerts: Claude Code notifications to Telegram, ntfy, Slack, Discord and webhooks, per project, with quiet hours"></td>
</tr></table>


In a terminal: `devicetally agents --detail`. Full status is for Claude Code; Codex gets "done".

## Is Claude Code getting worse? Quality signals from your own sessions

"Is it me, or did the model get worse?" The **Quality** screen answers this from your own transcripts, counted on your computer. It tracks six signals a day: tool errors, reads per edit, interrupts, tool calls per prompt, output per reply and compactions. The days Claude Code changed version are marked. The headline says how many signals read better or worse this week than in the two weeks before ("3 better, 1 worse"), with the worst one in numbers, and each signal that has a worse direction (more errors, more stops, less reading before an edit) says so beside its change. These are signals, not proof, and nothing on this screen is uploaded. In a terminal: `devicetally drift`.

<p align="center"><img src="docs/assets/quality-dark.png" alt="Quality screen: six small trend charts of Claude Code signals from your own sessions, with version changes marked, each change read as better or worse, and the week's verdict as the headline" width="100%"></p>

## Answer without switching windows

<p align="center"><img src="docs/assets/agent-states.png" alt="The four agent states in the DeviceTally menu-bar icon: Tally the sheep when idle, a turning ring while Claude Code works, an exclamation mark when it needs you, a check when it is done" width="760"></p>


The menu-bar icon (the tray icon on Windows and Linux) turns while an agent works, shows **!** when it needs you and a **check** when it's done. When nothing runs, the icon is Tally the sheep.

- **Notifications from the notch** (Mac with a notch): done, needs you and permission prompts grow out of the notch and go back into it. Rest the pointer on the notch to see every agent, one row each, with its own Go, and a × that takes it off the list until it has something new. Elsewhere they show as a card at the top of the screen. They show over full-screen apps.
- **Go to the agent:** every notice about an agent has a **Go** button that brings that session's own window to the front: the editor window with that project (VS Code, Cursor, Antigravity, Windsurf, Zed, JetBrains and others), or the terminal app it runs in. With several projects open, you land in the right one. macOS for now; a terminal comes forward as an app, not yet the exact tab. To follow an app to its full-screen Space, macOS needs **System Settings → Desktop & Dock → Mission Control → "When switching to an application, switch to a Space with open windows for the application"** turned on (it is by default); DeviceTally tells you if it is off.
- **Quiet unless needed:** a notice appears when an agent is done, needs you, looks stuck or asks for a permission (and for a plan limit, a nearly full disk or an update, if you leave those on). Nothing else pops up. Each kind can be turned off, per project, with quiet hours, and notices can sit at the top right instead of the notch. Each notice says what it is about (Done, Needs you, Stuck, Same file, Plan limit…), and a press on it goes to its agent, never to DeviceTally's own window.
- **Long commands too** (opt-in, zsh): a notice when a build, a test run or a deploy that ran 30 seconds or more finishes, with whether it failed. Not while its terminal is the app in front (macOS), not for a command you stopped, and not for editors, pagers or agents. Turn it on in **Alerts → Long commands**, or `devicetally shell-hook on`. From any script: `devicetally notify "Backup finished"`, or `make build; devicetally notify --status $? "make build"`. These stay on your computer.
- **Approve here** (opt-in): a permission prompt shows as a card with **Allow** and **Deny** over whatever you're in, with the whole command on up to four lines. **Go** hands the prompt back to its own window and brings that forward, when you want to read what led to it. Notices that arrive while a prompt waits are kept: the prompt shows how many (+2), and the newest shows once you have answered.
- **Tell it what to do next, from Telegram** (opt-in): reply to a message about an agent and it goes on with your reply as its next instruction. "Carry on", "Run the tests" and "Commit this" are buttons, its questions come with their options, and `/agents` lists what is open. 👀 means your reply was read, 👍 that the agent has it; one that is still working gets it when it stops. Only the chat you set up is listened to, and anyone in that chat can do this, so keep it to people you trust. Claude Code still asks its permissions. Needs Claude Code 2.1.287 or newer, and DeviceTally open on that computer.
- **… or from DeviceTally:** the Agents screen lists the agents that have stopped, with a line to type the next step in. In a terminal: `devicetally tell <project> "…"`.
- **Approve from the phone** (opt-in): while you're away (5 minutes without touching the computer, or a locked screen), the prompt goes to Telegram or ntfy with Allow and Deny, for up to half a day. In Telegram you can type instead: it is denied, and the agent is told what you wrote. The request follows you: leave your desk and it moves from the card to your phone; come back and it is asked at the computer again. Two agents asking at once each get their own answer.
- **Alerts on your phone:** done, needs you, stuck and plan-limit alerts to Telegram, ntfy, Slack, Discord or any webhook, per project, with quiet hours, only while you're away (what came in the minutes just after you left is sent too).
- **Fewer permission prompts:** **Interruptions** lists which permission prompts keep coming back, by rule and by project. One click always allows the safe ones by adding the rule to your Claude Code settings, and you can undo it. Rules that would let an agent run any code (`python3 *`, `node *`, `curl *`, `rm *`…) are marked as risky and are never offered as one click. In a terminal: `devicetally permissions`.

## Usage and plan limits

- **Today, against your usual day:** the Usage screen opens on today's tokens beside what a day usually comes to (the middle one of the days you used it in the last 30), and on one line about your plan limits. Below: the period you choose, with the usual day drawn across the trend, the busiest day and the days you used it; then where it went, by project (with what your agents finished there, for today and 7 days), model, tool and computer.
- **Tokens** by tool, model and project for Claude Code (input, output, cache, thinking), with the API-equivalent cost per model once connected to a server (it matches [ccusage](https://github.com/ryoppippi/ccusage); a model newer than the server's price list is priced as the nearest known version of it, and a cost that leaves a model out says "≥"), plus token totals for Codex, OpenCode and Kimi (via [tokscale](https://github.com/junhoyeo/tokscale)). It reads the transcripts Claude Code already wrote, so your history is there on day one. In a terminal: `devicetally usage`.
- **Plan limits with a forecast:** DeviceTally takes the **5-hour and weekly limits** straight from Claude Code's statusline. Each limit is drawn as a bar with a marker for an even pace, and says when you'll run out at the pace so far, or that you're on pace to last until it resets. An alert can warn you before you hit the limit. It works with Claude Pro and Max plans. Turn it on from the Usage screen ("Read plan limits"), in Alerts, or with `devicetally statusline on`; your own statusline keeps showing.

<p align="center"><img src="docs/assets/overview-dark.png" alt="Claude Code usage: today's tokens against a usual day, 5-hour and weekly plan limits with when they run out, the last 30 days as a trend with the usual day drawn across, when you code as an hour grid, and where it went by project, model and tool" width="100%"><br>
<sub>The Usage screen, with sample data.</sub></p>

## More than one computer

Everything above works on one computer with no server. If you use several, DeviceTally can put them in one view: usage per computer, which ones are online, and one place to manage them. Your data goes to **your own** server (a free Cloudflare account, or Docker anywhere), filtered and redacted on each computer first.

Open DeviceTally (Settings, if you started with "Just this computer") and choose:

- **Set up DeviceTally**, on your first computer. The app walks you through it:
  1. Create a free [Cloudflare account](https://dash.cloudflare.com/sign-up) if you don't have one.
  2. Click **Open Cloudflare's token page**. The right permissions are already filled in: click **Continue to summary**, **Create Token**, **Copy**, and paste the token into the app. It's used once and never stored. (If the page doesn't open, use **Copy link** and paste it into the browser where you're signed in to Cloudflare.)
  3. The app creates your private server and shows its progress.
  4. Choose your admin email and password. This computer is connected, and its history uploads.
- **Join with a code**, on each other computer. On your first computer, go to **Devices → Add device** and copy the message it shows (server address plus a 6-letter code, valid 15 minutes). Enter both on the new computer. The same screen also shows a one-line terminal command, for computers without the app.
- **Sign in as admin**, to manage DeviceTally from another computer too.

<p align="center"><img src="docs/assets/devices-dark.png" alt="Devices: how many computers are on the newest version and why the others are not yet, then the status of every computer, its disk, usage and check-ins" width="100%"></p>

Running your own server without Cloudflare? See [Can I run the server without Cloudflare?](#faq) and the [self-hosting guide](docs/self-hosting.md). Managing other people's computers (allowed projects, the audit log, prompt collection, locking)? See the [admin guide](docs/admin.md).

**Updates:** a new version installs itself when DeviceTally isn't in use, then tells you. To be asked first (a card with **Update now** / **Later**): on a computer of your own without a server, turn **Update automatically** off in Settings; on a server the admin chooses "ask the user", for everyone or per computer, and each of those computers then has the switch.

**One version on every computer:** the admin's app keeps the computers of its server level. One that reports an older version is asked to update at its next check-in (within 5 minutes when it is on, when it is next on otherwise), unless you set it to "ask the user". **Devices** opens on how many are on the newest version and, for each one that is not, why.

## Extras

Off the main path, and each can be turned off in Settings. What DeviceTally costs is measured, not promised (an Apple-silicon MacBook, 2.5.0, window closed; the log is in [docs/dev/ENERGY.md](docs/dev/ENERGY.md)): with the display off, about 0.5% of one CPU core; with the display on and a live item such as the network speed in the menu bar, about 2% and 26 MB, nearly all of it macOS redrawing that item every 2 seconds. On battery the menu bar is refreshed every 5 seconds instead, which measured 0.7%. With only the agent status in the menu bar there is nothing to redraw, and "Agent alerts only" turns the sampling off. **Settings** shows the live numbers.

<p align="center"><img src="docs/assets/panels.png" alt="DeviceTally menu-bar panels: Agents with what each one is doing, everything at once with plan limits, Network with connection checks, CPU with top processes, Battery with health" width="100%"></p>

- **System monitor:** CPU, temperature, memory, network, disk and battery, each as its own menu-bar item with its own panel, like [Stats](https://github.com/exelban/stats), or combined into one item. The System screen starts with what is straining the computer right now, if anything.
- **A menu bar you design:** every item's label, layout, size, colour and spacing, 12 fonts, a battery with the percentage inside, a digital or analog clock.
- **Network:** upload and download as a mirrored chart, connection checks with latency and jitter, public IP, and the apps using the network right now.
- **Storage:** how much can be freed safely, with one **Free** button that shows the list before moving anything to the Bin; what Ollama models, Hugging Face, Xcode, npm, Cargo and other caches use. It scans by itself when you open it (again when the last scan is a day old), and the Disk panel in the menu bar says what the last scan could free. In a terminal: `devicetally storage`.
- **Sessions:** where the active time went by project, a usual session, the longest and the one that took the most tokens; sorted by newest, longest or most tokens.

<table><tr>
<td><img src="docs/assets/storage-dark.png" alt="Storage: disk ring, how much can be freed safely, AI models and developer caches with sizes and actions"></td>
<td><img src="docs/assets/menubar-settings-dark.png" alt="Menu bar settings: separate or combined items, text size, typeface"></td>
</tr></table>

## How it compares

| | DeviceTally | ccusage | Claude Code Usage Monitor | Claude Code's own agent view |
|---|---|---|---|---|
| **Proof of done** (tests after the last edit, uncommitted files) | ✅ | — | — | — |
| **Quality signals over time**, with version changes marked | ✅ | — | — | — |
| Stuck-agent and same-file alerts | ✅ | — | — | — |
| Agent status: working / needs you / done | ✅ | — | — | ✅ |
| Approve a permission prompt without the terminal | ✅ card, Telegram, ntfy | — | — | not checked |
| Tell a stopped agent what to do next without its window | ✅ app, terminal, Telegram | — | — | not checked |
| Alerts to Telegram, ntfy, Slack, Discord, webhooks | ✅ | — | — | phone push, Telegram |
| Allow safe permission prompts in one click | ✅ | — | — | — |
| Claude Code tokens and cost | ✅ | ✅ | ✅ | ✅ `/usage` |
| Plan limits (5-hour and weekly) with a forecast | ✅ | ✅ (blocks) | ✅ | limits in `/usage` |
| History across several computers | ✅ (your own server) | — | — | — |
| Codex, OpenCode, Kimi usage | ✅ | partly | — | — |
| Menu bar / tray app, and a terminal view | ✅ both | terminal | terminal | in Claude Code |
| macOS, Windows and Linux | ✅ | ✅ | ✅ | ✅ |
| Your data stays yours | ✅ (local, or your server) | ✅ (local) | ✅ (local) | Anthropic account |

Read from each project's own pages in December 2026, not tested side by side; tell us if a cell is wrong. If you want a quick terminal report of one machine's spend, [ccusage](https://github.com/ryoppippi/ccusage) is great, and [Claude Code Usage Monitor](https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor) is a good live view of your limits. If you want to see which agent is waiting on you, Claude Code now shows that itself. DeviceTally is for the part after the agent stops: **what "done" really did**, and **your own record of whether the model changed**.

## How it works

<p align="center"><img src="docs/assets/how-it-works.svg" alt="Each computer's tracker sends usage to your own Cloudflare Worker and D1 database; the menu-bar app shows it" width="860"></p>

- **A small tracker on each computer.** Claude Code hooks only write a line locally (about 1 ms), so Claude Code never slows down. Proof of done, stuck agents and Quality are read from Claude Code's own transcripts, on your computer. With "Just this computer" that is all: nothing is sent anywhere.
- **Your own server, if you want several computers in one view.** A Cloudflare Worker with a D1 database in **your** free Cloudflare account. The app creates it for you in about 3 minutes, with no terminal needed. Or run the same server with Docker on a VPS, a home server, Railway or Fly.io ([guide](docs/self-hosting.md)). Nobody else holds your data.
- **Filtered on your computer first.** Only accounts you approve are tracked, secrets are redacted, and prompt text is only collected if you turn it on.

## Updates

- **App:** updates itself (**Settings → App → Check for updates**), verified with DeviceTally's signing key before installing.
- **Server:** has its own version and changes rarely. When an app update needs a newer server, the app shows **Update server**.
- **Tracker:** updates itself at most once a day. On a Mac it takes the signed tracker from inside the release's app and accepts it only with DeviceTally's signature (so macOS keeps its folder permissions across versions); elsewhere, and for a release without one, the release's binary, checksum-verified. On a Mac joined to a server where DeviceTally opens at login, the tracker also opens the app again if an update closed it.

## FAQ

<details><summary><b>Is it free?</b></summary>

Yes. DeviceTally is MIT-licensed. On one computer it needs no account and no server. For several computers it runs on Cloudflare's free plan (or your own server). One person with 3 to 5 busy computers uses a few thousand requests a day (the limit is 100,000) and about 12,000 database writes (the limit is 100,000).
</details>

<details><summary><b>How do I know Claude Code really ran the tests before saying "done"?</b></summary>

DeviceTally reads the session's transcript on your computer when a task ends. The "done" notice and the agent's card say **tests passed** (a test command ran after the last edit and passed), **tests failed**, or **tests ran before N more edits** (they passed, then the agent changed files again). It also shows how many files are not committed. It reports what happened; it does not judge the code.
</details>

<details><summary><b>Why does macOS say it can't verify DeviceTally, or that it is damaged?</b></summary>

It isn't damaged. DeviceTally is not notarized by Apple, and macOS refuses any such app that was downloaded in a browser. Install with the one-line command or Homebrew (see [Install](#install)) and the message doesn't appear, or run `xattr -dr com.apple.quarantine /Applications/DeviceTally.app` once.
</details>

<details><summary><b>What does DeviceTally ask for on a Mac?</b></summary>

First run ends with one screen that lists everything and why; each can be skipped and changed later in **Settings → Permissions**.

| What | Why | When |
|---|---|---|
| Claude Code hooks (in Claude Code's own settings) | To know when an agent starts, needs you or finishes. Each only writes a line on your computer. | Added at set-up; `devicetally uninstall` removes them |
| The folder your projects are in | Only if it is Desktop, Documents or Downloads, which macOS guards: to see what is uncommitted, what agents load, and to bring the right window forward with Go | When you press Allow. macOS remembers it across updates from 2.5 on (the Mac app is signed with DeviceTally's own certificate; before that every update was a new app to macOS). It asks once more after the update to 2.5 |
| Mission Control: "When switching to an application, switch to a Space with open windows…" | So Go can take you to a full-screen editor. On by default in macOS | Only if it is off |
| Open at login | So alerts work after a restart | Your choice at first run |
| Full Disk Access | Optional, only for Storage, to measure folders macOS guards | Only if you open it from Storage or Permissions |

It does not ask for Accessibility, Screen Recording or control of other apps.
</details>

<details><summary><b>How long does an agent wait for my answer on the phone?</b></summary>

With **Permissions, from the phone** on, a permission prompt goes to Telegram or ntfy while you're away (5 minutes without touching the computer, or a locked screen), also one that was asked before you left, and stays open there for up to half a day. The agent's own window asks at the same time: the first answer counts, and the phone message says how it ended. Nothing is ever allowed by itself.
</details>

<details><summary><b>Can I tell Claude Code what to do next from my phone?</b></summary>

Yes, with Telegram. In the DeviceTally app open **Alerts**:

1. **Telegram → Set up:** make a bot with [@BotFather](https://t.me/BotFather) and paste its token. Add the bot to a group (or write to it), then press **Find chat**.
2. Turn on **What to do next, from Telegram**, and press **Test**: reply to the test message, and DeviceTally answers in the chat.

From then on, reply to any message about an agent. It goes on with your reply as its next instruction: 👀 says it was read, 👍 a few seconds later that the agent has it. While it still works, your reply waits until it stops. `/agents` lists the open agents. Use one bot per computer. The computer has to be awake with DeviceTally open; agents that stopped before you turned this on don't listen yet.

**Who can do this:** anyone in that chat, and nobody outside it. They also read what the agent said last. Those messages go straight from your computer to Telegram, never to a DeviceTally server, with keys, tokens and passwords taken out first. Every instruction taken from the chat is noted in this computer's log (**About me**).
</details>

<details><summary><b>How do I see my Claude Code usage and cost?</b></summary>

Install DeviceTally (app or terminal only, see [Install](#install)). It reads Claude Code's own transcripts on each computer, so the history you already have shows up: tokens per day, model, project and computer, and the API-equivalent cost per model (connected to a server). In a terminal: `devicetally usage`. Codex, OpenCode and Kimi are counted too.
</details>

<details><summary><b>Is it a ccusage alternative?</b></summary>

It counts the same way (cost per model matches ccusage) and adds what a usage report can't: **whether a finished task's tests really ran**, **quality signals over time**, alerts when an agent is stuck or needs you, and every computer in one view. For one machine and a quick report, ccusage is great; DeviceTally's `devicetally usage` gives a similar terminal report.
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

Yes. Every running agent gets a card with its current tool, files changed, context use and test results. A warning appears when one looks stuck or when two agents edit the same file. Each notice has a **Go** button that brings that agent's own window to the front (macOS). When you come back, **While you were away** sums up what happened.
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
devicetally update [--rollback]     install the latest tracker (verified), or undo it
                                    (--plain on a Mac: the build without DeviceTally's signature)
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

**Check that an update comes back (macOS):** `app/scripts/update-check.sh <DeviceTally.app>` starts a copy of an app the way a login does, in a home folder of its own, asks it to update to the newest release and says whether DeviceTally is running afterwards. Run it before a release that touches updating or the restart: an app opened by hand comes back from an update even when one opened at login does not (2.6 and older), so trying an update by hand proves nothing. The script's first lines say how to build your working folder for it.

**Look at a screen while changing it:** `cd app && npm run build && node scripts/shots.mjs shots usage notice-ask-long` takes pictures of the built pages with sample data, in headless Chrome, without running the app (the names are in `app/scripts/shots.mjs`: every tab, every menu-bar panel and the notices; `H=700` takes only the top of a screen, and it prints what a page asked for that has no sample; `SERVE=1 node scripts/shots.mjs` only serves them for a real browser). The Usage picture in this README is made that way.

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [CHANGELOG.md](CHANGELOG.md). Design notes are in [docs/dev](docs/dev).

## Credits

[ccusage](https://github.com/ryoppippi/ccusage) (cost reference), [tokscale](https://github.com/junhoyeo/tokscale) (other tools), [ClearDisk](https://github.com/bysiber/cleardisk) (cache locations), [Simple Icons](https://simpleicons.org) and [LobeHub Icons](https://github.com/lobehub/lobe-icons) (brand marks), [Tauri](https://tauri.app), [Hono](https://hono.dev).

## License

MIT. DeviceTally is an independent project and is not affiliated with Anthropic, OpenAI or Cloudflare.
