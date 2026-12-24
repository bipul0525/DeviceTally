# Admin guide: managing several computers

For the person who set up a DeviceTally server and manages the computers joined to it (your own, or a team's). On one computer with "Just this computer" none of this applies. What a joined computer's user can see, and what the admin can see, is in [privacy.md](privacy.md).

## Where things are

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
| Keep every computer on the same version | Nothing to do: your app asks each computer that is behind to update at its next check-in. **Devices → Versions** says which ones are behind and why (off since when). To leave one to its user: **Devices** → *Details* → **Updates: ask the user** |
| Update your server | The **Update server** banner (asks for a Cloudflare token, used once) |
| Manage another server | **Settings → Add server…** |
| Stop using DeviceTally | **Settings → Stop using DeviceTally** (deletes your server and data in Cloudflare) |

## Device health

Every computer shows **Online / Idle / Offline**, whether it is locked, tracking problems (hooks missing, paused, transcripts deleted, the server blocked in its hosts file or DNS), its disk with a *"full in about N weeks"* estimate, and the projects it's meant for. An **Events** list says when and why a computer couldn't reach the server, and the admin gets a notification when tracking is blocked or removed.

## Tracking that can't be switched off quietly

- A joined computer can't remove itself: it sends a **disconnect request** the admin approves or declines.
- Pausing or removing tracking is written to a **signed audit log**, and the admin is told when a computer goes silent.
- **Lock this computer** (macOS, asks for the Mac's admin password) puts the hooks in Claude Code's system-wide settings, so they can't be removed from a standard account.

Tell the people whose computers you manage what is collected. DeviceTally shows each user their own data and says on their computer that it is tracked.

## Prompt text

Off by default. The admin can turn on collecting prompt text (**Settings → Tracking**), with a retention period, and browse it by day with the date, device, project and agent (**Settings → Data → View prompts**). Secrets are redacted on the device before upload.

<img src="assets/prompts-dark.png" alt="Prompts by day with device, project, agent and filters" width="100%">
