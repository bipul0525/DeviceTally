# Changelog

## Server 1.1.3

- **A day with many agents no longer uses up the free database.** For every upload the server read a session on to its end to work out active time; with subagents, whose replies arrive late, that was thousands of rows each time, and on 25 Dec 2026 it used up Cloudflare's 5 million free reads in six hours (the server then answers `db_limit` until 00:00 UTC, and computers keep their data and send it later). It now reads only what is within five minutes of the new events: about 100 rows where it read 26,000. Update your server with `npm run update` in `worker/`.

## 2.7.1

- **Syncing no longer stalls on a busy Mac.** The tracker's 5-minute background check-in ran in macOS's lowest priority class. With many agents at work it got no processor time at all, sat for minutes holding the sync lock, and the syncs that Claude Code starts found it taken: usage reached the server late and the computer could look offline. The check-in now runs at a low but ordinary priority (about a second to start at a load where it took over six minutes), and an existing install is switched over the next time Claude Code starts a sync (a computer whose hooks are locked: after its next lock or unlock).

## 2.7.0

Tell your agents what to do next, from anywhere
- **From Telegram.** Turn on **Alerts → Answer your agents → What to do next, from Telegram**. Every message about a Claude Code agent then says what it was asked, whether its tests back it up and what it said, with secrets taken out. Reply to it, and the agent goes on with your reply as its next instruction; "Carry on", "Run the tests" and "Commit this" are buttons. 👀 on your reply means it was read, 👍 that the agent has it, a few seconds later. One that is still working gets it when it stops, and a reply that can't arrive says why. `/agents` lists the open agents, and each of those can be replied to. Only the chat you set up is listened to, and anyone in that chat can do this.
- **From DeviceTally itself.** Agents has a new card, **Ready for what's next**: the agents that have stopped, what each said last, and a line to type the next step in, without going to its window. In a terminal: `devicetally tell <project> "run the linter"`.
- **An agent's questions come to Telegram too**, with their options as buttons; you can also type your own answer. A typed reply to a permission request denies it and tells the agent what to do instead.
- Nothing waits for any of this: your window asks at the same time, and the first answer counts. A stopped agent is woken by a background hook (Claude Code 2.1.287 or newer); agents that stop after you turn this on listen for it. What it is given is work to do, never an approval: Claude Code still asks its permissions.

Telegram and the other phone channels
- **A connected channel now gets something.** Setting up Telegram left every alert's phone switch off, so nothing ever arrived, and nothing said so. The first channel you set up now turns on Done and Needs you for it, and one that is connected with nothing sent to it says so, with the button that fixes it.
- **Find chat** fills in Telegram's chat ID: add the bot to your group and press it.
- **An agent that finishes just after you left** is told to your phone as well. You count as away after five minutes, and what came in those minutes was never sent. A locked screen counts at once.
- A permission request goes to the phone also when you leave after it was asked, and waits there for half a day (was 30 minutes). It is no longer told a second time by the "needs you" alert.
- Secrets are taken out of every alert, and an error from Telegram no longer shows the bot's token.

Lists you can clear
- **The notch's list** has a × on every row. A row you take off comes back when that agent needs you, finishes or starts something new. A finished one leaves by itself once you have gone to it, when its window is closed, or after an hour. With many agents the finished ones are one row with **Clear**, so the list never takes more than five rows.
- **Tasks to check** leave that list once you press **Checked** or **Go**, and by themselves once later tests in the same project have passed.

Finding your way
- **The sidebar is in groups**, with a dot beside a screen that has something to say: a disk almost full, a plan limit that will run out, computers on an older version.
- **The menu-bar mark says how many agents it stands for** when there are several ("Mark only" in Menu bar → Agent status takes the number away).
- **Alerts** is in the order it is used, on one page.
- **Late nights:** before five in the morning, today's agents and tasks keep the evening before; they used to start over at midnight.

Updates
- **An update no longer closes DeviceTally on a Mac.** Where DeviceTally opens at login, macOS ended the new version the moment the old one left: DeviceTally and its notices were gone until the next login, while the computer went on being counted and Devices went on showing the old version. Found on 25 Dec 2026, when a Mac that was asked to update never came back; the released 2.4.1 does it every time. The new version now starts apart from the old one, which macOS leaves alone.
- **A Mac that an update closed comes back by itself.** On a computer joined to a server the tracker runs every five minutes whatever the app does. It now opens DeviceTally again, in the background, when an update closed it, and when the admin asked for a newer version while it was closed. Only where DeviceTally opens at login; one that somebody quit stays closed until the admin's DeviceTally asks that computer for a newer version. Going from 2.6 or older to 2.7 can still close it once, because the old version does that restart: its tracker updates itself within a day and then opens it, or the next login does. (Not the tracker where **Automatic tracker updates** is off. One from 1.5 or older runs only when Claude Code is used there and does not say whether DeviceTally is open, so Devices cannot show that Mac as closed.) On a computer without a server, and after an update you started yourself in Settings, open DeviceTally once by hand.
- **Devices** says what happens to a Mac whose DeviceTally is closed: that its tracker opens it within five minutes, that the tracker has to update itself first, or that the new version is already installed and starts at the next login. A computer set to "ask the user" is shown as closed too: nobody is asked while DeviceTally isn't open there. **Update now** reaches a closed one too: where DeviceTally opens at login its tracker opens it, and it then updates.
- **"Update automatically" says what happens.** DeviceTally has installed new versions by itself since 1.6.3, while the switch in Settings showed off. It now shows on. On a computer without a server, turning it off makes DeviceTally ask first; on a server the admin decides ("ask the user", for everyone or per computer), and the switch says so. A computer set to "ask the user" is no longer updated without asking while its server can't be reached or answers with an error, and an update that was waiting for you to finish is dropped if the switch was turned off meanwhile.
- **"Just this computer": the window no longer opens at every login.** Without a server DeviceTally took every start for a first start and opened Settings. Now only its very first start opens the window.
- **macOS stops asking about your project folders after updates.** A tracker that updated itself took the release's plain download, which macOS treats as a new program at every version: it asked again for the Desktop or Documents folder, and held the background sync until somebody answered. On a Mac the tracker now updates itself with the signed copy from inside the release's app, taken only with DeviceTally's signature on it, and the app puts its own signed copy in place of an unsigned one when it starts. A release without a signed copy falls back to the plain download. A download that breaks off, or a server that can't fetch the file just then, is tried again an hour later and then at growing intervals; the plain download is taken only after seven failed tries, three days at the least (`devicetally update --plain` in a terminal takes it at once). The audit log says which of the two an update put in. macOS knows the signed tracker across versions and keeps its answer. Coming from 2.6 or older it can still ask twice: once when the old tracker fetches 2.7 the old way, and once when the signed one first arrives. A computer locked before 2.7 keeps the old tracker it was locked with, which undoes this once a day: press **Update lock** there (Settings → Lock this computer).

