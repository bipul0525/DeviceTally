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
  const finished = (project, mins, tests, at, prompt) => ({ at: now - at * 3600_000, took: mins * 60_000, project, tool: '', prompt, id: `f${at}`, receipt: { tool_calls: 40, files: 5, lines_added: 120, lines_removed: 30, cost_usd: 1.2, uncommitted: tests === 'passed' ? 0 : 3, tests, edits_after: tests === 'stale' ? 3 : 0, said: 'All done.' } })
  const history = shot.mock === 'empty' ? [] : [
    finished('web-app', 12, 'passed', 1, 'Add rate limits'), finished('web-app', 7, 'stale', 3, 'Dark mode for settings'), finished('api', 22, 'passed', 5, 'Fix the flaky login test'),
    finished('web-app', 4, '', 20, 'Rename the helper'), finished('api', 9, 'failed', 26, 'Write billing tests'), finished('design-sys', 15, 'passed', 30, 'Tokens for spacing'),
    finished('web-app', 31, 'passed', 49, 'Checkout flow'), finished('mobile', 18, '', 52, 'Camera upload'), finished('api', 6, 'passed', 74, 'Pagination'),
    finished('web-app', 9, 'passed', 98, 'Empty states'), finished('docs', 5, '', 120, 'Install guide'), finished('api', 14, 'passed', 140, 'Webhooks'),
  ]
  const live = shot.mock === 'empty' ? [] : [
    { id: 's1', state: 'working', since: now - 6 * 60_000, started: now - 6 * 60_000, project: 'api', tool: '', prompt: 'Fix the flaky login test', cwd: '/work/api', app: 'com.microsoft.VSCode' },
    { id: 's3', state: 'waiting', since: now - 3 * 60_000, started: now - 14 * 60_000, project: 'mobile', tool: '', prompt: 'Camera upload for the profile screen', cwd: '/work/mobile', app: 'com.mitchellh.ghostty' },
    { id: 's2', state: 'done', since: now - 40 * 60_000, started: now - 52 * 60_000, project: 'web-app', tool: '', prompt: 'Add rate limits', cwd: '/work/web-app', app: 'com.microsoft.VSCode' },
  ]
  const api = (path) => {
    const p = new URL(path, 'http://x')
    if (p.pathname === '/overview') return overview(Number(p.searchParams.get('days')) || 30)
    if (p.pathname === '/device-usage') return [{ id: 'd1', name: 'Studio', os: 'macOS', chip: 0, today: 58e6, week: 310e6, month: 1.1e9, active_week: 96_000, last_active: now - 60_000, last_prompt: now - 4 * 60_000, last_seen: now - 30_000 }, { id: 'd2', name: 'MacBook Air', os: 'macOS', chip: 1, today: 23e6, week: 120e6, month: 0.4e9, active_week: 31_000, last_active: now - 3 * 3600_000, last_prompt: now - 3 * 3600_000, last_seen: now - 40_000 }, { id: 'd3', name: 'Workstation', os: 'Linux', chip: 2, today: 0, week: 12e6, month: 0.08e9, active_week: 4000, last_active: now - 2 * DAY, last_prompt: now - 2 * DAY, last_seen: now - 2 * DAY }]
    if (p.pathname === '/devices') return []
    return Promise.reject(`no sample for ${p.pathname}`)
  }
  const answers = {
    status: () => (shot.mock === 'local' || shot.mock === 'empty' ? { server: '', signed_in: false, this_device_connected: false, agent_server: '', local: true } : { server: 'https://example.workers.dev', signed_in: shot.mock !== 'solo', this_device_connected: true, agent_server: 'https://example.workers.dev' }),
    get_modules: () => ({ usage: true, system: true, storage: true, devices: true }),
    api: ({ path }) => api(path),
    plan_limits: () => (shot.mock === 'empty' ? null : { at: now, five_hour: { used: 62, resets_at: now + 2 * 3600_000 }, seven_day: { used: 71, resets_at: now + 3 * DAY } }),
    activity: () => live, agent_history: () => history, agent_detail: () => ({}), agent_timeline: () => [],
    recent_projects: () => ['web-app', 'api', 'design-sys', 'mobile'],
    tracking_status: () => ({}), local_build: () => '', update_available: () => null, away_recap: () => null, get_auto_update: () => true, get_dock: () => false,
    get_notice_place: () => '', get_notch_hover: () => 'normal', get_shell_hook: () => ({ on: true, over: 30 }), get_menubar: () => ({ alerts: { done_banner: true, done_sound_on: true, wait_banner: true, wait_sound_on: true, done_sound: 'Glass', wait_sound: 'Ping', min_seconds: 20 } }), agent_timeline: () => [], get_channels: () => ({}), get_alerts: () => ({ rules: {}, quiet_on: false, quiet_from: '22:00', quiet_to: '08:00', phone_when_away: true, repeat_min: 0, long_min: 0, limit_pct: 80, digest_at: '' }),
    access_status: () => ({ mac: true, folders: [{ name: 'Desktop', state: 'allowed' }], follows_spaces: true }),
    self_usage: () => [41e6, 0.6], limits_feed: () => true, list_sounds: () => ['Glass', 'Ping'], servers: () => [],
    'plugin:app|version': () => '2.5.0', 'plugin:autostart|is_enabled': () => true, 'plugin:event|listen': () => 1, 'plugin:event|unlisten': () => null,
  }
  let n = 0
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
    transformCallback: (cb) => { const id = ++n; window[`_${id}`] = cb; return id },
    unregisterCallback: () => {},
    convertFileSrc: (p) => p,
    invoke: (cmd, args) => {
      const a = answers[cmd]
      try { return a ? Promise.resolve(a(args || {})) : Promise.reject(`no sample for ${cmd}`) } catch (e) { return Promise.reject(String(e)) }
    },
  }
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
})()
