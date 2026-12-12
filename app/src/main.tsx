import './px'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import './styles.css'
import './panels.css'
import { ErrorState, FallbackNote, MainWindow, type Modules } from './window'
import { Logo, ramp, Share, StateMark } from './ui'
import { DayStrip, PaceBar, RankRows, Trend } from './charts'
import { UpdateNote } from './updates'
import { listen } from '@tauri-apps/api/event'
import { AgentRows, Icon, ModulePanel, ModuleStrips, PANEL_TITLE, Quiet, Shell, Skel, openTab, usePoll } from './panels'

type Summary = {
  scope: 'all' | 'device'
  device: { id: string; name: string; chip: number } | null
  by_model: { key: string; label: string; tokens: number; cost: number }[]
  range: { days: number }
  tokens: number
  cost: number
  previous_tokens: number
  by_tool: { key: string; label: string; tokens: number; cost: number }[]
  by_device: { id: string; name: string; chip: number; tokens: number; last_seen: number | null }[]
  fallback?: string
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 })
const whole = new Intl.NumberFormat('en')
const fmt = (n: number) => (n < 10_000 ? whole.format(n) : compact.format(n))
const brief = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }) // chart read-outs
const usd = (n: number) => new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' }).format(n)
const ago = (ts: number | null) => {
  if (!ts) return 'never'
  const m = (Date.now() - ts) / 60000
  return m < 2 ? 'now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`
}
const HOUR = 3600_000
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
/** A time within a day as a clock time, further away as its weekday. */
const soon = (t: number, now: number) => (Math.abs(t - now) < 24 * HOUR ? clock(t) : new Date(t).toLocaleDateString([], { weekday: 'short' }))
/** "Tue 9 Dec": short enough for a read-out at the edge of a chart. */
const dayName = (day: string) => { const d = new Date(`${day}T00:00:00`); return `${d.toLocaleDateString([], { weekday: 'short' })} ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}` }

// Device chips keep the dashboard's shapes (docs/dev/DESIGN.md motif), drawn in the text colour.
const SHAPES = [
  <circle cx="6" cy="6" r="5" />, <path d="M6 1l5 9H1z" />, <rect x="1.5" y="1.5" width="9" height="9" rx="1" />,
  <path d="M6 .8l5.2 5.2L6 11.2.8 6z" />, <circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" stroke-width="2.4" />,
  <rect x="1" y="3.5" width="10" height="5" rx="1" />,
]
const DeviceChip = ({ i }: { i: number }) => <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">{SHAPES[Math.max(0, i) % 6]}</svg>

const RANGES = [['today', 'Today', 'today'], ['7d', '7 d', 'in 7 days'], ['30d', '30 d', 'in 30 days']] as const
type Range = (typeof RANGES)[number][0]

type Win = { used: number; resets_at: number }
type Limits = { at: number; five_hour?: Win; seven_day?: Win }

/** Plan limits from Claude Code: how much of each window is used, against how much of its time has
 *  gone (the mark). A headline only when the pace says something: where it ends up, or when it runs
 *  out. `compact` is the two limits side by side, inside the usage tile of the combined panel. */
function PlanLimits({ compact }: { compact?: boolean }) {
  const [l, setL] = useState<Limits | null>(null)
  usePoll(() => { invoke<Limits | null>('plan_limits').then(setL, () => {}) }, 30_000)
  const now = Date.now()
  const rows = ([['5 hours', '5-hour', l?.five_hour, 5 * HOUR], ['Week', 'Weekly', l?.seven_day, 7 * 24 * HOUR]] as const).flatMap(([name, adj, w, len]) => {
    if (!w) return []
    const live = w.resets_at > now
    const used = live ? Math.max(0, w.used) / 100 : 0, pace = live ? Math.max(0, Math.min(1, 1 - (w.resets_at - now) / len)) : 0
    // Where this pace ends: a share of the limit at the reset, or the time it runs out before that.
    const end = live && pace >= 0.1 && used > 0 ? used / pace : 0
    const out = end >= 1 && used < 1 ? w.resets_at - len + (now - (w.resets_at - len)) / used : 0
    return [{ name, adj, used, pace, end, out, resets: live ? soon(w.resets_at, now) : '' }]
  })
  if (!rows.length) return null
  const worst = rows.reduce((a, b) => (b.end > a.end ? b : a))
  const urgent = worst.used >= 1 ? `${worst.adj} limit is used up` : worst.out ? `${worst.adj} limit runs out about ${soon(worst.out, now)}` : ''
  const head = urgent || (worst.end >= 0.75 ? `On pace for ${Math.round(worst.end * 100)}% of the ${worst.adj.toLowerCase()} limit` : '')
  const bars = rows.map((r) => (
    <div class="pp-limit" key={r.name} title={compact && r.resets ? `Resets ${r.resets}` : undefined}>
      <span>{compact ? `${r.adj} limit` : r.name}</span><span class="num"><b>{Math.round(r.used * 100)}%</b>{!compact && r.resets && ` · resets ${r.resets}`}</span>
      <PaceBar used={r.used} pace={r.pace} />
    </div>
  ))
  if (compact) return <div class="pp-limits">{urgent && <span class="pp-limits-head clip">{urgent}</span>}<div class="pp-pair">{bars}</div></div>
  return <div class="tile wide pp-limits"><span class="tile-label">Plan limits</span>{head && <span class="pp-limits-head clip">{head}</span>}{bars}</div>
}