- **Notices on the notch stopped showing after a change of displays** (the sound still played). On 24 Dec 2026 the kept notice window was moved into place and shown, and macOS never put it on the screen, notice after notice, until DeviceTally was started again. Now each notice is checked a moment after it shows: if it isn't on the screen it is put there again, and if that doesn't take either, it shows in a new window. A kept window that has stopped being a floating panel becomes one again before it shows.
- **The Agents timeline says what it shows.** "Today, by project" has one row per project, busiest first, with what the row comes to at its end ("6 h 29 min ✓ 6": working time and tasks done). Work with pauses under 10 minutes is one bar instead of a run of slivers, a wait for you shows when it lasted a minute or more, and the pile of checks on the line is gone (the list of what got done is right below). The hours read "1 PM", and the right end says "now". Your week's day rows and the Agents panel in the menu bar join the same way.

## 2.6.0

Every screen was looked at with real numbers (five computers, 130 finished tasks, a disk at 99%) and changed where it showed a figure without saying what it means.

One version everywhere
- **Every computer of a server ends up on the same version, by itself.** After 2.5.1 only the admin's own Mac was on it: each computer looks for a new release at most every 3 hours, on its own clock, and one that is switched off cannot look at all. The admin's app now keeps them level: a computer that reports an older version is asked to update at its next check-in (what **Update now** in Devices does), once per version; one you set to "ask the user" is left to its user. If another computer is already on a newer version, this one looks for the release at once instead of waiting out its 3 hours.
- **Devices opens on the answer:** "2 of 5 computers are on 2.6.0", one cell per computer, and for each one that is behind its version and why: on now and updating within 5 minutes, off since when ("updates when it is next on"), couldn't update, or its user is asked. The head counts the computers that are reporting, not all that exist ("1 of 5 reporting", was "5 connected"). Computers not seen for a month or more are folded under one line, here and on Usage.

Usage and cost
- **The cost at API prices was short by every model newer than the price list.** 460M tokens in a day read "$1.48": three of the four models in use had no price and counted as free. The price list is refreshed, a model newer than the list is priced as the nearest known version of it, and where a model still has no price the cost says "≥" and names it. This is in **server 1.1.2** (Settings → Server → Update server).
- The usage panel in the menu bar reads like the Usage screen: three digits that matter ("460M", was "460.11M"), today against a usual day ("12× a usual day") instead of "↑463%" against yesterday, and only the computers that used anything in the period ("3 more with nothing today").
- Usage asks the one thing it could not answer without being told: when Claude Code's plan limits are not being read, a card says so with the switch, in place of nothing.

Agents
- **What got done, with its proof, is open on the Agents screen.** It was a folded list of everything that finished. Now: "4 tasks changed files · 2 to check", the tasks that changed files first, each with what the tests say (passed, failed, ran before 86 more edits, none run), files, lines, what is not committed and how long it took. The ones to check come first. Tasks that only answered are folded under them.
- **Your week** has the same list for seven days, counts the tasks that changed files (24, not all 129 that finished) and takes a usual task from those.
- The Agents panel in the menu bar marks a finished task whose tests need a look.

Other screens
- **Sessions** says where the active time went by project, what a usual session is, the longest, the one that took the most tokens and the fullest day; the list sorts by newest, longest or most tokens.
- **Storage** opens on its answer: it scans by itself (again when the last scan is a day old) and keeps the result, so "5.3 GB can be freed safely" is there without a press. The Disk panel in the menu bar says the same.
- **System** starts with what is straining the computer right now ("Disk almost full: 3.3 GB free", or nothing), and a full disk or memory turns its ring red.
- **Quality** says what the moves mean: "3 better, 1 worse this week", and each signal that has a worse direction says so beside its change.
- **About me:** ten saves of the same setting are one row with a count, not ten rows.

## 2.5.1

- **Usage, from a look at real numbers:** in the first weeks of use the change against the period before came out as "↑ 33221%" (there was next to nothing before); it is left out now unless the period before had at least a tenth as much. A share that is there but rounds to nothing reads "<1%" instead of "0%", and "8.0× a usual day" reads "8×".
- Install with Homebrew: newer Homebrew (7.0.21 here) refuses a cask from a tap it was not told to trust ("Refusing to load cask … from untrusted tap"). The instructions now have the step it asks for, `brew trust bipul0525/devicetally`, between the tap and the install; an older Homebrew doesn't know the command and it is skipped. Checked on Homebrew 7.0.21: with it the cask fetches 2.5.0 and its checksum matches.
- Releasing: the two Mac installers are built on GitHub's two kinds of Mac runner, one each, and a retried run puts each on the other kind. On 24 Dec 2026 (v2.5.0) both were on the Intel runner: one got a machine, the other waited 15 minutes and was cancelled, while an Apple-silicon runner was free and built it in six minutes when asked by hand. The release stayed a pre-release until then, as intended.

## 2.5.0

Usage
- **The Usage screen answers before it charts.** It opens on **today**, against what a day usually comes to for you (the middle one of the days you used it in the last 30: "2.2× a usual day", "35% of a usual day so far"), and on one line about your **plan limits** ("5-hour limit runs out about 17:40", or "Both on pace to last"). Then the period you choose, with the usual day drawn across the trend, the busiest day and how many days you used it; a year is drawn by week, with every day as a calendar. Then where it went: **projects with their share**, and for today and 7 days what your agents finished there ("5 tasks done · 3 with tests passed"); models, tools and computers as one bar each. Gone: the strip that repeated the trend's days, the "Replies" card, three small cards with two rows each.
- Counts are shortened to three digits that matter (523M, 36.3M) instead of 522.86M.

