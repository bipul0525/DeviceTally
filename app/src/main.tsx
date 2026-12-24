import './px'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import './styles.css'
import './panels.css'
import { ErrorState, FallbackNote, MainWindow, type Modules } from './window'
import { againstUsual, changeFrom, Logo, ramp, Share, StateMark, usualOf } from './ui'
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
  unpriced?: string[] // models used that have no price on the server: the cost is short by them
  previous_tokens: number
  by_tool: { key: string; label: string; tokens: number; cost: number }[]
  by_device: { id: string; name: string; chip: number; tokens: number; last_seen: number | null }[]
  fallback?: string
}

// Three digits that matter, as in the window: 460M, 36.3M, 1.28B.
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 })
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
  // Today is read against a usual day (the window's number), a longer range against the one before.
  const usual = range === 'today' && daily ? usualOf(daily) : 0
  const change = data && range !== 'today' ? changeFrom(data.tokens, data.previous_tokens) : null
  const [, , words] = RANGES.find(([k]) => k === range)!
  const before = range === '7d' ? 'the 7 days before' : 'the 30 days before'
  // The computers that used anything in the range; the rest are one quiet line.
  const devices = (data?.scope === 'all' ? data.by_device : []).filter((d) => d.tokens > 0)
  const idle = data?.scope === 'all' ? data.by_device.length - devices.length : 0
  const shown = daily && (range === '30d' ? daily : daily.slice(-7))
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
      <span class="pp-take num" title={data?.unpriced?.length ? `Not counted in the cost: ${data.unpriced.join(', ')} (no price known)` : undefined}>Tokens {words}{data && usual > 0 ? ` · ${againstUsual(data.tokens, usual).replace(/^A/, 'a')}` : ''}{data && data.cost > 0 ? ` · ${data.unpriced?.length ? 'at least ' : ''}${usd(data.cost)} at API prices` : ''}</span>
      {shown && shown.length > 1 && <Trend values={shown.map((d) => d.tokens)} height={full ? 60 : 52} label="Tokens per day" format={(v, i) => `${dayName(shown[i].day)} · ${brief.format(v)}`} />}
      {full && shown && shown.length > 1 && <DayStrip days={shown.map((d) => ({ day: d.day, value: d.tokens }))} format={(v) => `${fmt(v)} tokens`} />}
      {!full && <PlanLimits compact />}
    </div>
    {full && <PlanLimits />}
    {full && data && data.by_tool.length > 1 && (
      <div class="tile wide">
        <span class="tile-label">By tool</span>
        <Share parts={data.by_tool.map((t, i) => ({ label: t.label, value: t.tokens, color: ramp(i) }))} />
      </div>
    )}
    {devices.length > 0 && devices.length + idle > 1 && (
      <div class="tile wide">
        <span class="tile-label">Computers{idle > 0 && ` · ${idle} more with nothing ${words}`}</span>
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
  // Always 30: a usual day is the same number as in the window. The chart shows the range's own days.
  const days = 30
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

/** The app's icon with the notice's state on its corner, as a system banner shows an app:
 *  a filled badge (green check, amber "!", blue turning arc). */
function NoteIcon({ state, size = 40 }: { state: string; size?: number }) {
  return (
    <span class="note-icon" style={{ width: size, height: size }}>
      <img src="/icon.png" width={size} height={size} alt="" draggable={false} />
      {state && <StateBadge state={state} />}
    </span>
  )
}

/** A notice's state as a filled badge: `solo` when it stands by itself (not on the icon's corner). */
function StateBadge({ state, solo }: { state: string; solo?: boolean }) {
  const px = solo ? 14 : 10
  return (
    <i class={`note-badge ${state}${solo ? ' solo' : ''}`} role="img" aria-label={state === 'waiting' ? 'Needs you' : state === 'done' ? 'Done' : state === 'failed' ? 'Failed' : 'Working'}>
      <svg width={px} height={px} viewBox="0 0 12 12" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        {state === 'waiting' ? <path d="M6 2.2v4.6M6 9.7v.1" /> : state === 'done' ? <path d="M2.2 6.5l2.6 2.6 5-5.6" /> : state === 'failed' ? <path d="M3 3l6 6M9 3l-6 6" /> : <><circle cx="6" cy="6" r="4.2" stroke-opacity=".35" /><path d="M6 1.8a4.2 4.2 0 0 1 4.2 4.2" /></>}
      </svg>
    </i>
  )
}

/** What a notice is about → its label on the island and its badge (a state's shape and colour).
 *  The keys are the app's (`Extra.what`): an alert's kind, or what `devicetally notify` said. */
const WHAT: Record<string, [label: string, badge: string]> = {
  done: ['Done', 'done'], needs_you: ['Needs you', 'waiting'], long: ['Long task', 'working'], limit: ['Plan limit', 'waiting'],
  stuck: ['Stuck', 'waiting'], conflict: ['Same file', 'waiting'], digest: ['Today', 'done'], recap: ['While away', 'done'],
  disk: ['Disk', 'waiting'], device: ['Computer', 'waiting'], ok: ['Finished', 'done'], failed: ['Failed', 'failed'], note: ['Note', ''],
}

/** DeviceTally's own notification (macOS refuses system ones for apps without a paid signature):
 *  the state's shape (or the mark), a title, one line, how long it took when the alert says so. */
function NoticeCard() {
  const q = new URLSearchParams(location.search)
  // `what`: what it is about (its label and badge); `more`: how many other notices wait behind it;
  // `session`: a permission prompt's agent, for its Go.
  type Notice = { title: string; body: string; kind?: string; h?: number; what?: string; more?: number; session?: string }
  const [n, setN] = useState<Notice | null>(q.get('t') ? { title: q.get('t')!, body: q.get('b') ?? '', kind: q.get('k') ?? '', h: Number(q.get('h')) || 60, what: q.get('w') ?? '', more: Number(q.get('m')) || 0, session: q.get('s') ?? '' } : null)
  // The island (a Mac with a notch): open once drawn closed, so it grows out of the notch; back
  // into it when the app says the notice is over.
  const [open, setOpen] = useState(false)
  // The pointer is on the card (from the app: this window gets no hover of its own on macOS).
  const [hover, setHover] = useState(false)
  // A notice that comes while the island is open changes it over (a bump, `swap`); `gen` remounts
  // the island already open, so that plays. From closed it opens a moment later: the app shows the
  // kept window just after telling it, and the opening should not start out of sight.
  const [gen, setGen] = useState(0)
  const isOpen = useRef(false)
  useEffect(() => { isOpen.current = open }, [open])
  useEffect(() => {
    let later = 0
    const u = listen<Notice>('dt:card', (e) => {
      setN(e.payload)
      if (isOpen.current) { setGen((g) => g + 1); return }
      setGen(0)
      clearTimeout(later)
      later = window.setTimeout(() => setOpen(true), 40)
    })
    const out = listen('dt:card-out', () => { clearTimeout(later); setOpen(false) })
    const over = listen<boolean>('dt:card-hover', (e) => setHover(e.payload))
    // (Needs the card's own permission file, capabilities/card.json: without it nothing is heard.)
    over.catch((err) => invoke('debug_note', { text: `listen failed: ${err}` }))
    const t = setTimeout(() => setOpen(true), 60)
    return () => { clearTimeout(t); clearTimeout(later); u.then((f) => f()); out.then((f) => f()); over.then((f) => f()) }
  }, [])
  if (!n) return null
  // A small switch on every notice: to the side (top right), or back under the notch.
  const side = q.get('p') !== 'notch'
  const move = (
    <button class="pp-note-x pp-note-move" aria-label={side ? 'Show notifications at the top centre' : 'Show notifications at the top right'} title={side ? 'Show notifications at the top centre' : 'Show notifications at the top right'}
      onClick={(e) => { e.stopPropagation(); invoke('set_notice_place', { place: side ? '' : 'side' }) }}><Icon k={side ? 'centre' : 'side'} size={11} /></button>
  )
  // What it is about, said by the app (`what`): its label on the island and its badge. Without
  // one (a sample, an older caller) the title says it.
  const about = WHAT[n.what ?? '']
  const state = about ? about[1] : /needs you/i.test(n.title) ? 'waiting' : /finished/i.test(n.title) ? 'done' : /has worked/i.test(n.title) ? 'working' : ''
  const took = /^(.*) · (?:took|waiting) (\d+ (?:min|s|h))\b(.*)$/.exec(n.body)
  const text = <div class="pp-note-text"><b>{n.title}</b><span>{took ? took[1] + took[3] : n.body}</span></div>
  // A "done" whose tests failed, or ran before later edits, is not shown as a plain green check.
  const doubt = state === 'done' ? (/tests failed/.test(n.body) ? 'Tests failed' : /tests ran before/.test(n.body) ? 'Tests stale' : '') : ''
  const mark = <NoteIcon state={doubt ? 'waiting' : state} />
  // A notice about an agent ("agent:<session>") can take you to the window that session runs in
  // (macOS): its editor window, or its terminal app. The notch's hover has one per agent.
  const mac = navigator.userAgent.includes('Mac')
  const session = mac ? /^agent:(.+)$/.exec(n.kind ?? '')?.[1] : undefined
  // A click never opens DeviceTally's own window: on a notice about an agent it goes to that
  // agent (the whole notice, and its Go button); a notice whose details are on a screen of
  // DeviceTally has an Open button for that ("open:<tab>"); anywhere else a click does nothing.
  const goNow = (id: string) => (e: Event) => {
    e.stopPropagation()
    invoke('debug_note', { text: `Go pressed for ${id}` })
    // Where it runs isn't known yet (learned at the session's next prompt): the notice says so.
    invoke<boolean>('focus_agent', { id }).then((went) => { if (went) invoke('card_action', { open: false }) },
      (err) => invoke('show_notice', { title: "Can't go there yet", body: String(err), kind: '' }))
  }
  const goTo = (id: string, name = 'this agent') => (
    <button class="note-go" aria-label={`Go to ${name}'s window`} title={`Go to ${name}'s window`} onClick={goNow(id)}>Go<Icon k="jump" size={11} /></button>
  )
  const opens = /^open:/.test(n.kind ?? '')
  const go = session ? goTo(session)
    : opens ? <button class="note-go" aria-label="Open in DeviceTally" title="Open in DeviceTally" onClick={(e) => { e.stopPropagation(); invoke('card_action', { open: true }) }}>Open<Icon k="jump" size={11} /></button>
    : null
  // The notice's own click: to its agent; the Mission Control hint opens that setting.
  const bodyClick = session ? goNow(session) : n.kind === 'spaces' ? () => { invoke('card_action', { open: true }) } : undefined
  if (q.get('p') === 'island') {
    // The row beside the notch: the app's icon and what kind of notice on the left; how long it took, the place
    // switch and close on the right. Below the notch: the notice itself.
    // (`ask` is whether this is a permission prompt, not its number: the sample in Alerts is number 0.)
    const ask = !!n.kind?.startsWith('approve:')
    const answer = (a: string) => invoke('card_answer', { id: Number(n.kind!.slice(8)), answer: a })
    const kind = ask || doubt ? 'waiting' : state
    const label = ask ? 'Permission' : n.kind === 'update' ? 'Update' : doubt ? doubt : about ? about[0] : state === 'waiting' ? 'Needs you' : state === 'done' ? 'Done' : state === 'working' ? 'Working' : 'DeviceTally'
    // A permission prompt's command: beside the buttons while it is short, else the whole of it
    // below them. The app decides (`ask_lines`) and sizes the island for that many lines; the
    // command is cut with "…" at exactly those, so nothing is ever cut without a sign.
    const lines = ask ? Math.max(0, Math.round(((n.h ?? 60) - 74) / 16)) : 0
    const tall = lines > 0
    const stop = (f: () => void) => (e: Event) => { e.stopPropagation(); f() }
    // The notch's hover: every agent in a row of its own (the body is the rows), each with its Go.
    type AgentRow = { id: string; state: string; project: string; prompt: string }
    let agents: AgentRow[] | null = null
    if (n.kind?.startsWith('glance')) { try { agents = JSON.parse(n.body) as AgentRow[] } catch { agents = [] } }
    const LABEL: Record<string, string> = { waiting: 'Needs you', working: 'Working', done: 'Done' }
    // Off this list: until it needs you, finishes or starts something new (DeviceTally keeps it).
    const hideRow = (a: AgentRow) => (
      <button class="isl-x" aria-label={`Take ${a.project || 'this agent'} off this list`} title={a.state === 'done' ? 'Take it off this list' : 'Take it off this list until it finishes or needs you'}
        onClick={stop(() => invoke('glance_hide', { id: a.id }))}><Icon k="close" size={9} /></button>
    )
    // Others wait behind this one (a permission prompt keeps the island until it is answered).
    const more = n.more ? <i class="isl-more" title={`${n.more} more ${n.more === 1 ? 'notice waits' : 'notices wait'} behind this one`}>+{n.more}</i> : null
    const controls = (
      <span class="isl-r">
        {more}
        {took && !agents && <span class="num">{took[2]}</span>}
        <button class="isl-btn" aria-label="Show notifications at the top right" title="Show notifications at the top right" onClick={stop(() => invoke('set_notice_place', { place: 'side' }))}><Icon k="side" size={11} /></button>
        {n.kind !== 'update' && <button class="isl-btn" aria-label={ask ? 'Answer in the terminal instead' : 'Close'} title={ask ? 'Answer in the terminal instead' : 'Close'}
          onClick={stop(() => ask ? answer('terminal') : invoke('card_action', { open: false }))}><Icon k="close" size={11} /></button>}
      </span>
    )
    const shape = { '--h': `${n.h ?? 60}px` }
    if (agents) return (
      <div key={gen} class={`isl${open ? ' open' : ''}${hover ? ' hover' : ''}${gen ? ' swap' : ''}`} style={shape} role="alert" aria-label={n.title}>
        <div class="isl-clip"><div class="isl-in">
          <span class="isl-l"><img src="/icon.png" width="22" height="22" alt="" draggable={false} /><b>{agents.length > 1 ? 'Agents' : agents.length ? LABEL[agents[0].state] ?? 'Agent' : 'DeviceTally'}</b></span>
          {controls}
          {agents.length > 1 ? (
            <div class="isl-list">
              {agents.map((a) => a.state === 'more' ? (
                // More agents than rows: how many, and the screen that lists them all.
                <div class="isl-row" key="more">
                  <span class="isl-row-text"><span>{a.project} in DeviceTally</span></span>
                  <button class="note-go" onClick={stop(() => invoke('card_action', { open: true }))}>Open<Icon k="jump" size={11} /></button>
                </div>
              ) : a.state === 'done_all' ? (
                // The finished ones, as one row when there are many agents: clear them all at once.
                <div class="isl-row" key="done_all">
                  <StateBadge state="done" solo />
                  <span class="isl-row-text"><b>{a.project}</b><span>Finished; listed in DeviceTally</span></span>
                  <button class="note-go" title="Take the finished ones off this list" onClick={stop(() => invoke('glance_hide', { id: '' }))}>Clear</button>
                </div>
              ) : (
                <div class={mac ? 'isl-row go' : 'isl-row'} key={a.id} onClick={mac ? goNow(a.id) : undefined}>
                  <StateBadge state={a.state} solo />
                  <span class="isl-row-text"><b>{a.project || 'An agent'}</b>{a.prompt && <span>{a.prompt}</span>}</span>
                  <i class="isl-row-state">{LABEL[a.state]}</i>
                  {mac && goTo(a.id, a.project || 'this agent')}
                  {hideRow(a)}
                </div>
              ))}
            </div>
          ) : (
            <div class={agents[0] && mac ? 'isl-body go' : 'isl-body'} onClick={agents[0] && mac ? goNow(agents[0].id) : undefined}>
              {agents[0] && <StateBadge state={agents[0].state} solo />}
              <div class="pp-note-text"><b>{agents[0] ? agents[0].project || 'An agent' : n.title}</b><span>{agents[0] ? agents[0].prompt || LABEL[agents[0].state] : ''}</span></div>
              {agents[0] && <span class="isl-btns">{mac && goTo(agents[0].id, agents[0].project || 'this agent')}{hideRow(agents[0])}</span>}
            </div>
          )}
        </div></div>
      </div>
    )
    return (
      <div key={gen} class={`isl${open ? ' open' : ''}${hover ? ' hover' : ''}${gen ? ' swap' : ''}`} style={shape} role={ask ? 'alertdialog' : 'alert'} aria-label={n.title} title={ask ? n.body : undefined}
        onClick={ask || n.kind === 'update' ? undefined : bodyClick}>
        <div class="isl-clip"><div class="isl-in">
          <span class="isl-l"><img src="/icon.png" width="22" height="22" alt="" draggable={false} /><b>{label}</b></span>
          {controls}
          <div class={tall ? 'isl-body tall' : 'isl-body'}>
            {kind && <StateBadge state={kind} solo />}{tall ? <div class="pp-note-text"><b>{n.title}</b></div> : text}
            {ask ? <span class="isl-btns"><button class="primary" onClick={stop(() => answer('allow'))}>Allow</button><button onClick={stop(() => answer('deny'))}>Deny</button>
              {/* To read what led to it: its window comes forward, and only then is the prompt handed
                  back to it (if the window can't be found the prompt stays here, still answerable). */}
              {mac && n.session && <button class="note-go" aria-label="Answer it in its window" title="Answer it in its window" onClick={stop(() => { invoke<boolean>('focus_agent', { id: n.session }).then(() => answer('terminal'), () => {}) })}>Go<Icon k="jump" size={11} /></button>}</span>
              : n.kind === 'update' ? <span class="isl-btns"><button class="primary" onClick={stop(() => invoke('card_update', { install: true }))}>Update now</button><button onClick={stop(() => invoke('card_update', { install: false }))}>Later</button></span>
              : go ? <span class="isl-btns">{go}</span> : null}
            {tall && <code class="isl-cmd" style={{ WebkitLineClamp: lines, maxHeight: `${lines * 16}px` }}>{n.body}</code>}
          </div>
        </div></div>
      </div>
    )
  }
  // A permission prompt from Claude Code (approve here): Allow or Deny, or back to the terminal.
  if (n.kind?.startsWith('approve:')) {
    const answer = (a: string) => invoke('card_answer', { id: Number(n.kind!.slice(8)), answer: a })
    return (
      <div class={`pp-note${hover ? ' hover' : ''}`} role="alertdialog" aria-label={n.title} title={n.body}>
        <NoteIcon state="waiting" />{text}
        <span class="pp-note-btns">
          <button class="btn primary" onClick={() => answer('allow')}>Allow</button>
          <button class="btn" onClick={() => answer('deny')}>Deny</button>
        </span>
        <button class="pp-note-x" aria-label="Answer in the terminal instead" title="Answer in the terminal instead" onClick={() => answer('terminal')}><Icon k="close" size={11} /></button>{move}
      </div>
    )
  }
  if (n.kind === 'update') return (
    <div class={`pp-note${hover ? ' hover' : ''}`} role="alert">
      {mark}{text}
      <span class="pp-note-btns">
        <button class="btn primary" onClick={() => invoke('card_update', { install: true })}>Update now</button>
        <button class="btn" onClick={() => invoke('card_update', { install: false })}>Later</button>
      </span>
    </div>
  )
  return (
    <div class={`pp-note${hover ? ' hover' : ''}${bodyClick ? ' go' : ''}`} role="alert" onClick={bodyClick}>
      {mark}{text}
      {took && <span class="pp-note-took num">{took[2]}</span>}
      {go}
      <button class="pp-note-x" aria-label="Close" onClick={(e) => { e.stopPropagation(); invoke('card_action', { open: false }) }}><Icon k="close" size={11} /></button>{move}
    </div>
  )
}

const view = new URLSearchParams(location.search).get('view')
// Notifications as a glass capsule at the top centre (Alerts → Where notifications show).
if (new URLSearchParams(location.search).get('p') === 'notch') {
  document.documentElement.dataset.place = 'notch'
  // macOS: the window hangs from above the screen through the menu bar; the notice sits below that.
  document.documentElement.style.setProperty('--notch-top', `${Number(new URLSearchParams(location.search).get('n')) || 0}px`)
}
if (new URLSearchParams(location.search).get('p') === 'island') {
  const q = new URLSearchParams(location.search)
  document.documentElement.dataset.place = 'island'
  document.documentElement.style.setProperty('--nt', `${Number(q.get('n')) || 32}px`)
  document.documentElement.style.setProperty('--nw', `${Number(q.get('nw')) || 190}px`)
}
// The update logic lives beside the menu-bar panel (always loaded, whichever panel shows).
// The stylesheet shapes itself per system (the sidebar is the system's own material on macOS).
document.documentElement.dataset.os = navigator.userAgent.includes('Mac') ? 'mac' : navigator.userAgent.includes('Windows') ? 'win' : 'linux'
render(view === 'main' ? <MainWindow /> : view === 'card' ? <NoticeCard /> : <Popover />, document.getElementById('app')!)