type DayTokens = { day: string; tokens: number }

/** Usage: one number for the range, the days behind it, plan limits, and who and what used it. */
function Usage({ full, range, setRange, data, daily }: { full: boolean; range: Range; setRange: (r: Range) => void; data: Summary | null; daily: DayTokens[] | null }) {
  const change = data && data.previous_tokens ? Math.round(((data.tokens - data.previous_tokens) / data.previous_tokens) * 100) : null
  const [, , words] = RANGES.find(([k]) => k === range)!
  const before = range === 'today' ? 'yesterday' : range === '7d' ? 'the 7 days before' : 'the 30 days before'
  const devices = data?.scope === 'all' ? data.by_device : []
  return <>
    {data?.fallback && <FallbackNote error={data.fallback} />}
    <div class="tile wide pp-usage">
      <div class="pp-usage-top">
        {data
          ? <span class="pp-hero num">{fmt(data.tokens)}{change !== null && <small class="pp-delta" title={`Against ${before}`}>{change >= 0 ? '↑' : '↓'}{Math.abs(change)}%</small>}</span>
          : <Skel h={29} w="96px" />}
        <div class="seg pp-seg" role="group" aria-label="Range">
          {RANGES.map(([k, l]) => <button key={k} aria-pressed={range === k} onClick={() => setRange(k)}>{l}</button>)}
        </div>
      </div>
      <span class="pp-take num">Tokens {words}{data && data.cost > 0 ? ` · ${usd(data.cost)} at API prices` : ''}</span>
      {daily && daily.length > 1 && <Trend values={daily.map((d) => d.tokens)} height={full ? 60 : 52} label="Tokens per day" format={(v, i) => `${dayName(daily[i].day)} · ${brief.format(v)}`} />}
      {full && daily && daily.length > 1 && <DayStrip days={daily.map((d) => ({ day: d.day, value: d.tokens }))} format={(v) => `${fmt(v)} tokens`} />}
      {!full && <PlanLimits compact />}
    </div>
    {full && <PlanLimits />}
    {full && data && data.by_tool.length > 1 && (
      <div class="tile wide">
        <span class="tile-label">By tool</span>
        <Share parts={data.by_tool.map((t, i) => ({ label: t.label, value: t.tokens, color: ramp(i) }))} />
      </div>
    )}
    {devices.length > 1 && (
      <div class="tile wide">
        <span class="tile-label">Computers</span>
        <RankRows items={devices.slice(0, 5).map((d) => {
          const state = !d.last_seen ? 'offline' : Date.now() - d.last_seen < 15 * 60000 ? 'online' : Date.now() - d.last_seen < 86400000 ? 'idle' : 'offline'
          return { key: d.id, value: d.tokens, text: fmt(d.tokens), title: `${d.name}: last seen ${ago(d.last_seen)}`, label: <><DeviceChip i={d.chip} />{d.name}<i class={`pp-seen ${state}`} role="img" aria-label={state} /></> }
        })} />
        {devices.length > 5 && <button class="pp-more" onClick={() => openTab('devices')}>{devices.length - 5} more<Icon k="go" size={12} /></button>}
      </div>
    )}
  </>
}