Notices
- **A press on a notice never opens DeviceTally's window.** It used to, anywhere except on a button. Now a press on a notice about an agent goes to that agent (the whole notice, like its Go button); in the notch's list, a press on a row goes to that row's agent; anywhere else a press does nothing. A notice whose details are on a screen of DeviceTally (the recap, a full disk, a plan limit, a computer that stopped reporting, a failed update) has its own **Open** button.
- **The notch stays quiet when there is nothing to say:** resting the pointer on it no longer opens an empty "No agents running" list.
- **A notice for any command, not only for agents.** `devicetally notify "Backup finished"` shows a notice where the app's others show; with `--status $?` it says finished or failed. And zsh can tell you about every **long command**: turn on **Alerts → Long commands** (or `devicetally shell-hook on`) and a build, a test run or a deploy that ran 30 seconds or more gets a notice when it ends. Not while its terminal is the app in front (macOS), not for a command you stopped, not for editors, pagers and agents. It is one marked line in `~/.zshrc`, which `devicetally shell-hook off` and `devicetally uninstall` take out. These notices stay on your computer.
- **A permission prompt you can read.** The card shows the whole command, on up to four lines, instead of one cut line. Its new **Go** hands the prompt back to its own window and brings that forward.
- **Nothing is lost behind a permission prompt.** Notices that arrived while a prompt waited for Allow or Deny were dropped. They are kept now: the prompt shows how many wait (+2) and the newest shows once you have answered.
- **Each notice says what it is about.** The label beside the notch read "DeviceTally" for everything but done, needs you and working. It now says Stuck, Same file, Plan limit, Long task, Disk, Computer, Today, Finished or Failed, with a red ✕ for a command that failed.
- **More than four agents:** the list on the notch says how many more there are, with **Open**.
- **The notch opens after a rest you choose:** short, usual or long, or never (Alerts). The usual rest is a little longer than before (0.3 s, was 0.18 s), so reaching for the menu bar opens it less often.
- **The list on the notch works after the displays change.** Its strip was placed once at start: started with the lid closed, or after a monitor became the main display, resting on the notch did nothing until DeviceTally was started again.
- On the MacBook Pro with the hardware Dynamic Island, DeviceTally draws nothing at the island and shows its notices at the top right. (Worked out from the island's size; not checked on that Mac.)
- Quiet hours now also hold the notices that are not about an agent: a nearly full disk, a computer whose tracking changed, a new version. They come when quiet hours end.

macOS
- **macOS keeps your permission answers across updates.** The Mac app is now signed with DeviceTally's own certificate, so macOS knows it as the same app after an update. Until now every update was a new app to macOS, and it asked for your Desktop or Documents folder again each time (and Go waited on that question). It asks **once more** after this update. This is not Apple's paid signature: the "Apple could not verify" notes in the README still apply to a copy downloaded in a browser.
- DeviceTally's notices are always its own (the island, or the card). Apple's notification system used to be asked first and always refused an app without Apple's signature; with the new certificate it might have said yes, put up its own question, and turned every notice into a plain banner without Go or Allow and Deny. It is not asked any more.

Lighter
- **Lighter while the display is off.** The menu bar was redrawn and the system read every 2 seconds day and night; with the display asleep that now happens every 10 seconds (an agent that finishes or needs you is still noticed, and your phone still hears of it). Found in a checkup of a 25-hour run: 1.9% of one CPU core on average, the same with the display off, which it was for 17 of those hours.
- **Lighter on battery.** With the display on, most of what DeviceTally costs is not its own work: every new picture for a menu-bar item costs about 25 ms in macOS (it redraws the item for its other menu bars and hands it to the menu bar's own process), and a live network, CPU or clock item has a new picture at every refresh. At a refresh every 2 seconds that is about 2% of one CPU core, measured on 2.4.1 and again on 2.5 (window closed, agent status and network in the menu bar). On battery the menu bar is now refreshed every 5 seconds, which measured 0.7% against 1.8% at 2 seconds, one after the other on the same Mac; on the charger it stays at 2. An agent that finishes or needs you is noticed within the same time. With only the agent status in the menu bar there is no such cost.
- Free disk space is asked for every two minutes instead of every 30 seconds, and the disk's size once: macOS works out what it could free each time it is asked, about 70 ms of work, which was most of what DeviceTally did while nothing was happening (73 of 85 ms in a 20-second profile with the display off).
- A menu-bar item is told its tooltip and whether it shows only when they change, not every 2 seconds.

Releasing
- **Releases can no longer be half-published.** A release starts as a pre-release and becomes "the latest" only after every installer and the update file are confirmed on it. Until then the installers and the in-app updater keep getting the release before. (On 22 Dec 2026 GitHub had no Apple-silicon Mac runner for two hours; 2.4.1 was "the latest" without its Apple-silicon files until it was marked a pre-release by hand.)
- The Mac installers, and CI's Mac job, are built on GitHub's Intel Mac runner, which is not short of machines; a hand-run workflow can rebuild a release's Mac installers on any runner.
- A release whose Mac app is not signed with DeviceTally's certificate stops before the update file is written, and stays a pre-release.
- `app/scripts/shots.mjs` takes pictures of the app's pages with sample data in headless Chrome, without running the app: for looking at a screen while changing it, and for the pictures in the README.

## 2.4.1

- **Fixed: Go did nothing visible in editors DeviceTally didn't know by name** (Antigravity, Kiro, Trae and other new ones). Only the app came forward, with whichever window it had in front, so with two projects open you stayed where you were. Every app except the known terminals is now given the session's folder, so the window with that project comes to the front.
- **Fixed: Go did nothing at all after an install or an update** when the project is in Desktop, Documents or Downloads. macOS asks once whether DeviceTally may use that folder, the question can sit behind a full-screen app, and Go waited for the answer. Go no longer waits: the app comes forward at once, a card says macOS is asking, and the right window follows when you allow it.
- **Go says so when macOS won't change screens.** With Mission Control's "When switching to an application, switch to a Space with open windows for the application" turned off, macOS makes the editor the active app but stays on the full-screen Space you are in, whoever asks. Go now notices that the window did not appear and shows a card naming the setting; a click opens Desktop & Dock.
- **Fixed: a notice could carry the wrong project name.** A session was named after the folder the agent was in when DeviceTally first heard of it. Started in a subfolder, or picked up again after the agent had moved into one, it showed as "src", "app" or "reports", not as its project; a permission card always used the folder of that one command. A session is now named after the repository its start folder is in (read from its own transcript, so a later `cd` can't change it), an agent's worktree after the repository it belongs to, and the permission card and phone message use the same name. Two projects whose folders have the same name are shown with the folder they are in ("client-a/web").
- **Go asks for the project's folder** when it doesn't know which editor window has the session, not for the subfolder it started in (which opened a new window).
- **Several projects at once: the notch lists every agent.** Resting the pointer on the notch used to show one agent only, so with two or three projects it could name a different one from the one you meant. It now shows a row per agent (the ones that need you first, then working, then finished), each with its project, its prompt and its own **Go**.
- **Go finds the window that has the session.** A session started in a subfolder of the project your editor window shows used to open a new window for the subfolder. Go now asks for the folder that window has open (read from the list Claude Code's editor extension keeps).
- The sample notices in Alerts are named after the project their Go button goes to.
- **Fixed: every notification left a hidden window behind.** Each notice, and each rest of the pointer on the notch, made a new window that macOS never gave back (12 of them after a morning; about 1.3 MB each, and they kept the app busier: 9 wake-ups a second against under 1). One window is now kept and shown again, which also opens faster. Since the notch notifications of 2.3.0.
- **The installers check their download.** Each release now has `app-checksums.txt` (the sha256 of every installer, signed). The one-line installers compare what they downloaded with it and install nothing when it differs; the Homebrew cask names one version and the checksum of each Mac archive, written by the release.
- **Builds you can verify:** `gh attestation verify <file> --repo bipul0525/devicetally` shows an installer was built by this repository's public workflow.
- **First run shows what DeviceTally is for:** after the permissions screen, two sample notices: a "done" backed by its tests, and one that isn't. Then you land on Agents, not Settings.
- The release page leads with the one-command installs and says what is new in the changelog's words. README: how to remove DeviceTally completely, what to do when the menu-bar icon is hidden, and its measured footprint (the "about 0% CPU" claim was for the lightest mode only and is gone).
- **A calmer look.** Charts are a line over a flat, light fill (no gradients); bars, rings and ranked rows are neutral ink until a number matters (amber over 75%, red over 90%); chips carry a small dot instead of a tinted background; the storage trend is drawn over the range it moved in, so a change of a few GB shows. In the notch, the small buttons and the time share one spot: the time when the pointer is away, the buttons when it is on the notice. New picture of the four menu-bar states.
- **Permissions, asked for with their reasons.** First run ends with one screen listing everything DeviceTally uses on the computer and why: the Claude Code hooks it added, the folder your projects are in (only if it is Desktop, Documents or Downloads, which macOS guards), Mission Control's switch that lets Go reach a full-screen app, opening at login, and Full Disk Access (optional, Storage only). Each has its button; nothing is asked of macOS before you press it, and any can be skipped. The same list is in **Settings → Permissions**, with the state of each and the way to System Settings when something was refused.
- "Open at login" is now a visible choice at first run (on unless you turn it off), not switched on silently.
- From a review of this release before it went out: a notice can no longer be lost when the kept notification window was made for another place (it is shown in that window, loaded for the new place); the notch hover only opens where its rows are drawn; a slow start of the editor is no longer reported as a question from macOS (the card comes only when the folder is still waiting three seconds on); the installers stop when a release from 2.4.1 on has no checksum list or it can't be fetched, instead of installing unchecked; alert rules are kept under a project's plain name; "Open at login" is on as soon as set-up finishes, also when the window is closed at the permissions step; two hooks of one session running at once no longer share a temporary file (their writes could mix and the session's record was made anew without its prompt).
- For developers: CI now compiles the app's Rust code (with its tests) on Windows and Linux on every push. Until now only a release build did, and a macOS-only function used in shared code would have stopped this release's Windows and Linux installers.
- For support: `DEVICETALLY_JUMP_SELFTEST=1` (with `DEVICETALLY_NOTCH_DEBUG=1`) runs the Go action by itself 8 s after start and prints what happened.

## 2.4.0

See the proof, go to the agent, and a permission prompt that follows you

- **Go to the agent:** every notification about an agent (done, needs you, stuck, two agents in one file, and the notch's hover) has a **Go** button that brings that session's own window to the front: the editor window with that project, or the terminal app it runs in. macOS. If DeviceTally doesn't know yet where the session runs, it opens Agents.
- **A "done" that isn't backed is not green:** when the tests failed, or ran before later edits, the notice shows an amber mark and says "Tests failed" or "Tests stale".
- **A permission prompt follows you.** With Approve here and Approve from the phone both on, a prompt that came while you were at your desk moves to your phone when you leave (5 minutes without touching the computer). Back at the computer, the phone's request ends, its message says so, and you are asked there.
- **The phone has 30 minutes to answer, not 2.** The agent was already waiting for you; only the phone gave up early. (The hook's time limit in Claude Code's settings is brought up to date by itself within a day; until then the old 2 minutes apply.)
- **The card stays as long as the prompt waits,** not 2 minutes.
- **Fixed: two agents asking on Telegram at the same time** could lose each other's answer (Telegram gives a bot's button presses to one reader at a time). One request now reads for all on that computer and each gets its own answer. A press for another computer's request (same bot) is left for it. An old button says "This request is over".
- **Fixed: answered in the terminal, the phone still showed Allow and Deny.** The message now says it was answered at the computer.
- **Fixed: the battery in the menu bar showed no charging mark while plugged in** when macOS was holding the charge (a charge limit, optimised charging, or a weak charger). The bolt now means "on the charger", as in macOS's own battery item.
- **First run:** "Just this computer" is the recommended choice (no account, no server); several computers can be added any time.
- **Homebrew:** `brew tap bipul0525/devicetally https://github.com/bipul0525/devicetally`, then `brew install --cask bipul0525/devicetally/devicetally`.
- README and site: what DeviceTally is for, in one sentence: "Your agent says done. See the proof." Managing other people's computers moved to `docs/admin.md`.

## 2.3.0

The crash fix, answers from the notch, and notifications that look at home on a Mac

- **Fixed: the app quit by itself on macOS** ("DeviceTally quit unexpectedly"), two minutes after a menu-bar panel was closed. To open over full-screen apps, the panel's window is turned into a special kind of window after it is made, and macOS threw an error when that window was destroyed. Since 2.0.0. The window now gets its original kind back just before it is destroyed. Panels still open over full-screen apps.
- **Approve here** (Alerts, off by default): a permission prompt from Claude Code shows as a card with Allow and Deny, over whatever you're in, full-screen apps too. No need to go to the terminal or the editor; answering there still works, and the card's close button hands the question back. Also `devicetally approve here on`.
- **Notifications from the notch:** on a Mac with a notch, done, needs you and permission prompts grow out of the notch as one black shape (the notch itself gets bigger, with a small bounce) and go back into it when they close. The row beside the notch has DeviceTally's icon and what kind of notice it is; the notice, with Allow and Deny for a permission prompt, sits below. Resting the pointer on the notch shows what your agents are doing; it closes the moment the pointer leaves. On a Mac without a notch, and on Windows and Linux, they show as a capsule at the top centre. They show over full-screen apps, like the menu-bar panels.
- **Notifications at the top right look like the Mac's own:** DeviceTally's icon with the state on its corner (a green check, an amber "!", a blue turning arc), the time at the top right, and a close button on the top left corner while the pointer is on it. A small button on every notification moves them between the notch and the top right; so does Alerts → Where notifications show.
- **Try a notification** (Alerts): Done, Needs you and Permission show a sample where notifications are set to show.
- **Fixed: a notification never changed once it was up**, so a second one arriving kept the first one's text. Its window was not allowed to hear the app.
- **Fixed: "Hide from the Dock" did nothing while the main window was open.** The icon now goes and comes at once.
- If macOS puts the separate menu-bar items back in an older order, DeviceTally notices and puts them in the order of the list in Settings.
- **Lighter with system items in the menu bar:** free disk space is read every 30 seconds, not every 2 (macOS works out what it could free each time). That was about half of the app's CPU use with the network speed showing.
- **Fixed: a menu-bar item without a colour of its own turned black** after its first update and could not be seen on a dark menu bar (the network speed, most often). Items follow the menu bar's light or dark look again.
- **The main window opens as a normal window on macOS**, not full screen in its own Space. The green button still makes it full screen.
- The version is shown in the sidebar. A build made with `./try` says **Local build** with its commit and time, and does not update itself.
- For developers: `./try` builds the working folder and opens it; `DEVICETALLY_POPOVER_SELFTEST=1` opens, hides and closes a panel three times and quits. `./try energy` measures what the running app costs (CPU, macOS's energy score, wake-ups) and logs it in `docs/dev/ENERGY.md`.

## 2.2.0

What happened while you were away, whether "done" is really done, and a new face.

- **While you were away:** come back to one card with every agent that finished or needs you, what it changed, whether its tests passed, and its last sentence. Across Claude Code and Codex, no model call.
- **Proof of done.** Each finished task says whether its tests ran after the last edit and passed, ran before later edits, or failed, and what is still not committed. On the agent card, in the "done" alert and in the recap.
- **Stuck agents and shared files.** A card says when an agent looks stuck (the same command failing again and again, the same file read in a loop, or no sign of life) and when two agents are editing the same file. Both can alert you like "needs you".
- **Jump to the agent:** one click brings the terminal or editor that session runs in to the front.
- **Quality** (new screen): six signals per day from your own sessions (tool errors, reads per edit, interrupts, tool calls per prompt, output per reply, compactions), with the days Claude Code changed version marked. Signals, not proof; counted and shown on this computer only. In the terminal: `devicetally drift`.
- **Plan limits with pace:** the 5-hour and the weekly limit as bars with a marker for an even pace, and "at this pace it runs out Thursday about 16:00".
- **Interruptions** (Your week): which permission prompts keep coming, with one click to always allow the safe ones in Claude Code's own settings (a backup is kept). Risky commands are marked and never offered. Only the rule is logged, never the command. In the terminal: `devicetally permissions`.
- **Daily summary** at a time you pick, on any channel.
- **Menu-bar panels rebuilt:** one idea per panel, a live value in the header, modern charts (smooth trends you can scrub, a mirrored network chart, connection checks as dots, ranked rows) and the same footer everywhere.
- **No more bar charts.** Usage, Sessions, Your week, Storage and the panels use trends, calendar strips, ribbons and ranked rows instead of columns with axes.
- **Every screen redone in the new look:** sessions, prompts, devices, settings, menu bar, storage, trust, onboarding and updates.
- **New logo: Tally the sheep.** Counting sheep is the oldest tally. The whole sheep is the menu-bar mark when nothing runs.
- Fixed: spacing and widths set in code were silently ignored since 2.0 (Preact 11 no longer adds "px").

## 2.1.0

A calmer look, a full-page window, and a view into what your agents are doing.

- **New look.** Muted colours that each mean one thing (working blue, waiting for you amber, done green), white cards on a quiet grey, a sidebar in the system's own material, hairlines instead of boxes. Every screen opens with its takeaway as a headline, then a chart.
- **Opens as a full page:** full screen in its own desktop Space on macOS, maximized on Windows and Linux. If you leave full screen, it remembers.
- **New logo:** a tally gate, four bars and a slash. It is also the menu-bar mark.
- **Agent status, redrawn.** Idle is now the DeviceTally mark (the hollow ring read as "loading"). Done is a bold check (or a badge, or a ring with a check); burst, dot and spark are gone, because a sparkle is Claude's own "working" sign. The working animations are back on by default and are now played by macOS itself: with an agent working, DeviceTally used 8.8% CPU to turn the ring in 2.0 and about 1% now.
- **What each agent is doing.** Agents shows a card per running agent: the tool it is using right now and on what, its mix of tools, files changed, how full its context window is, subagents, skills and MCP servers used. Also in the terminal: `devicetally agents --detail`.
- **Context** (new screen): what your agents load before you type: CLAUDE.md, rules and auto memory by size, skills, subagents, commands, MCP servers, hooks and plugins, per project, with an estimate of the tokens added to every session. In the terminal: `devicetally context`. Read and shown on this computer only; MCP arguments, environment and addresses are never read out.
- **System** (new screen): CPU, memory, disk and battery as rings, the last minutes as charts, top processes.
- **Alerts, rebuilt:** quiet hours on a 24-hour bar, one calm grid for where each alert goes, channels that open only when you set them up.
- **Devices as cards:** check-ins over 24 hours, a disk ring and a 30-day bar per computer.
- **Fixed: "finished" while agents were still running.** A turn that ends while background subagents work stays "working" until they report back.
- **Fixed: generated messages shown as your prompt.** A subagent's hand-back or a task notification no longer replaces the prompt in alerts and lists, and no longer restarts the task's timer.
- **Fixed: usage missing with no explanation.** When the Claude account signed in on a computer isn't approved yet, Usage now says so, with one button for the admin to approve it. (This is why a computer could show 0 tokens.)
- **Fixed: a stuck sync held up later ones.** A sync that hangs now gives up after 4 minutes; requests wait longer before timing out, and a timeout is no longer reported as "a firewall".
- A project keeps its name when the agent changes into a subfolder.
- Server 1.1.1: runs next to its database (Cloudflare Smart Placement), so screens that make several queries answer faster for admins far from it.

## 2.0.0

A calmer, lighter DeviceTally that shows instead of tells.

- **Light by construction.** With every window closed, no web view runs at all: the popover and notice cards are created when shown and closed afterwards, and updates are handled by the app itself. The agent ring is still by default (turning it is a switch in Menu bar → Agent status). Measured on a Mac: about 89 MB in all with everything on, down from 160 MB, and about 20 wake-ups a second instead of about 400. With **Agent alerts only**: 0.0–0.1% CPU and an 18 MB footprint.
- **Only what you turn on.** Settings → What DeviceTally does: Usage, System monitor, Storage and Devices each switch off completely (no timer, no sampling). **Agent alerts only** is one click, and a choice when you first set up.
- **New window:** a sidebar with **Agents** (today as lanes, one per project: working, waiting for you, done; how long you kept them waiting), **Your week** (agents' hours vs waiting for you per day, median reply, agents at once, cost per task), **Usage** (with a weekday × hour heatmap, models as shares and your plan limits), **Alerts**, **About me** and the rest. Fewer sentences, more charts.
- **New popover:** what needs you first, then what's working with its prompt and time, then your plan-limit rings and today's total.
- **Alerts your way:** per project and per event (done, needs you, long task, plan limit), each with banner, sound and/or phone. Quiet hours, "needs you" repeated every few minutes, a long-task alert, and "done only after" a minimum.
- **Alerts on your phone and anywhere:** Telegram, ntfy, Slack, Discord or any webhook (signed JSON), sent by the computer itself, by default only while you're away (no input for 5 minutes or the screen locked). Each channel has a Test button.
- **Approve from your phone (opt-in):** while you're away, a permission prompt goes to Telegram or ntfy with Allow / Deny; no answer within 2 minutes and the terminal asks as usual. Only your own chat can answer.
- **Plan limits:** your 5-hour and weekly Claude limits from Claude Code's own statusline data (your own statusline keeps working), as rings with a reset time and "hits 100% at …" at today's pace, an alert at the share you pick, and an optional menu-bar item.
- **Trust:** every change to tracking is written to a **signed audit log** (each line chained to the one before and signed on the computer) that the server checks. Admins can require **approval** before a computer pauses or removes tracking; the request arrives in Devices with Approve / Deny, and the tracker acts only with the server's signed answer. A computer that goes **silent** (blocked, paused, removed) raises an admin alert on Telegram, ntfy, Slack, Discord or a webhook, with the reason when known, and Devices shows each computer's last 24 hours of check-ins.
- **Lock this computer on Windows and Linux** too (it was Mac-only).
- **About me:** what DeviceTally records on this computer, what it never does, and this computer's own audit log.
- Server 1.1.0 (update it from Settings → Server).

## 1.10.0

- **Storage at a glance:** a disk ring with your free space, and the one number that matters: how much can be freed safely, with one **Free** button (it shows the caches first; untick any). Then charts: **free space over the last 30 days**, **what grew this week** (DeviceTally compares with a scan from about a week before) and the **biggest places**. The full list is folded below.
- **Charts in the terminal too:** `devicetally` shows a 7-day sparkline and a disk bar; `devicetally usage` a per-day chart and bars for tools, models and projects; `devicetally storage` bars by group, what grew and the free-space trend.
- **Windows and Linux:** Agent status shows on the tray icon (an orange ring while working, a red dot when it needs you, a green dot when done); alert sounds play there too, from the system's own sounds.
- **New builds:** Linux on ARM64 (Raspberry Pi 4/5, ARM laptops and servers), Windows on ARM, and `.rpm` packages for Fedora and openSUSE.
- **Install the app on Windows with one command** in PowerShell (README → Install).

## 1.9.0

- **DeviceTally in the terminal:** type `devicetally` for today at a glance: usage, what your agents are doing, disk space and tracking. Also `devicetally usage` (tokens by tool, model and project, with cost when connected to a server), `devicetally agents` (`--watch` keeps it updating), `devicetally storage` and `devicetally clean`, which moves the caches that rebuild themselves to the Trash after showing them and asking. Add `--json` to any of them for scripts.
- **Terminal only, no app and no server:** one command installs it on macOS, Linux (Intel or ARM) and Windows (PowerShell). See README → In the terminal only.
- **`devicetally` is on your PATH everywhere:** on macOS and Linux it's linked into a folder your terminal already uses (it wasn't when the app set things up), and on Windows its folder is added to your PATH.
- Agent status in the terminal follows the app's rules: a stopped turn doesn't show as working, and an answered prompt is working again.

## 1.8.0

- **Storage works on Windows:** the tab found nothing there (it measured folders with a Mac/Linux command) and moving to the Bin failed. It now finds AI tools' data, developer caches and the biggest folders in each system's own places (AppData on Windows), and moves to the Recycle Bin. On Linux, the Trash records where things came from, so your file manager can restore them.
- **Storage from the terminal:** `devicetally storage` lists what takes space and how much can be freed safely; `devicetally storage trash <path>` moves one listed cache to the Trash. The app's Storage tab uses the same scan.
- **Storage scans are about twice as fast.**
- **Free space matches Finder on Mac:** it now counts space macOS frees by itself when needed, so the Disk item and the "Disk 90% full" alert no longer come too early (one Mac showed 18.8 GB free where Finder said 26.7 GB).
- Also listed: iOS Simulator caches, Logs and NuGet packages.

## 1.7.1

- **Fixed: Agent status stuck on "working" after you stop Claude Code.** Stopping a turn (Esc, the stop button, or declining a permission in the VS Code extension) runs no hook, so the ring kept turning for up to 3 hours. DeviceTally now sees the stop in the session's transcript, and closing a session mid-task clears it too.
- **Fixed: "needs you" in the VS Code extension.** Permission prompts there now show the red **!** (and the notification), and it goes back to working once you answer, in the terminal too. Claude Code's idle reminders no longer count as a question.
- **Uses much less battery:** the working ring draws about 4 frames a second instead of 12, and on battery power it moves only every 2 seconds. The connection check to 1.1.1.1 runs only while the Network panel is open (it ran every 2 seconds all day with a Network item in the menu bar, keeping Wi-Fi awake). CPU temperature is read every 15 seconds. Hidden settings windows stop refreshing their preview.

## 1.7.0

- **Run the server without Cloudflare:** the same server runs with Docker or Node.js, with its data in one SQLite file (a VPS, a home server, Railway, Fly.io, InstaCloud). `docker compose up -d` in `worker/`; guide in [docs/self-hosting.md](docs/self-hosting.md). On such a server the app shows how to update or remove it instead of the Cloudflare buttons.
- **Why a computer went silent:** the tracker records when and why it couldn't reach the server (no internet, refused on this computer, a different server answered, a proxy or firewall, DNS blocked), hosts-file edits with their lines and time, DNS blocks, a proxy in use, removed hooks or background check-in (put back), and pause/resume. The admin sees them as badges and an **Events** list under Devices, with a reason next to a silent computer, and gets a notification when tracking is blocked or removed. `devicetally status` shows an ongoing outage.
- When this computer's lookup gives the server an address that refuses, the tracker also tries 1.1.1.1's answer (the certificate is still checked).
- Overview hints at a computer that is online on a weekday afternoon but has no usage today, though it normally has plenty.

## 1.6.3

- **Blocking the server in the hosts file no longer stops tracking:** when a computer's own lookup sends the server's address nowhere (a line like `0.0.0.0 your-server` in /etc/hosts), the tracker and the app ask Cloudflare's DNS (1.1.1.1, over HTTPS) for the real address. The server's certificate is still checked.
- **The admin sees it:** Devices shows "DeviceTally blocked in the hosts file", and Overview lists it; `devicetally status` says so on that computer.
- **Updates are automatic by default** on every computer (installed when DeviceTally isn't in use, then it says so). The admin can choose "Ask the user" for all or per computer.
- Sessions explains that it lists Claude Code sessions for now, and where other tools' usage is.

## 1.6.2

- **Linux updates work for .deb installs:** the update file now names the .deb for .deb installs and the AppImage for AppImage installs (a .deb install was offered the AppImage: "invalid updater binary format"). Computers on an older version install 1.6.2 by hand once.

## 1.6.1

- **Updates show what's happening:** checking shows a spinner and the seconds (gives up after 30 s with a clear reason); updating shows the download in MB with a bar, then Installing and Restarting.
- **Copy details:** if a check or an update fails, one click copies a short log (versions, steps, the exact error) to send to the admin. A failed automatic update is also shown in Settings → App.
- **The menu bar starts readable after updating:** fixed colours are cleared once (an item in a fixed colour could vanish against the menu bar), normal size and spacing, and at least two items show.
- **Agent status when done:** a new **Burst** (a dot with eight rays), next to Dot and Spark.

## 1.6.0

- **Joining takes seconds:** a computer says it's connected right away and uploads its history in the background (it used to sit on "Connecting..." for many minutes on computers with a lot of history).
- **Joining again is safe:** the same computer keeps its device, history and sessions (no duplicates in Devices); a computer joining a different server uploads its whole history there; an account you ignored stays ignored.
- **Computers stay online with the app closed:** the tracker checks in every 5 minutes on Mac, Linux and Windows and says whether the app runs. Devices shows "Online · app closed", and a red "isn't reporting" when a computer goes quiet. The 5-minute job reinstalls itself if the system removes it.
- **Open at login** is required on joined computers (locked in Settings) and on by default elsewhere. Only one DeviceTally runs at a time.
- **When the server is down** (offline, or Cloudflare's free limit): clear messages saying what happened and when it's back, and each computer shows its own count, menu bar included.
- **Server 1.0.4** (Settings → Server → Update server): far fewer database reads (it hit Cloudflare's free daily limit once), the free-limit pause explained, merged health reports, safe re-joining.
- **Prompts:** open any prompt in full.
- **Projects:** Claude Code agent worktrees and subfolders of repos without a remote count as their repo (they showed as "agent-…").
- **Agent status when done:** a closed ring with a check, a dot or a spark.
- **Linux:** live text next to the tray icon, a Menu bar tab that fits Linux, Linux cache locations and the Trash in Storage; tested on Ubuntu 22.04/24.04, Debian 12 and Arch.
- In a full-screen app, the window opens on a regular desktop like other apps.
- `devicetally status` shows hooks, the check-in job and whether the app runs.

## 1.5.0

- **Just this computer:** use DeviceTally with no server and no account. Your AI usage (Claude Code, Codex, OpenCode, Kimi), agent status, menu bar and storage, counted on this computer; nothing leaves it. Connect to a server later and the history uploads.
- **Updates that reach you:** a new version shows a card with **Update now** / **Later**, or installs itself when DeviceTally isn't in use (**Update automatically**, Settings), then says so.
- **Admins:** each computer's version on Devices, marked when it's behind; updates per computer (ask or automatic) with a default for all; **Update now** for one computer (within about 5 minutes); and a note when a computer couldn't update (e.g. no permission to install apps).
- **Menu bar:** separate items sit together (DeviceTally sets macOS's gap between its own items to 0; other apps are unaffected), so **Between items** is the whole gap. The preview matches.
- **Main window:** the logo, name and version stand out; **Today** in the ranges; the devices table has one tokens column with a Today / 7 days / 30 days picker.
- **Menu-bar panel:** name and version on top, then Open DeviceTally, Settings and Quit.
- Device notices are one quiet line each.
- **`npm run try`** runs the app locally with live reload (marked TEST) before a release.

## 1.4.2

- Device notices (offline, tracking problems, disk filling up) are quiet rows with a short title, not red boxes, and say "Last seen a day ago" instead of "1 days".

## 1.4.1

- 1.4.0 for Windows and Linux (1.4.0 didn't build there).

## 1.4.0

- **Separate menu-bar items sit tight:** each is as wide as what it shows (with digits as 8, so it doesn't jump), and Spacing at 0 really means almost touching. Before, each item kept room for its widest possible value plus fixed margins.
- **One combined item no longer drops items at the end:** it had a hidden 360 pt limit. Maximum width is now "No limit" unless you set one.
- **Colours match the real menu bar:** text without its own colour follows the menu bar's actual look (which also depends on the wallpaper), not just dark mode, so it's never black on a dark menu bar.
- **The preview matches the menu bar:** separate items are shown edge to edge, as they are, and Light/Dark starts from how your menu bar looks.
- **Drag to reorder works:** drag an item's grip (⋮⋮) in the list.
- **Themes are gone;** everything they set is still under General and each item. **Reset to the default look** (General) undoes a theme and keeps your items.
- **Quit** button in the popover, next to Settings. Tracking keeps working when the app is closed.
- Fixed: the prompts list looked broken when a prompt started with an editor note (a style clash with the notification card).
- Network panel: the Connected dot is green, and the chart colours match Download and Upload.

## 1.3.0

- **Network panel like Stats:** upload and download history in one mirrored chart, a connectivity grid with latency and jitter, totals with a reset button, interface, MAC address, local and public IP (with country and provider), DNS, and the apps using the network right now.
- **Agents panel:** what each agent is working on (the prompt) with a live timer, what needs you, and a history of finished tasks with how long each took; today's count and agent time at the top.
- **Agent status looks:** while working, a comet ring, a breathing pulse or wave dots; when done, a badge, a seal or a plain check (Menu bar → Agent status → Look).
- **Battery charger animation:** with the percentage inside the icon, plugging in fills the battery up and pops the bolt in; unplugging fades the bolt out.
- **Themes for the menu bar:** Clean, Stats, Colourful, Terminal and Icons, as one-click starting points (Menu bar → General).
- **Tighter spacing for separate items:** macOS's own padding is gone, so Spacing controls the whole gap.
- **Clock:** digital or analog (the icon alone), never both; its own spacing between the date and time parts.
- **My usage shows everything** for your computer: by tool (with logos), by model, cost and replies, plus a tool filter.
- **Storage:** a new design (disk bar by category, what's safe to clean, size bars). No more permission pop-ups: without Full Disk Access it skips folders macOS asks about; give it Full Disk Access once to scan everything.
- **Dock:** clicking DeviceTally in the Dock opens its window; "Hide from the Dock" (on by default) in the first screen and Settings.
- The main window opens larger, and its tabs stay on one line.
- Fixed: the battery colour didn't apply in the "In icon" style, and Large/Max didn't make that icon bigger.

## 1.2.2

- **"Finished" notifications say which prompt is done:** "Claude Code finished · devicetally — Done: “fix the menu bar freeze” · took 3 min". The prompt's start stays on your computer.
- **The disk-full notification is off by default.** It came at every start on a full disk and looked like an agent notification. Turn it on under Menu bar → Disk.
- **The working ring turns smoothly** (15° steps, 12 times a second, instead of 45° steps 4 times a second), and only the ring is redrawn between updates.
- **Spacing works with separate items too:** Menu bar → General → Spacing adds room on both sides of every item.

## 1.2.1

- **Fixed: adding or removing a menu-bar item could freeze DeviceTally** (it had to be force-quit). All menu-bar changes now happen one at a time on the app's main thread.
- **Fixed: making one item large shrank the others.** Large items are now shown at the menu bar's full height, and each item keeps its own size.
- **Fixed: Agent status could stay idle while an agent was working.** The tracker used by Claude Code's hooks was only updated by its own daily check, so after an app update it could stay old. DeviceTally now updates it on start.
- Network panel: total upload and download.

## 1.2.0

- **Menu bar settings redesigned:** a live, clickable preview of your menu bar (light or dark), item tiles, one-click size presets, drag to reorder, and each item's options grouped in cards.
- **Any size from 50% to 200%,** for all items or one; large sizes use the menu bar's full height and the agent ring grows with them.
- **Agent alerts live in Agent status;** the separate Alerts page is gone.
- **"Send a test" always shows something:** macOS blocks system notifications for apps without a paid Apple signature, so DeviceTally shows its own notification in the top-right corner (click it to open DeviceTally).
- Cleaner Safe / Caution / Risky tags in Storage, a softer selected row in the sidebar, button labels without "…", and a larger Settings button.
- Lock this computer leaves Claude Code's transcript cleanup as it is.

## 1.1.0

- **A menu-bar item per module, like Stats:** Agent status, Network, CPU, Memory, Disk, Battery and Clock are separate items, and each opens its own panel over any app: Network shows speeds with live graphs and your connection; CPU shows usage, temperature and top processes; Memory, Disk (with "What's using space?"), Battery (health, cycles, time left), Clock (calendar) and Agents. **Combine into one item** (Menu bar → General) brings back a single item with everything.
- **First launch is simple:** three items (Agent status, Network, CPU temperature) at a normal size, in the menu bar's own colour. The agent ring tells its states apart by shape; state colours are a switch away.
- **Open DeviceTally comes to the desktop you're on** instead of switching you back to the one where it was opened before.
- Delete DeviceTally button: cleaner label.
- **Storage scan no longer triggers macOS permission pop-ups:** it skips other apps' private data (Containers, Mail, Messages, Safari…). Desktop, Documents and Downloads are included only if you tick the box (macOS asks once for each). Faster too.

## 1.0.3

- Joining a computer just says "✓ <name> is connected. Monitoring is on."
- DeviceTally is described as what it is: one menu-bar app for all your computers (AI coding usage, agent status, system monitor, storage, device health).

## 1.0.2

- Joining a computer says what it tracks (e.g. "Tracking: Codex, OpenCode"), notes other AI tools found, and mentions Claude Code only as a note when no account is signed in. A computer without Claude Code is fully supported.
- Running the join command again on a connected computer says "already connected" instead of an error; a used or expired code gets a clear explanation.

## 1.0.1

- **Menu bar tab, like Stats:** a sidebar with icons and on/off switches on the left; the selected item's settings and the live preview on the right, at any window width.
- **Agent status ring:** compact and recognisable at a glance: an orange ring that turns while an agent works, a red ! when it needs you, a green ✓ when it's done, grey when idle. Optional short word beside it. Replaces the pill.
- The menu bar redraws 4 times a second only while an agent is working (the ring turns); system counters are still read every 2 s.

## 1.0.0

The first stable release.

- **Usage across all your computers:** Claude Code in detail (tokens by type, model, project and session; cost matches ccusage), plus Codex, OpenCode and Kimi token totals.
- **Your own server, free:** the app creates it in your Cloudflare account. No one else holds your data.
- **Menu bar you design:** agent status, tokens today, network, CPU, CPU temperature, memory, disk, battery (also with the percentage inside the icon) and clock; per-item label, layout, size and colour; 12 fonts; live preview.
- **Agent status and alerts:** know when Claude Code is working, needs you, or is done (Codex: done), with optional Mac notifications and sounds.
- **Admin dashboard:** Overview with a daily chart by device, Sessions, Devices with health (online, locked, tracking problems, disk forecast), allowed projects, prompts with filters.
- **Storage:** what AI tools, developer caches and big folders use, with Show in Finder and Move to Bin for caches.
- **Lock this computer** (macOS): tracking in Claude Code's system-wide settings, so it can't be turned off without an administrator.
- **In-app updates,** signed and verified before installing.
