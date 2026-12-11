# Research for DeviceTally 2.0 (2026-12-11)

Sources behind the 2.0 plan. GitHub stars from the GitHub API on 2026-12-11; reactions are 👍 counts on the issue.

## 1. Tools in this space

### Usage and plan-limit trackers
| Tool | Stars | Platforms / price | Notes |
|---|---|---|---|
| [CodexBar](https://github.com/steipete/CodexBar) | 23.7k | MIT; macOS 14+, Linux (Qt6), CLI | Menu-bar icon is a usage meter; reset countdowns; burndown with "even-use guide"; widgets. Top issues: bloat/lag [#1364](https://github.com/steipete/CodexBar/issues/1364) (37), [#1274](https://github.com/steipete/CodexBar/issues/1274) (35); keychain prompts [#108](https://github.com/steipete/CodexBar/issues/108) |
| [ccusage](https://github.com/ccusage/ccusage) | 19.8k | CLI | daily/weekly/monthly/session/5-hour blocks, `--json`, ~20 agents |
| [ccstatusline](https://github.com/sirmalloc/ccstatusline) | 13.8k | Claude Code statusline | Powerline themes |
| [Claude-Code-Usage-Monitor](https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor) | 8.8k | Python TUI | Burn rate, P90 limit estimate; [Show HN 245 pts](https://news.ycombinator.com/item?id=44317012) |
| [tokscale](https://github.com/junhoyeo/tokscale) | 6.0k | CLI, web | Contribution graph, "Wrapped", leaderboard |
| [Claude-Usage-Tracker](https://github.com/hamed-elfayome/Claude-Usage-Tracker) | 3.9k | macOS 13+ | Alerts at 75/90/95%, pace marker; memory leak [#366](https://github.com/hamed-elfayome/Claude-Usage-Tracker/issues/366) |
| [ClaudeBar](https://github.com/tddworks/ClaudeBar) | 1.6k | macOS 15+ | Rings per provider, pace colours, notch, Slack/URL webhooks |
| [CCSeva](https://github.com/Iamshankhadeep/ccseva) · [Usage4Claude](https://github.com/f-is-h/Usage4Claude) · [VibeMeter](https://github.com/steipete/VibeMeter) | 808 · 425 · 387 | macOS | Usage4Claude shows 5h, 7d, 7d-Opus, 7d-Sonnet windows |
| [TokenMonitor](https://github.com/Michael-OvO/TokenMonitor) | 357 | Tauri, Mac/Win/Linux | Tray spend, heatmap, remote devices over SSH |

### Agent-status notifiers
| Tool | Stars / price | Notes |
|---|---|---|
| [coucou](https://github.com/Louis-CFM/coucou) | 7.7k; free, cloud $9/mo | Notch + Win/Linux bar; iPhone Live Activities; Allow/Deny with Face ID via a Cloudflare Worker to APNs |
| [peon-ping](https://github.com/PeonPing/peon-ping) | 5.1k | Sound packs, `path_rules` per project, cooldowns, ntfy; [HN 1,006 pts](https://news.ycombinator.com/item?id=46985151) |
| [vibe-notch](https://github.com/farouqaldori/vibe-notch) · [notchi](https://github.com/sk-ruban/notchi) | 2.5k · 1.1k | Notch session managers |
| [Agent HUD](https://github.com/jazzenchen/agent-hud-open) | 1.4k | Screen-edge glow by state |
| [Vibe Island](https://vibeisland.app/) | $19.99 | Notch states, permission diff ⌘Y/⌘N, < 100 MB |
| [code-notify](https://github.com/mylee04/code-notify) · [CCNotify](https://github.com/dazuiba/CCNotify) | 293 · 214 | Per-project on/off, Slack/Discord webhooks |

### Multi-agent managers and Claude Code's own view
[Vibe Kanban](https://github.com/BloopAI/vibe-kanban) 29.0k, [opcode](https://github.com/winfunc/opcode) 22.5k (Tauri), [Claude Squad](https://github.com/smtg-ai/claude-squad) 9.0k, Crystal 3.1k (now Nimbalyst), [Conductor](https://docs.conductor.build/). Terragon [shut down 2026-01-16](https://raw.githubusercontent.com/terragon-labs/terragon-oss/main/README.md). Claude Code [Agent view](https://code.claude.com/docs/en/agent-view) (`claude agents`, [launched 2026-05-11](https://claude.com/changelog/claude-code-agent-view)): running / needs-you / done on one computer.

### System monitors
[Stats](https://github.com/exelban/stats) 44.0k (README warns Sensors and Bluetooth modules can double CPU/power); [iStat Menus 7.5](https://bjango.com/mac/istatmenus/) $11.99, Liquid Glass menus, alert rules; [eul](https://github.com/gao-sun/eul) 10.0k, inactive since 2024.

## 2. What Claude Code exposes
- Hooks: 34 events incl. PermissionRequest, Stop/StopFailure, SubagentStop, TaskCompleted, Elicitation, SessionEnd (1.5 s budget); Notification types incl. `permission_prompt`, `idle_prompt`, `agent_needs_input`, `agent_completed`, `elicitation_dialog`, `quota_auto_resume_*`; Stop carries `last_assistant_message`. [docs](https://code.claude.com/docs/en/hooks)
- Statusline JSON: `rate_limits.five_hour` / `seven_day` with `used_percentage` and `resets_at`; `spend_limit` behind gateways; Pro/Max/Ultra only, after the first response. [docs](https://code.claude.com/docs/en/statusline)
- Undocumented `GET https://api.anthropic.com/api/oauth/usage` (header `anthropic-beta: oauth-2025-04-20`): five_hour, seven_day, per-model windows ([community types](https://docs.rs/crate/claude-usage/0.2.3/source/src/types.rs)). May change.
- OpenTelemetry: `cost.usage`, `token.usage`, `active_time.total` with `type` user / cli, sessions, commits, PRs; events `api_request`, `api_error`, `tool_result`. [docs](https://code.claude.com/docs/en/monitoring-usage)
- Remote Control push and `CLAUDE_CLIENT_PRESENCE_FILE` to silence pushes while present. [docs](https://code.claude.com/docs/en/remote-control)

## 3. What users ask for
| Demand | Evidence |
|---|---|
| Plan limits visible | [#5621](https://github.com/anthropics/claude-code/issues/5621) (71), [#20636](https://github.com/anthropics/claude-code/issues/20636) (59) and four more; drain bugs [#16157](https://github.com/anthropics/claude-code/issues/16157) (729), [#38335](https://github.com/anthropics/claude-code/issues/38335) (545); HN [759](https://news.ycombinator.com/item?id=47739260), [609](https://news.ycombinator.com/item?id=44713757) |
| Multiple accounts | [#18435](https://github.com/anthropics/claude-code/issues/18435) (1,595), [CodexBar #81](https://github.com/steipete/CodexBar/issues/81) (28) |
| Light, no keychain prompts | CodexBar issues above |
| Resume after reset | [#35744](https://github.com/anthropics/claude-code/issues/35744) (105) |
| Phone push, approve from phone | [#29438](https://github.com/anthropics/claude-code/issues/29438) (69), [#28765](https://github.com/anthropics/claude-code/issues/28765) (44) |
| Sounds, notifications | [#1288](https://github.com/anthropics/claude-code/issues/1288) (44), [#57230](https://github.com/anthropics/claude-code/issues/57230) (60) |
| Longer history window | [Stats #1194](https://github.com/exelban/stats/issues/1194) (13) |

## 4. Blockers when building with agents
- Stack Overflow 2025: 66% "almost right", 45% debugging takes longer, 46% distrust vs 33% trust, 14.1% use agents daily. [blog](https://stackoverflow.blog/2025/07/29/developers-remain-willing-but-reluctant-to-use-ai-the-2025-developer-survey-results-are-here/), [VentureBeat](https://venturebeat.com/technology/stack-overflow-data-reveals-the-hidden-productivity-tax-of-almost-right-ai-code)
- METR: 19% slower in 2025 while believing 20% faster ([2025](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/)); −4% (CI −15%…+9%) in 2026 ([2026](https://metr.org/blog/2026-02-24-uplift-update/)).
- 93% of permission prompts accepted: approval fatigue ([Anthropic, 2026-03-25](https://anthropic.com/engineering/claude-code-auto-mode)).
- Parallel agents: interleaved prompts, unclear which agent asks ([DEV](https://dev.to/pederaa/how-to-know-when-a-claude-code-agent-needs-your-approval-without-watching-the-terminal-5ekf)); fast limit burn ([morphllm](https://www.morphllm.com/conductor-ai-coding)).

## 5. Remote alerting
- ntfy: [claude-remote-approver](https://github.com/yuuichieguchi/claude-remote-approver) (PermissionRequest hook, Approve / Always / Deny, 120 s fallback to terminal, random 128-bit topics).
- Telegram: [CCGram](https://github.com/jsayubi/ccgram), [Claude-Code-Remote](https://github.com/JessyTsui/Claude-Code-Remote); lock to your own chat ID (a chat bridge is remote code execution).
- Apple Watch: [agent-watch-approve](https://github.com/ghy196830-del/agent-watch-approve). iPhone: coucou. Official push has no action buttons ([request](https://claudeissues.com/issue/62458-feature-request-actionable-approve-deny-on-mobile-push-for-permission-prompts)).
- Anti-spam: silent window for short tasks, idle-repeat suppression (1 h), session-start cooldown, mute while the terminal is focused, Focus/DND, presence.

## 6. Productivity data
Useful and personal: agent vs human time (OTel `active_time`), cost per project/task ([CodeBurn, HN 112](https://news.ycombinator.com/item?id=47759035)), streaks and heatmaps, [WakaTime Claude Code](https://wakatime.com/claude-code-time-tracking). Org view: [Anthropic analytics](https://code.claude.com/docs/en/analytics). Avoid per-person rankings ([Datadog](https://www.datadoghq.com/blog/devex-measurement-pitfalls-ai-era.md), [The Stack](https://www.thestack.technology/business-leaders-want-to-rank-developers-like-salespeople-thats-not-how-it-works/)).

## 7. UI direction
Standard macOS popovers pick up Liquid Glass; custom glass "sparingly" ([Apple](https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass.md)). Windows 11: Acrylic for flyouts, Mica for windows, solid fallback under Battery Saver ([Microsoft](https://learn.microsoft.com/windows/apps/design/signature-experiences/materials)). Chart patterns: limit rings, pace markers, burndown with even-use line, calendar heatmaps, sparklines.

## 8. Tamper resistance, audit, governance
Main fact: no vendor claims a local administrator can't stop its agent ([Anthropic](https://code.claude.com/docs/en/managed-settings), [Elastic](https://www.elastic.co/docs/solutions/security/configure-elastic-defend/prevent-elastic-agent-uninstallation)).

| Mechanism | Facts |
|---|---|
| Defender for Endpoint (Mac) | Block mode; without MDM a local admin can change it; Linux audit-only ([macOS](https://learn.microsoft.com/en-us/defender-endpoint/tamper-protection-macos-configure), [overview](https://learn.microsoft.com/en-us/defender-endpoint/tamper-protection-overview)) |
| CrowdStrike | Maintenance token to uninstall ([Dell KB](https://www.dell.com/support/kbdoc/en-us/000130591/how-to-manage-the-crowdstrike-falcon-sensor-maintenance-token)) |
| SentinelOne | Passphrase; removable via macOS Recovery ([KB](https://www.sonicwall.com/support/knowledge-base/uninstalling-sentinelone-mac-agent-through-recovery-mode/180817075834733)) |
| Jamf Protect | Block and report by default ([docs](https://learn.jamf.com/r/en-US/jamf-protect-documentation/Tamper_Prevention)) |
| Iru (Kandji), Fleet | Reinstall agent when MDM check-ins continue but agent's stop ([Iru](https://docs.iru.com/en/endpoint/agent/iru-agent-and-mdm), [Fleet](https://fleetdm.com/guides/reinstall-fleetd-on-hosts-that-stop-reporting)) |
| macOS managed login items | MDM-only payload, auto-approved ([Apple](https://developer.apple.com/documentation/devicemanagement/servicemanagementmanagedloginitems)) |
| Windows PPL | Needs ELAM / Microsoft Virus Initiative ([Microsoft](https://learn.microsoft.com/en-us/windows/win32/services/protecting-anti-malware-services-)); SCM failure actions are available to all ([docs](https://learn.microsoft.com/en-us/windows/win32/api/winsvc/ns-winsvc-service_failure_actionsa)) |

Agent health: Elastic statuses with a 5-minute check-in ([docs](https://www.elastic.co/docs/reference/fleet/agent-health-status)); Wazuh disconnection 15 min default ([docs](https://documentation.wazuh.com/5.0-beta/user-manual/reference/wazuh-manager-conf/global.html)); Fleet host-status webhook ([docs](https://fleetdm.com/docs/using-fleet/automations)). DNS-over-HTTPS RFC 8484 ([RFC](https://www.rfc-editor.org/rfc/rfc8484)); pinning trade-offs ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Pinning_Cheat_Sheet.html)).

Audit logs: CloudTrail chained signed digests ([AWS](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/cloudtrail-log-file-validation-intro.html)); Vault audit devices ([HashiCorp](https://developer.hashicorp.com/vault/docs/audit)); Teleport events ([docs](https://goteleport.com/docs/reference/deployment/monitoring/audit/)); Tailscale config log ([KB](https://tailscale.com/kb/1203/audit-logging)) and device approval ([KB](https://tailscale.com/kb/1099/device-approval)); R2 bucket locks ([Cloudflare](https://developers.cloudflare.com/r2/buckets/bucket-locks/)).

Claude Code admin: managed-settings paths (macOS `/Library/Application Support/ClaudeCode/`, Linux `/etc/claude-code/`, Windows `C:\Program Files\ClaudeCode\`), `managed-settings.d/`, MDM domains, `allowManagedHooksOnly`, managed hooks can't be disabled by user settings ([managed settings](https://code.claude.com/docs/en/managed-settings), [settings](https://code.claude.com/docs/en/settings-reference#disableallhooks), [ConfigChange hook](https://code.claude.com/docs/en/hooks#configchange-decision-control)); server-managed settings are "a client-side control, not a security boundary" ([docs](https://code.claude.com/docs/en/server-managed-settings)); Analytics API ([docs](https://platform.claude.com/docs/en/manage-claude/claude-code-analytics-api)). Codex managed config and analytics ([managed configuration](https://learn.chatgpt.com/docs/enterprise/managed-configuration), [governance](https://developers.openai.com/codex/enterprise/governance)).

Team products: [GitHub Copilot metrics GA](https://github.blog/changelog/2026-02-27-copilot-metrics-is-now-generally-available), [LiteLLM with Claude Code](https://docs.litellm.ai/docs/proxy/client_setup/claude_code), [Helicone pricing](https://www.helicone.ai/pricing), [Portkey acquired](https://www.paloaltonetworks.com/company/press/2026/palo-alto-networks-completes-acquisition-of-portkey-to-secure-ai-agents), [Cloudflare AI Gateway pricing](https://developers.cloudflare.com/ai-gateway/reference/pricing), [DX](https://getdx.com/blog/ai-coding-assistant-pricing/), [Jellyfish](https://jellyfish.co/library/best-ai-coding-analytics-platforms/).

Privacy: [WP29 Opinion 2/2017](https://ec.europa.eu/newsroom/article29/items/610169), [ICO monitoring guidance](https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/2023/10/ico-publishes-guidance-to-ensure-lawful-monitoring-in-the-workplace), [BetrVG §87](https://www.luther-lawfirm.com/en/newsroom/blog/detail/dauerbrenner-software-vs-mitbestimmung-87-abs-1-nr-6-betrvg), [1Password Device Trust design](https://support.1password.com/device-trust-design).

## 9. Measured on the owner's Mac (DeviceTally 1.9.0)
- While an agent works: 10–11% CPU, about 400 wake-ups a second (`top -stats cpu,idlew`), from redrawing the menu-bar ring 4 times a second.
- Memory: 254 MB across the app and 4 WebKit helper processes with all windows closed.
- Main window code: 86 explanatory paragraphs, 122 buttons; 6 tabs, 7 panels and a popover.