/** The usage panel ("tokens") and the combined one ("all": agents, usage, this computer). */
function UsagePanel({ all, mods }: { all: boolean; mods: Modules | null }) {
  const [range, setRange] = useState<Range>('today')
  const [data, setData] = useState<Summary | null>(null)
  const [daily, setDaily] = useState<DayTokens[] | null>(null)
  const [error, setError] = useState('')
  const [n, setN] = useState(0)
  const on = !!mods?.usage

  useEffect(() => {
    let live = true
    if (!on) return
    const load = () => invoke<Summary>('summary', { range }).then((d) => live && (setData(d), setError('')), (e) => live && setError(String(e)))
    load()
    // Every 30 s while the popover is open (docs/dev/DESIGN.md: freshness); also when it is shown again.
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 30_000)
    const onShow = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', onShow)
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', onShow) }
  }, [range, n, on])

  // The days behind the number: asked once per opening (not on the 30 s tick; it is a server read).
  const days = range === '30d' ? 30 : 7
  useEffect(() => {
    let live = true
    if (!on) return
    const load = () => document.visibilityState === 'visible' && invoke<{ daily?: DayTokens[] }>('api', { method: 'GET', path: `/overview?days=${days}`, body: null }).then((o) => live && setDaily(o?.daily ?? []), () => {})
    load()
    document.addEventListener('visibilitychange', load)
    return () => { live = false; document.removeEventListener('visibilitychange', load) }
  }, [days, n, on])

  const title = all ? 'DeviceTally' : 'Usage'
  const update = <UpdateNote open={() => invoke('open_settings')} />
  if (error === 'signed_out' || error === 'not_set_up' || error === 'device_revoked') {
    const gone = error === 'device_revoked'
    return (
      <Shell title={title} right={update}>
        <Quiet mark={<Logo size={34} />} title={gone ? 'This computer was disconnected' : 'Connect this computer'} action={<button class="btn primary" onClick={() => invoke('open_settings')}>Connect</button>}>
          {gone ? 'It was removed from your DeviceTally server. Connect it again to see its usage.' : 'Use a code from your DeviceTally admin (Devices, Add device).'}
        </Quiet>
      </Shell>
    )
  }
  // The server can't answer: the usage part says so; agents and this computer are read here and stay.
  const failed = error && <ErrorState error={error} retry={() => setN(n + 1)} />
  return (
    <Shell title={title} right={update}>
      {all && <AgentRows />}
      {failed ? (all ? <div class="tile wide">{failed}</div> : failed)
        : on ? <Usage full={!all} range={range} setRange={setRange} data={data} daily={daily} />
        : !all && mods && <Quiet mark={<StateMark state="idle" size={26} />} title="Usage is turned off">Turn it on in Settings to count tokens here.</Quiet>}
      {all && mods?.system !== false && <ModuleStrips storage={!!mods?.storage} />}
    </Shell>
  )
}

function Popover() {
  // Which menu-bar item was clicked: one module's panel, "tokens", or "all" (combined item).
  const [panel, setPanel] = useState('')
  useEffect(() => {
    invoke<string>('current_panel').then((p) => setPanel(p || 'all'), () => setPanel('all'))
    const un = listen<string>('dt:panel', (e) => setPanel(e.payload))
    return () => { un.then((f) => f()) }
  }, [])
  const [mods, setMods] = useState<Modules | null>(null)
  useEffect(() => { invoke<Modules>('get_modules').then(setMods, () => {}) }, [])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && getCurrentWindow().hide()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  if (!panel) return <div class="pop" />
  if (PANEL_TITLE[panel]) return <ModulePanel key={panel} panel={panel} />
  return <UsagePanel key={panel} all={panel !== 'tokens'} mods={mods} />
}

/** DeviceTally's own notification (macOS refuses system ones for apps without a paid signature):
 *  the state's shape (or the mark), a title, one line, how long it took when the alert says so. */
function NoticeCard() {
  const q = new URLSearchParams(location.search)
  const [n, setN] = useState<{ title: string; body: string; kind?: string } | null>(q.get('t') ? { title: q.get('t')!, body: q.get('b') ?? '', kind: q.get('k') ?? '' } : null)
  useEffect(() => { const u = listen<{ title: string; body: string; kind?: string }>('dt:card', (e) => setN(e.payload)); return () => { u.then((f) => f()) } }, [])
  if (!n) return null
  const state = /needs you/i.test(n.title) ? 'waiting' : /finished/i.test(n.title) ? 'done' : /has worked/i.test(n.title) ? 'working' : ''
  const took = /^(.*) · (?:took|waiting) (\d+ (?:min|s|h))\b(.*)$/.exec(n.body)
  const text = <div class="pp-note-text"><b>{n.title}</b><span>{took ? took[1] + took[3] : n.body}</span></div>
  const mark = state ? <span class={`pp-note-mark ${state}`}><StateMark state={state} size={17} /></span> : <Logo size={34} />
  if (n.kind === 'update') return (
    <div class="pp-note" role="alert">
      {mark}{text}
      <span class="pp-note-btns">
        <button class="btn primary" onClick={() => invoke('card_update', { install: true })}>Update now</button>
        <button class="btn" onClick={() => invoke('card_update', { install: false })}>Later</button>
      </span>
    </div>
  )
  return (
    <div class="pp-note" role="alert" onClick={() => invoke('card_action', { open: true })}>
      {mark}{text}
      {took && <span class="pp-note-took num">{took[2]}</span>}
      <button class="pp-note-x" aria-label="Close" onClick={(e) => { e.stopPropagation(); invoke('card_action', { open: false }) }}><Icon k="close" size={11} /></button>
    </div>
  )
}

const view = new URLSearchParams(location.search).get('view')
// The update logic lives beside the menu-bar panel (always loaded, whichever panel shows).
// The stylesheet shapes itself per system (the sidebar is the system's own material on macOS).
document.documentElement.dataset.os = navigator.userAgent.includes('Mac') ? 'mac' : navigator.userAgent.includes('Windows') ? 'win' : 'linux'
render(view === 'main' ? <MainWindow /> : view === 'card' ? <NoticeCard /> : <Popover />, document.getElementById('app')!)
