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
