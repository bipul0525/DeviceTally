// A stand-in for Tauri's bridge, put into the page by scripts/shots.mjs: every `invoke` the page
// makes is answered here with sample data (made up; no real project or person), so a screen can
// be looked at in a browser. window.SHOT = { mock, dark }; mock: '' (an admin with three computers),
// 'solo' (one computer joined to a server), 'local' (this computer only, no server) or 'empty'.
(() => {
  const shot = window.SHOT || {}
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const DAY = 86_400_000, now = Date.now()
  const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const totals = (tokens) => ({ tokens: Math.round(tokens), cost: shot.mock === 'local' ? 0 : +(tokens * 0.00000036).toFixed(2), turns: Math.round(tokens / 88_000), sessions: Math.round(tokens / 4_000_000), active_seconds: Math.round(tokens / 4700), prompts: Math.round(tokens / 520_000) })
  // A working rhythm: weekdays busy, weekends light, one quiet week, today so far a busy day.
  const day = (i, n) => {
    const t = now - (n - 1 - i) * DAY, wd = new Date(t).getDay()
    const base = wd === 0 || wd === 6 ? 9e6 : 62e6
    const dip = i > n - 19 && i < n - 13 ? 0.15 : 1
    return { day: iso(t), ...totals(i === n - 1 ? 81e6 : base * dip * (0.45 + rnd() * 1.1)) }
  }
  const share = (total, parts) => parts.map(([key, f]) => ({ key, ...totals(total * f) }))
  const overview = (n) => {
    if (shot.mock === 'empty') return { totals: totals(0), previous: totals(0), daily: [], by: { device: [], model: [], tool: [], project: [] }, heat: [], labels: { devices: [], projects: [], tools: {}, tools_seen: [] }, local: true }
    seed = 7
    const daily = Array.from({ length: n }, (_, i) => day(i, n))
    const sum = daily.reduce((a, d) => a + d.tokens, 0)
    const heat = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (d < 5 ? (h >= 10 && h <= 19 ? 0.35 + rnd() * 0.65 : h >= 21 ? rnd() * 0.25 : 0) : h >= 15 && h <= 18 ? rnd() * 0.3 : 0)))
    return {
      totals: totals(sum), previous: totals(sum * 0.78), daily, heat,
      by: {
        device: share(sum, [['d1', 0.71], ['d2', 0.24], ['d3', 0.05]]),
        model: share(sum, [['claude-opus-4-5', 0.52], ['claude-sonnet-4-5', 0.29], ['gpt-5-codex', 0.15], ['claude-haiku-4-5', 0.04]]),
        tool: share(sum, [['claude', 0.85], ['codex', 0.15]]),
        project: share(sum, [['p/web-app', 0.41], ['p/api', 0.27], ['p/design-sys', 0.14], ['p/mobile', 0.09], ['p/docs', 0.05], ['p/infra', 0.03], ['p/notes', 0.01]]),
      },
      labels: {
        devices: shot.mock === 'local' ? [] : shot.mock === 'solo' ? [{ id: 'd1', name: 'Studio' }] : [{ id: 'd1', name: 'Studio' }, { id: 'd2', name: 'MacBook Air' }, { id: 'd3', name: 'Workstation' }],
        projects: ['web-app', 'api', 'design-sys', 'mobile', 'docs', 'infra', 'notes'].map((p) => ({ key: `p/${p}`, display_name: p })),
        tools: { claude: 'Claude Code', codex: 'Codex' }, tools_seen: ['codex'],
      },
      ...(shot.mock === 'local' ? { local: true } : {}),
    }
  }
  // `tests` '-': a task that only answered (no files changed).
  const finished = (project, mins, tests, at, prompt) => ({ at: now - at * 3600_000, took: mins * 60_000, project, tool: '', prompt, id: `f${at}`, receipt: tests === '-'
    ? { tool_calls: 2, files: 0, lines_added: 0, lines_removed: 0, cost_usd: 0.1, uncommitted: 0, tests: 'none', edits_after: 0, said: 'Here is how it works.' }
    : { tool_calls: 40, files: 1 + (at * 7) % 6, lines_added: 20 + (at * 37) % 160, lines_removed: (at * 13) % 50, cost_usd: 1.2, uncommitted: tests === 'passed' ? 0 : 3, tests: tests || 'none', edits_after: tests === 'stale' ? 3 : 0, said: 'All done.' } })
  const history = shot.mock === 'empty' ? [] : [
    finished('web-app', 12, 'passed', 1, 'Add rate limits'), finished('web-app', 7, 'stale', 3, 'Dark mode for settings'), finished('api', 22, 'passed', 5, 'Fix the flaky login test'),
    finished('web-app', 4, '', 20, 'Rename the helper'), finished('api', 9, 'failed', 26, 'Write billing tests'), finished('design-sys', 15, 'passed', 30, 'Tokens for spacing'),
    finished('web-app', 31, 'passed', 49, 'Checkout flow'), finished('mobile', 18, 'stale', 52, 'Camera upload'), finished('api', 6, 'passed', 74, 'Pagination'),
    finished('web-app', 9, 'passed', 98, 'Empty states'), finished('docs', 5, '', 120, 'Install guide'), finished('api', 14, 'passed', 140, 'Webhooks'),
    finished('api', 1, '-', 2, 'Why does the login test flake?'), finished('web-app', 1, '-', 4, 'What does the rate limiter store?'), finished('mobile', 2, '-', 28, 'Which camera API is this?'), finished('docs', 1, '-', 76, 'Is the install script idempotent?'),
  ].sort((a, b) => b.at - a.at)
  const live = shot.mock === 'empty' ? [] : [
    { id: 's1', state: 'working', since: now - 6 * 60_000, started: now - 6 * 60_000, project: 'api', tool: '', prompt: 'Fix the flaky login test', cwd: '/work/api', app: 'com.microsoft.VSCode' },
    { id: 's3', state: 'waiting', since: now - 3 * 60_000, started: now - 14 * 60_000, project: 'mobile', tool: '', prompt: 'Camera upload for the profile screen', cwd: '/work/mobile', app: 'com.mitchellh.ghostty' },
    { id: 'f1', state: 'done', since: now - 60 * 60_000, started: now - 72 * 60_000, project: 'web-app', tool: '', prompt: 'Add rate limits', cwd: '/work/web-app', app: 'com.microsoft.VSCode' },
    { id: 'f5', state: 'done', since: now - 40 * 60_000, started: now - 52 * 60_000, project: 'docs', tool: '', prompt: 'Install guide', cwd: '/work/docs', app: 'com.microsoft.VSCode' },
  ]
  const stats = { cpu: 31.5, mem_used: 11.2e9, mem_total: 16e9, disk_free: 212e9, disk_total: 494e9, net_down: 5.2e5, net_up: 7.1e4, net_total_down: 9.8e9, net_total_up: 1.2e9, battery: 78, charging: false, cpu_temp: 58, uptime: 3 * 86400 + 5 * 3600, net_iface: 'en0', local_ip: '192.168.1.24', battery_health: 91, battery_cycles: 212, battery_watts: 14.2, battery_minutes: 265 }
  // Three computers: this one, one that is on and a version behind, one switched off since yesterday.
  const device = (id, name, os, app, seen, on, free) => ({ id, name, os, arch: 'arm64', agent_version: app, last_seen: now - seen, revoked_at: null, silent_since: seen > 3600_000 ? now - seen : null, checkins: Array.from({ length: 24 }, (_, i) => i < on), health_at: now - seen, disk_full_in_days: null,
    health: { app, agent: app, hooks: 'user', app_running: true, app_at: now - seen, disk_free: free * 1e9, disk_total: 494e9 } })
  const devices = [device('d1', 'Studio', 'darwin', '2.7.0', 30_000, 24, 212), device('d2', 'MacBook Air', 'darwin', '2.6.0', 40_000, 21, 96), device('d3', 'Workstation', 'linux', '2.6.0', 2 * DAY, 3, 310)]
  const sessions = [['web-app', 'Checkout flow', 0.2, 96, 61e6, 'd1'], ['api', 'Fix the flaky login test', 1.1, 42, 23e6, 'd1'], ['web-app', 'Dark mode for settings', 1.3, 18, 9e6, 'd2'], ['design-sys', 'Tokens for spacing', 2.2, 71, 38e6, 'd1'], ['mobile', 'Camera upload', 3.4, 124, 82e6, 'd2'],
    ['api', 'Webhooks', 4.1, 33, 14e6, 'd1'], ['docs', 'Install guide', 6.3, 12, 3e6, 'd3'], ['web-app', 'Empty states', 8.2, 55, 27e6, 'd1'], ['api', 'Pagination', 9.4, 27, 11e6, 'd1'], ['infra', 'Terraform plan', 12.5, 64, 31e6, 'd3']]
    .map(([p, title, daysAgo, min, tokens, device_id], i) => ({ id: `s${i}`, device_id, project_key: `p/${p}`, title, started_at: now - daysAgo * DAY, ended_at: now - daysAgo * DAY + min * 90_000, active_seconds: min * 60, tokens }))
  // What a scan of this computer finds: caches that rebuild themselves (safe), and bigger places.
  const place = (group, name, gbs, risk, trash = true) => ({ group, name, about: '', risk, path: `/Users/you/${name}`, bytes: gbs * 1e9, trash })
  const scan = { full_access: true, since: now - 12 * DAY, grew: [{ name: 'npm cache', group: 'Developer caches', path: '', bytes: 4.1e9, grew: 1.2e9 }, { name: 'Claude Code transcripts', group: 'AI tools', path: '', bytes: 0.9e9, grew: 0.4e9 }],
    days: Array.from({ length: 14 }, (_, i) => ({ day: iso(now - (13 - i) * DAY), free: (224 - i * 0.9) * 1e9, total: 494e9 })),
    items: [place('AI tools', 'Ollama models', 18.4, 'caution'), place('AI tools', 'Claude Code transcripts', 0.9, 'risky'), place('Developer caches', 'npm cache', 4.1, 'safe'), place('Developer caches', 'Cargo registry', 3.2, 'safe'), place('Developer caches', 'Xcode derived data', 9.6, 'safe'), place('Developer caches', 'Playwright browsers', 1.4, 'safe'), place('Biggest folders', '~/Movies', 41, '', false), place('Biggest folders', '~/Library/Caches/Google', 6.3, 'caution')] }
  const timeline = [
    ...history.flatMap((f, i) => [{ at: f.at - f.took, id: f.id, project: f.project, tool: '', state: 'working' }, ...(i % 3 === 0 && f.took > 6 * 60_000 ? [{ at: f.at - f.took / 2, id: f.id, project: f.project, tool: '', state: 'waiting' }, { at: f.at - f.took / 2 + 90_000, id: f.id, project: f.project, tool: '', state: 'working' }] : []), { at: f.at, id: f.id, project: f.project, tool: '', state: 'done' }]),
    ...live.map((l) => ({ at: l.started, id: l.id, project: l.project, tool: '', state: 'working' })), ...live.filter((l) => l.state !== 'working').map((l) => ({ at: l.since, id: l.id, project: l.project, tool: '', state: l.state })),
  ].sort((a, b) => a.at - b.at)
  const detail = shot.mock === 'empty' ? {} : {
    s1: { model: 'claude-opus-5-5', title: 'Flaky login test', context_tokens: 96_000, tool_calls: 31, tools: [{ name: 'Bash', count: 14 }, { name: 'Read', count: 11 }, { name: 'Edit', count: 6 }], files: [{ path: 'test/login.test.ts', edits: 4 }, { path: 'src/auth/session.ts', edits: 2 }], lines_added: 48, lines_removed: 12, last: { tool: 'Bash', what: 'npm test -- login', at: now - 20_000 }, proof: { tests: 'passed', command: 'npm test -- login', edits_after: 0, test_files_edited: 1 } },
    s3: { model: 'claude-sonnet-5-5', title: 'Camera upload', context_tokens: 141_000, tool_calls: 52, tools: [{ name: 'Edit', count: 21 }, { name: 'Read', count: 19 }, { name: 'Bash', count: 12 }], files: [{ path: 'app/profile/Camera.tsx', edits: 9 }, { path: 'app/profile/upload.ts', edits: 5 }, { path: 'ios/Info.plist', edits: 1 }], lines_added: 210, lines_removed: 34, last: { tool: 'AskUserQuestion', what: 'Ask for the camera permission at first use, or in settings?', at: now - 3 * 60_000 }, todos: { done: 4, doing: 1, todo: 2 } },
  }
  // Six signals a day for the Quality screen: steady, with tool errors up in the last week.
  const drift = (n) => ({ days: n, partial: false, models: ['claude-opus-5-5', 'claude-sonnet-5-5'], versions: [{ version: '2.1.340', first_day: iso(now - n * DAY) }, { version: '2.1.358', first_day: iso(now - 6 * DAY) }],
    series: Array.from({ length: n }, (_, i) => { const late = i >= n - 7; return ['claude-opus-5-5', 'claude-sonnet-5-5'].map((model, k) => ({ day: iso(now - (n - 1 - i) * DAY), model, sessions: 3, turns: 120 + k * 40, prompts: 22 + k * 6, tool_calls: 400 + Math.round(rnd() * 120), tool_errors: Math.round((late ? 26 : 11) + rnd() * 6), reads: 150 + Math.round(rnd() * 40), edits: 52 + Math.round(rnd() * 10), interrupts: Math.round(rnd() * 2.4), compactions: rnd() > 0.7 ? 1 : 0, out_tokens: 150_000 + Math.round(rnd() * 30_000) })) }).flat() })
  // What agents load before you type: one project, a few memory files, skills and servers.
  const mem = (name, kind, tokens) => ({ name, path: `/work/web-app/${name}`, kind, bytes: tokens * 4, tokens })
  const skill = (name, description, source, tokens) => ({ name, description, source, path: '', bytes: tokens * 4, tokens })
  const hooks = (n) => ['SessionStart', 'UserPromptSubmit', 'Stop', 'Notification', 'PermissionRequest', 'SessionEnd'].map((event) => ({ event, count: 1 + (event === 'Stop' ? n : 0), ours: 1 }))
  const context = { scopes: [
    { scope: 'user', name: 'You', dir: '~/.claude', startup_tokens: 2100, memory: [mem('CLAUDE.md', 'memory', 620)], skills: [skill('release-notes', 'Write the notes for a release from the commits', 'user', 900), skill('review', 'Review a branch before it is merged', 'user', 1400)], agents: [{ name: 'test-runner', description: 'Runs the tests and reports what failed', source: 'user', path: '', tokens: 300 }], commands: [], mcp: [{ name: 'github', transport: 'http', target: 'api', source: 'user' }], hooks: hooks(0), plugins: [] },
    { scope: 'project', name: 'web-app', dir: '/work/web-app', startup_tokens: 5400, memory: [mem('CLAUDE.md', 'memory', 2300), mem('rules/testing.md', 'rule', 840), mem('rules/style.md', 'rule', 410), mem('MEMORY.md', 'auto', 760)], skills: [skill('design-tokens', 'Use the design system tokens', 'project', 700)], agents: [{ name: 'migrations', description: 'Writes and checks database migrations', source: 'project', path: '', tokens: 420 }], commands: [], mcp: [{ name: 'postgres', transport: 'stdio', target: 'npx', source: 'project' }], hooks: [{ event: 'PostToolUse', count: 1, ours: 0 }], plugins: [] },
  ] }
  const api = (path) => {
    const p = new URL(path, 'http://x')
    if (p.pathname === '/overview') return overview(Number(p.searchParams.get('days')) || 30)
    if (p.pathname === '/device-usage') return [{ id: 'd1', name: 'Studio', os: 'macOS', chip: 0, today: 58e6, week: 310e6, month: 1.1e9, active_week: 96_000, last_active: now - 60_000, last_prompt: now - 4 * 60_000, last_seen: now - 30_000 }, { id: 'd2', name: 'MacBook Air', os: 'macOS', chip: 1, today: 23e6, week: 120e6, month: 0.4e9, active_week: 31_000, last_active: now - 3 * 3600_000, last_prompt: now - 3 * 3600_000, last_seen: now - 40_000 }, { id: 'd3', name: 'Workstation', os: 'Linux', chip: 2, today: 0, week: 12e6, month: 0.08e9, active_week: 4000, last_active: now - 2 * DAY, last_prompt: now - 2 * DAY, last_seen: now - 2 * DAY }]
    if (p.pathname === '/devices') return shot.mock === 'solo' ? [] : devices
    if (p.pathname === '/settings') return [{ scope: 'device', scope_id: 'd3', json: '{"update_now":1,"update_for":"2.7.0"}' }]
    if (p.pathname === '/sessions') return sessions
    if (p.pathname === '/requests') return []
    if (p.pathname === '/people') return [{ uuid: 'a1', email: 'you@example.com', display_name: 'You', plan: 'max', status: 'approved', today: 81e6, week: 430e6, month: 1.5e9, last_active: now - 60_000, devices: devices.map((d) => ({ id: d.id, name: d.name })) }]
    if (p.pathname === '/audit') return { entries: [], events: [] }
    if (p.pathname === '/meta') return { version: '1.1.1' }
    if (p.pathname === '/summary') { const o = overview(p.searchParams.get('range') === '30d' ? 30 : p.searchParams.get('range') === '7d' ? 7 : 1); return { scope: 'all', device: null, range: { days: o.daily.length }, tokens: o.totals.tokens, cost: o.totals.cost, previous_tokens: o.previous.tokens, by_model: [], by_tool: o.by.tool.map((t) => ({ key: t.key, label: o.labels.tools[t.key], tokens: t.tokens, cost: t.cost })), by_device: devices.map((d, chip) => ({ id: d.id, name: d.name, chip, tokens: o.by.device[chip]?.tokens ?? 0, last_seen: d.last_seen })) } }
    return Promise.reject(`no sample for ${p.pathname}`)
  }
  const answers = {
    status: () => (shot.mock === 'local' || shot.mock === 'empty' ? { server: '', signed_in: false, this_device_connected: false, agent_server: '', local: true } : { server: 'https://example.workers.dev', signed_in: shot.mock !== 'solo', this_device_connected: true, agent_server: 'https://example.workers.dev' }),
    get_modules: () => ({ usage: true, system: true, storage: true, devices: true }),
    api: ({ path }) => api(path), summary: ({ range }) => api(`/summary?range=${range}`),
    plan_limits: () => (shot.mock === 'empty' ? null : { at: now, five_hour: { used: 62, resets_at: now + 2 * 3600_000 }, seven_day: { used: 71, resets_at: now + 3 * DAY } }),
    activity: () => live, agent_history: () => history, agent_detail: () => detail, agent_timeline: ({ since }) => timeline.filter((c) => c.at >= (since || 0)),
    quality_drift: ({ days }) => drift(days || 30),
    recent_projects: () => ['web-app', 'api', 'design-sys', 'mobile'],
    tracking_status: () => ({}), local_build: () => '', update_available: () => null, away_recap: () => null, get_auto_update: () => [true, false], get_dock: () => false,
    get_notice_place: () => '', get_notch_hover: () => 'normal', get_shell_hook: () => ({ on: true, over: 30 }), get_menubar: () => ({ alerts: { done_banner: true, done_sound_on: true, wait_banner: true, wait_sound_on: true, done_sound: 'Glass', wait_sound: 'Ping', min_seconds: 20 } }), get_channels: () => (shot.mock === 'solo' ? { telegram: { token: 'x', chat: '-1' } } : { telegram: { token: 'x', chat: '-1' }, approve: true, reply: true }), telegram_status: () => '', get_alerts: () => ({ rules: shot.mock === 'solo' ? {} : { '': { done: { banner: true, sound: true, phone: true }, waiting: { banner: true, sound: true, phone: true }, long: { banner: false, sound: false, phone: false }, limit: { banner: true, sound: false, phone: false } } }, quiet_on: false, quiet_from: '22:00', quiet_to: '08:00', phone_when_away: true, repeat_min: 0, long_min: 0, limit_pct: 80, digest_at: '' }),
    access_status: () => ({ mac: true, folders: [{ name: 'Desktop', state: 'allowed' }], follows_spaces: true }),
    self_usage: () => [41e6, 0.6], limits_feed: () => true, list_sounds: () => ['Glass', 'Ping'], servers: () => [],
    // This computer: the System screen and the menu-bar panels.
    current_panel: () => new URLSearchParams(location.search).get('panel') || 'all',
    system_stats: () => stats,
    stats_history: () => Array.from({ length: 150 }, (_, i) => ({ t: now - (149 - i) * 2000, cpu: 14 + 22 * Math.abs(Math.sin(i / 9)) + rnd() * 8, down: 4e5 * (1 + Math.sin(i / 7)) + rnd() * 2e5, up: 6e4 + rnd() * 5e4, mem: 61 + 4 * Math.sin(i / 30), temp: 52 + 9 * Math.abs(Math.sin(i / 9)) })),
    top_processes: ({ by }) => [['node', 38.2, 1.9e9], ['Code Helper', 21.4, 2.6e9], ['Google Chrome', 9.8, 3.1e9], ['WindowServer', 6.1, 0.5e9], ['rust-analyzer', 4.4, 1.4e9]].map(([name, cpu, mem]) => ({ name, cpu, mem })).sort((a, b) => (by === 'mem' ? b.mem - a.mem : b.cpu - a.cpu)),
    net_details: () => ({ checks: [18, 22, 19, null, 21, 20, 24, 19], latency: 20.4, jitter: 2.1, dns: ['1.1.1.1', '192.168.1.1'], mac: 'a4:83:e7:00:00:00', total_down: 3.4e9, total_up: 0.41e9, reset: false }),
    agent_context: () => context,
    tell_agent: () => '', glance_hide: () => null, bundled_server_version: () => '1.1.1', permission_stats: () => ({ days: 7, asked: 0, per_day: [], rules: [], would_save: 0 }), my_audit: () => ({ entries: [] }),
    storage_scan: () => scan, storage_history: () => ({ days: scan.days }),
    net_processes: () => [], public_ip: () => '203.0.113.7', lock_status: () => ({ locked: false, outdated: false, supported: true }), menubar_dark: () => true,
    'plugin:app|version': () => '2.7.0', 'plugin:autostart|is_enabled': () => true, 'plugin:event|listen': () => 1, 'plugin:event|unlisten': () => null,
  }
  let n = 0
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
    transformCallback: (cb) => { const id = ++n; window[`_${id}`] = cb; return id },
    unregisterCallback: () => {},
    convertFileSrc: (p) => p,
    invoke: (cmd, args) => {
      const a = answers[cmd]
      // What a page asked for and got no sample of: scripts/shots.mjs prints the list.
      const none = (what) => { (window.__missing ||= []).push(what); return Promise.reject(`no sample for ${what}`) }
      try { return a ? Promise.resolve(a(args || {})).catch((e) => (String(e).startsWith('no sample') ? none(String(e).slice(14)) : Promise.reject(e))) : none(cmd) } catch (e) { return Promise.reject(String(e)) }
    },
  }
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
})()
