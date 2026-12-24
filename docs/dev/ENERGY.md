# What DeviceTally costs to run

A log of measurements, newest last, made with `./try energy [seconds] [note]` on the developer's
Mac (MacBook with a notch, Apple silicon). It measures the app's own process, averaged over the
time given:

- **CPU**: percent of one core.
- **Energy score**: macOS's own figure, the "Energy Impact" column in Activity Monitor. It mixes
  CPU, wake-ups and graphics use. For a sense of scale: an idle menu-bar utility is around 0 to 1,
  a browser tab playing video is 20 and up.
- **Wake-ups**: how many times a second the app wakes the processor. Each one keeps it from
  sleeping deeply, so this matters on battery even when CPU is low.

Not counted: WebKit's processes, which draw the main window and the panels while they are open.
Measure with them closed for the everyday cost, and say in the note what was showing in the menu
bar (the system items are what the app works for every 2 seconds).

What to look for: a rise between versions on the same setup. If one shows, `sample <pid> 10`
names the functions the time goes to (that is how the disk-space read was found in 2.3.0).

| When | Version | Over | CPU | Energy score | Wake-ups | Note |
|---|---|---|---|---|---|---|
| 2026-12-21 18:53 | 2.3.0 (local 3ac5628) | 60 s | 1.9% | 1.9 | 0.4/s | window closed; agent status and network in the menu bar |
| 2026-12-22 13:35 | 2.4.1 (local 65c5fb4+) | 60 s | 2.1% | 2.1 | 0.7/s | window closed, everything on, an agent working; app 32 MB; its three WebKit helpers 0% CPU and 38 MB together (measured by hand with `top -pid`) |
| 2026-12-22 13:05 | 2.4.1 before the window fix | 60 s | 3.0% | 3.1 | 9/s | NOT comparable: 12 notification windows left behind by notch hovers, main window open; app 61 MB. Each notice left a hidden window; fixed by keeping one |
| 2026-12-24 12:00 | 2.4.1 (installed) | 25.1 h | 1.9% | - | - | The whole run since login, from `ps` (CPU time 29.1 min over 25.1 h of wall clock): 3.9% of all CPU time used on the Mac in that time, 7th among apps; app 56 MB, helpers 17 MB; no sleep assertion held; no macOS CPU or wake-up report. The display was off about 17 of the 25 hours and the rate did not drop: the 2-second menu-bar work ran all night. Next version: every 10 s while the display is asleep |
| 2026-12-24 12:50 | unreleased (local 7185857) | 60 s | 0.5% | 0.5 | 0.4/s | display asleep, screen locked, an agent working: the 10-second tick. The same state on 2.4.1 ran at about 2% |
| 2026-12-24 15:39 | 2.4.1 code + the display-off tick (local 7185857) | 20 s profile | - | - | - | `sample`, display asleep: 85 ms of work in 20 s, 73 of them in `Sampler::sample` asking macOS for free disk space (sysinfo's disk list, then Finder's figure), every 30 s. Now asked every two minutes, the disk's size once |
| 2026-12-24 15:58 | 2.5.0 (local f00c280+) | 60 s, twice | 2.1%, 2.0% | 2.1, 2.0 | 0.4/s, 0.6/s | display on, window closed, agent status and network in the menu bar, on the charger; app 26 MB. A 16 s profile: 412 ms of main-thread work, about 375 of it in AppKit and Core Animation (`-[NSStatusItem _updateReplicants]`, `NSStatusItemScene updateSettings`, the transaction flush) after the network item got its new picture every 2 s; DeviceTally's own code 47 ms. Telling an unchanged item its tooltip and visibility again was removed first and made no measurable difference: the cost is the changed picture. Hence the 5-second tick on battery |
| 2026-12-24 16:12 | 2.5.0 (local f00c280+) | 60 s, twice | 0.6%, 0.4% | 0.6, 0.4 | 0.2/s, 0.3/s | display asleep, screen locked (the 10-second tick); app 22 MB |
| 2026-12-24 16:41 | 2.5.0 (local ca81f7e) | 60 s each | 0.7% at a 5 s tick, 1.8% at 2 s | 0.7, 1.8 | 0.4/s, 0.6/s | display on, in use, window closed, agent status and network in the menu bar; app 25 MB. The 5-second tick is what runs on battery; here it was forced on the charger (`DEVICETALLY_TICK_MS=5000`), one run after the other |
| 2026-12-24 17:26 | 2.5.0 (installed, the release build) | 60 s | 0.5% | 0.5 | 0.5/s | display asleep, screen locked; app 31 MB |
