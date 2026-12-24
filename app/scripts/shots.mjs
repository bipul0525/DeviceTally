// Pictures of the app's own pages with sample data, without running the app: the built page is
// served with a stand-in for Tauri's bridge (scripts/shots-mock.js answers every `invoke`), and
// Chrome takes the pictures (driven over its DevTools protocol, so a page can be pressed first).
// For looking at a screen while changing it, and for the README's screenshots.
//
//   npm run build && node scripts/shots.mjs [out-dir] [name ...]
//   SERVE=1 node scripts/shots.mjs        only serve, to poke at a page in a real browser
//   H=700 node scripts/shots.mjs out devices   only the top 700 points of a screen
//
// Names are the keys of SHOTS below; none = all. Node 22+, macOS with Google Chrome (or CHROME=/path).
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const dist = join(root, 'dist')
if (!existsSync(join(dist, 'index.html'))) { console.error('No dist/: run `npm run build` first.'); process.exit(1) }
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const [out = join(root, 'shots'), ...only] = process.argv.slice(2)
mkdirSync(out, { recursive: true })

const enc = encodeURIComponent
// A notice's page: title, body, kind and what it is about (the app's `Extra`), as the app opens it.
// The island's height below the notch follows the app's `island_height`.
// (`ask_lines` in the app: wrapped at spaces, 58 cells a line, four lines at most.)
const askLines = (b) => {
  const cells = (w) => [...w].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 1 : 2), 0)
  if (cells(b) <= 30) return 0
  let lines = 1, col = 0
  for (const word of b.split(' ')) {
    const w = cells(word), joined = col ? col + 1 + w : w
    if (joined <= 58) col = joined
    else if (w <= 58) { lines++; col = w }
    else { lines += (col ? 1 : 0) + Math.floor((w - 1) / 58); col = ((w - 1) % 58) + 1 }
  }
  return Math.min(4, lines)
}
const card = (t, b, k, { what = '', more = 0, session = '', place = 'island&n=32&nw=179' } = {}) => {
  const rows = /^glance:(\d+)/.exec(k)
  const h = k.startsWith('approve:') && askLines(b) ? 74 + 16 * askLines(b) : rows && rows[1] > 1 ? 16 + 34 * rows[1] : 60
  return `view=card&t=${enc(t)}&b=${enc(b)}&k=${enc(k)}&w=${what}&m=${more}&s=${session}&p=${place}${place ? `&h=${h}` : ''}`
}
const press = (label) => `[...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(label)})?.click()`
const rows = (list) => JSON.stringify(list.map(([id, state, project, prompt]) => ({ id, state, project, prompt })))
// name: [query, width, height, { dark?, mock? (see shots-mock.js), settle ms?, press? (an expression run in the page first), after ms? (the wait after it) }]
const SHOTS = {
  usage: ['view=main&tab=overview', 1280, 1500, {}],
  'usage-light': ['view=main&tab=overview', 1280, 1500, { dark: false }],
  'usage-local': ['view=main&tab=overview', 1280, 1500, { mock: 'local' }],
  'usage-empty': ['view=main&tab=overview', 1280, 900, { mock: 'empty' }],
  'usage-week': ['view=main&tab=overview', 1280, 1300, { press: press('7 days') }],
  'usage-today': ['view=main&tab=overview', 1280, 1100, { press: press('Today') }],
  'usage-year': ['view=main&tab=overview', 1280, 1700, { press: press('12 months') }],
  'usage-narrow': ['view=main&tab=overview', 900, 1900, {}],
  // docs/assets/overview-dark.png (the README and the site): the window down to "where it went".
  'usage-readme': ['view=main&tab=overview', 1200, 938, { mock: 'solo' }],
  // docs/assets/{agents,week,devices,storage,quality,alerts,context}-dark.png: 1200 × 769 (then sips --resampleWidth 1800).
  ...Object.fromEntries(['agents', 'week', 'devices', 'storage', 'quality', 'alerts', 'context'].map((t) => [`${t}-readme`, [`view=main&tab=${t}`, 1200, 769, {}]])),
  agents: ['view=main&tab=agents', 1280, 1100, {}],
  'agents-light': ['view=main&tab=agents', 1280, 1100, { dark: false }],
  'agents-narrow': ['view=main&tab=agents', 900, 1100, {}],
  week: ['view=main&tab=week', 1280, 1300, {}],
  sessions: ['view=main&tab=sessions', 1280, 1100, {}],
  context: ['view=main&tab=context', 1280, 1500, {}],
  quality: ['view=main&tab=quality', 1280, 1300, {}],
  alerts: ['view=main&tab=alerts', 1280, 1500, {}],
  'alerts-silent': ['view=main&tab=alerts', 1280, 1500, { mock: 'solo' }],
  'alerts-narrow': ['view=main&tab=alerts', 900, 1700, { dark: false }],
  system: ['view=main&tab=system', 1280, 1300, {}],
  storage: ['view=main&tab=storage', 1280, 1500, {}],
  'storage-scan': ['view=main&tab=storage', 1280, 2300, { press: press('Scan this computer'), after: Number(process.env.AFTER) || 1500 }],
  devices: ['view=main&tab=devices', 1280, 1700, {}],
  menubar: ['view=main&tab=menubar', 1280, 1500, {}],
  about: ['view=main&tab=about', 1280, 1300, {}],
  settings: ['view=main&tab=settings', 1280, 1700, {}],
  // The menu-bar panels (the page asks the app which one: `panel`).
  ...Object.fromEntries(['all', 'tokens', 'agent', 'cpu', 'temp', 'mem', 'net', 'battery', 'disk', 'clock'].map((p) => [`panel-${p}`, [`panel=${p}`, 380, 640, {}]])),
  // The Disk panel once the Storage screen has scanned (the kept scan says what could be freed).
  'panel-disk-free': ['panel=disk', 380, 640, { press: `localStorage.setItem('dt-storage-scan', JSON.stringify({ at: Date.now() - 2 * 3600_000, items: [{ trash: true, risk: 'safe', bytes: 3.1e9 }, { trash: true, risk: 'safe', bytes: 2.2e9 }, { trash: true, risk: 'caution', bytes: 9e9 }] }))`, after: 4500 }],
  'notice-done': [card('Claude Code finished · api', 'Done: “Fix the flaky login test” · took 7 min · tests passed', 'agent:s1', { what: 'done' }), 560, 150, { island: true }],
  'notice-stale': [card('Claude Code finished · web-app', 'Done: “Add rate limits” · took 12 min · tests ran before 3 more edits', 'agent:s2', { what: 'done' }), 560, 150, { island: true }],
  'notice-stuck': [card('web-app looks stuck', 'npm run lint failed 4 times in a row', 'agent:s2', { what: 'stuck' }), 560, 150, { island: true }],
  'notice-limit': [card('Plan limit 80%', 'Weekly window · resets in 2 days', 'open:overview', { what: 'limit' }), 560, 150, { island: true }],
  'notice-held': [card('Claude Code needs you · mobile', 'A question about the camera permission', 'agent:s3', { what: 'needs_you', more: 2 }), 560, 150, { island: true }],
  'notice-command': [card('npm run build finished', 'in web-app · took 2 min', '', { what: 'ok' }), 560, 150, { island: true }],
  'notice-failed': [card('cargo test failed', 'in api · exit 101 · took 48 s', '', { what: 'failed' }), 560, 150, { island: true }],
  'notice-ask': [card('api wants to use Bash', 'npm test', 'approve:7', { session: 's1' }), 560, 150, { island: true }],
  'notice-ask-long': [card('api wants to use Bash', 'cd packages/server && npm run build && npx prisma migrate deploy --schema ./prisma/schema.prisma && node scripts/seed.js --env staging', 'approve:7', { session: 's1', more: 1 }), 560, 220, { island: true }],
  'notice-ask-words': [card('infra wants to use Bash', 'cd x && kubectl apply -f deployments/payments-service/overlays/production/kustomization.yaml --prune', 'approve:7', { session: 's1' }), 560, 220, { island: true }],
  'notice-ask-max': [card('infra wants to use Bash', 'kubectl --context production-eu-west-1 apply -f deployments/payments-service/overlays/production/kustomization.yaml --server-side --force-conflicts --field-manager=release-bot --prune --selector app.kubernetes.io/part-of=payments,environment=production --dry-run=server -o yaml | tee /tmp/plan.yaml', 'approve:7', { session: 's1' }), 560, 240, { island: true }],
  'notice-list': [card('1 working · 1 waiting for you', rows([['s3', 'waiting', 'portfolio', 'Rebuild the hero section with the new photos'], ['s1', 'working', 'api', 'Fix the flaky login test'], ['s2', 'done', 'web-app', 'Add rate limits']]), 'glance:3'), 560, 210, { island: true }],
  'notice-list-more': [card('3 working · 1 waiting for you', rows([['s3', 'waiting', 'portfolio', 'Rebuild the hero section'], ['s1', 'working', 'api', 'Fix the flaky login test'], ['s4', 'working', 'docs', 'Install guide'], ['s5', 'working', 'infra', 'Terraform plan'], ['', 'more', '2 more', '']]), 'glance:5'), 560, 280, { island: true }],
  'notice-list-done': [card('2 working · 1 waiting for you', rows([['s3', 'waiting', 'portfolio', 'Rebuild the hero section'], ['s1', 'working', 'api', 'Fix the flaky login test'], ['s4', 'working', 'docs', 'Install guide'], ['', 'done_all', '3 done', '']]), 'glance:4'), 560, 250, { island: true }],
  'notice-one': [card('1 done', rows([['s2', 'done', 'web-app', 'Add rate limits']]), 'glance:1'), 560, 150, { island: true }],
  'notice-side': [card('Claude Code finished · api', 'Done: “Fix the flaky login test” · took 7 min · tests passed', 'agent:s1', { what: 'done', place: '' }), 364, 84, {}],
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' }
// MOCK=/path/to/another.js: another stand-in (say, one that answers with real numbers).
const mock = readFileSync(process.env.MOCK || join(import.meta.dirname, 'shots-mock.js'), 'utf8')
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/' || url.pathname === '/index.html') {
    const o = url.searchParams
    // The stand-in bridge first, then the page; the island's own page is see-through, so it gets a backdrop.
    const html = readFileSync(join(dist, 'index.html'), 'utf8')
      .replace('<head>', `<head><script>window.SHOT=${JSON.stringify({ mock: o.get('mock') || '', dark: o.get('dark') !== '0' })};${mock}</script>` +
        (o.get('island') ? '<style>html::before{content:"";position:fixed;inset:0;z-index:-1;background:linear-gradient(135deg,#4f6f9e,#8fa9c9 45%,#d9b99b 82%,#c98b72)}</style>' : ''))
    res.writeHead(200, { 'content-type': 'text/html' }).end(html)
    return
  }
  const file = join(dist, decodeURIComponent(url.pathname))
  if (!file.startsWith(dist) || !existsSync(file)) { res.writeHead(404).end(); return }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
})
await new Promise((r) => server.listen(Number(process.env.PORT) || 0, '127.0.0.1', r))
const port = server.address().port
// SERVE=1: only serve, to poke at a page in a real browser (the query strings are in SHOTS above).
if (process.env.SERVE) { console.log(`http://127.0.0.1:${port}/?view=main&tab=overview&mock=&dark=1`); await new Promise(() => {}) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const profile = mkdtempSync(join(tmpdir(), 'dt-shots-'))
const debug = 9300 + Math.floor(Math.random() * 500)
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${debug}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
let page
for (let i = 0; i < 50 && !page; i++) { await sleep(200); try { page = (await (await fetch(`http://127.0.0.1:${debug}/json`)).json()).find((t) => t.type === 'page') } catch { /* not up yet */ } }
if (!page) { console.error('Chrome did not start.'); process.exit(1) }
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const waiting = new Map()
ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); waiting.delete(d.id) }
const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
for (const [name, [query, w, h, o]] of Object.entries(SHOTS)) {
  if (only.length && !only.includes(name)) continue
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: Number(process.env.H) || h, deviceScaleFactor: 2, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: o.dark === false ? 'light' : 'dark' }] })
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/?${query}&mock=${o.mock ?? ''}&dark=${o.dark === false ? 0 : 1}${o.island ? '&island=1' : ''}` })
  await sleep(o.settle ?? 1800)
  // `press`: an expression run in the page before the picture (say, a click on a switch).
  if (o.press) { await send('Runtime.evaluate', { expression: o.press, awaitPromise: true }); await sleep(o.after ?? 1200) }
  writeFileSync(join(out, name + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  const missing = JSON.parse((await send('Runtime.evaluate', { expression: 'JSON.stringify([...new Set(window.__missing || [])])' })).result.value)
  console.log(`${name} → ${join(out, name + '.png')}${missing.length ? `\n  no sample for: ${missing.join(', ')}` : ''}`)
}
ws.close()
server.close()
await new Promise((r) => { browser.once('exit', r); browser.kill() })
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* Chrome still letting go of it; the system clears its temp folder */ }
process.exit(0)
