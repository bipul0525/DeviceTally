// One panel per menu-bar item (like Stats): clicking Network shows only network, and so on.
// Live while open (every 2 s), nothing read while closed. Every panel has the same shell: a 44 px
// header (mark, title, a state on the right), tiles in the body, a 36 px footer (open the app,
// settings, more). Each panel leads with one graphic that answers its question at a glance.
import { invoke } from '@tauri-apps/api/core'
import { getVersion } from '@tauri-apps/api/app'
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { AwayRecap, proofText, stretches, toCheck, useChecked, type Detail, type Finished, type Live } from './agents'
import { BatteryGlyph, DotStrip, Mirror, RankRows, Rings, Tile, Trend } from './charts'
import { Chip, dayStart, INK_BAR, late, Logo, merge, Meter, PAUSE, StateMark, short, span } from './ui'
import { freeable } from './storage'

export type Stats = {
  cpu: number; mem_used: number; mem_total: number; disk_free: number; disk_total: number; net_down: number; net_up: number; net_total_down: number; net_total_up: number
  battery: number | null; charging: boolean; cpu_temp: number | null; uptime: number
  net_iface: string; local_ip: string; battery_health: number | null; battery_cycles: number | null; battery_watts: number | null; battery_minutes: number | null
}
export type Point = { t: number; cpu: number; down: number; up: number; mem: number; temp: number | null }
export type Proc = { name: string; cpu: number; mem: number }
type Changes = Parameters<typeof stretches>[0]
type Stretch = { from: number; to: number; state: 'working' | 'waiting' }

const HOUR = 3600_000, DAY = 24 * HOUR
export const gb = (b: number) => `${(b / 1e9).toFixed(b >= 100e9 ? 0 : 1)} GB`
const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`)
const total = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(b >= 100e9 ? 0 : b >= 10e9 ? 1 : 2)} GB` : `${Math.round(b / 1e6)} MB`)
const rateParts = (b: number): [string, string] => (b >= 1e6 ? [(b / 1e6).toFixed(1), 'MB/s'] : b >= 1e3 ? [String(Math.round(b / 1e3)), 'KB/s'] : [String(Math.round(b)), 'B/s'])
export const rate = (b: number) => rateParts(b).join(' ')
const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`)
/** "3 d 5 h" with the units set small, for a tile's number. */
const Uptime = ({ s }: { s: number }) => (s >= 86400 ? <>{Math.floor(s / 86400)}<small>d</small> {Math.floor((s % 86400) / 3600)}<small>h</small></> : <>{Math.floor(s / 3600)}<small>h</small> {Math.floor((s % 3600) / 60)}<small>min</small></>)
const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const back = (t: number) => { const s = Math.round((Date.now() - t) / 1000); return s < 4 ? 'now' : s < 90 ? `${s} s ago` : `${Math.round(s / 60)} min ago` }
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const INK = 'color-mix(in srgb, var(--fg) 62%, transparent)'

/** Opens the main window on a tab. */
export const openTab = (tab: string) => (tab === 'agents' ? invoke('open_dashboard') : invoke('open_tab', { tab }))

/** Runs `load` now, every `ms` while the panel is showing, and when it is shown again. */
export function usePoll(load: () => void, ms: number, deps: unknown[] = []) {
  useEffect(() => {
    const run = () => { if (document.visibilityState === 'visible') load() }
    run()
    const t = setInterval(run, ms)
    document.addEventListener('visibilitychange', run)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', run) }
  }, deps)
}

/** Live stats, history and (optionally) top processes, refreshed every 2 s while visible. */
export function useLive(procs?: 'cpu' | 'mem') {
  const [s, setS] = useState<Stats | null>(null)
  const [h, setH] = useState<Point[]>([])
  const [p, setP] = useState<Proc[]>([])
  usePoll(() => {
    invoke<Stats>('system_stats').then(setS, () => {})
    invoke<Point[]>('stats_history').then((r) => setH(r ?? []), () => {})
    if (procs) invoke<Proc[]>('top_processes', { by: procs }).then((r) => setP(r ?? []), () => {})
  }, 2000, [procs])
  return { s, h, p }
}

// ---------- Shell ----------

const Svg = ({ children, size = 16 }: { children: ComponentChildren; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{children}</svg>
)
const ICON: Record<string, ComponentChildren> = {
  gear: <g transform="scale(0.6667)" stroke-width="2"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></g>,
  more: <><circle cx="3.2" cy="8" r="1.1" fill="currentColor" stroke="none" /><circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none" /><circle cx="12.8" cy="8" r="1.1" fill="currentColor" stroke="none" /></>,
  go: <path d="M6 3.5L10.5 8 6 12.5" />,
  again: <><path d="M13 8a5 5 0 1 1-1.5-3.6" /><path d="M13 2.4v2.8h-2.8" /></>,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  // Where notifications show: a screen with a mark at its top centre, or at its top right.
  centre: <><rect x="2" y="3.5" width="12" height="9" rx="2" /><path d="M6.5 6.5h3" /></>,
  side: <><rect x="2" y="3.5" width="12" height="9" rx="2" /><path d="M9.5 6.5h2" /></>,
  jump: <path d="M6 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V10M9 2h5v5M14 2L7.5 8.5" />,
  cpu: <><rect x="4" y="4" width="8" height="8" rx="1.6" /><path d="M6.5 1.6V4M9.5 1.6V4M6.5 12v2.4M9.5 12v2.4M1.6 6.5H4M1.6 9.5H4M12 6.5h2.4M12 9.5h2.4" /></>,
  mem: <><rect x="1.6" y="4.4" width="12.8" height="6.4" rx="1.4" /><path d="M4.6 6.9v1.4M8 6.9v1.4M11.4 6.9v1.4M3.6 10.8v2M8 10.8v2M12.4 10.8v2" /></>,
  net: <path d="M5 13V3.4M2.4 6L5 3.4 7.6 6M11 3v9.6M8.4 10l2.6 2.6 2.6-2.6" />,
  disk: <><rect x="1.8" y="3" width="12.4" height="10" rx="2.2" /><path d="M1.8 9.4h12.4M11.4 11.2h.1" /></>,
  battery: <><rect x="1.4" y="4.6" width="11.4" height="6.8" rx="2" /><path d="M14.6 7v2" /><rect x="3.3" y="6.5" width="5.2" height="3" rx=".7" fill="currentColor" stroke="none" /></>,
}
export const Icon = ({ k, size }: { k: string; size?: number }) => <Svg size={size}>{ICON[k]}</Svg>

/** The foot of every panel: into the app on the left, settings and the rest on the right. */
function Footer() {
  const [open, setOpen] = useState(false)
  const [about, setAbout] = useState('')
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    if (!about) Promise.all([getVersion(), invoke<string>('local_build')]).then(([v, local]) => setAbout(`Version ${v}${local ? ` · local build (${local})` : ''}`), () => {})
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    // Escape closes the menu first; the panel's own Escape (hide) does not see it.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', away); window.removeEventListener('keydown', key, true) }
  }, [open])
  return (
    <footer class="pp-foot">
      <button class="pp-open" onClick={() => invoke('open_dashboard')}>Open DeviceTally</button>
      <button class="pp-ic" title="Settings" aria-label="Settings" onClick={() => invoke('open_settings')}><Icon k="gear" /></button>
      <span ref={box} class="pp-more-box">
        <button class="pp-ic" title="More" aria-label="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon k="more" /></button>
        {open && (
          <div class="pp-menu" role="menu">
            <button role="menuitem" onClick={() => invoke('quit')}>Quit DeviceTally<small>Tracking keeps working</small></button>
            {about && <span class="pp-menu-note num">{about}</span>}
          </div>
        )}
      </span>
    </footer>
  )
}

/** The frame of every panel. */
export function Shell({ title, right, children }: { title: string; right?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class="pop">
      <header class="pp-head"><Logo size={20} /><h1>{title}</h1>{right && <span class="pp-head-r">{right}</span>}</header>
      <div class="pop-body">{children}</div>
      <Footer />
    </div>
  )
}

/** A still placeholder with the shape of what is coming. */
export const Skel = ({ h, w }: { h: number; w?: string }) => <div class="skel pp-skel" style={{ height: h, width: w }} aria-label="Loading" />
/** An empty or blocked panel: one shape, one line, at most one thing to do. */
export function Quiet({ mark, title, children, action }: { mark?: ComponentChildren; title?: string; children?: ComponentChildren; action?: ComponentChildren }) {
  return <div class="pp-quiet">{mark}{title && <strong>{title}</strong>}{children && <span>{children}</span>}{action}</div>
}
const Label = ({ children, right }: { children: ComponentChildren; right?: ComponentChildren }) => <span class="tile-label pp-label">{children}{right && <span class="pp-label-r">{right}</span>}</span>
/** A number with its unit set smaller. */
const Num = ({ v, unit }: { v: ComponentChildren; unit?: string }) => <span class="pp-hero num">{v}{unit && <small>{unit}</small>}</span>

// ---------- Agents ----------

const toolName = (t: string) => (t === 'codex' ? 'Codex' : 'Claude Code')
const place = (project: string, tool: string) => project || toolName(tool)
const timer = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}` }
const WINDOW = (tokens: number) => (tokens > 200_000 ? 1_000_000 : 200_000)
const when = (at: number, now: number) => {
  const d = Math.round((startOfDay(now) - startOfDay(at)) / DAY)
  return d <= 0 ? hm(at) : d === 1 ? 'Yesterday' : d < 7 ? new Date(at).toLocaleDateString([], { weekday: 'short' }) : new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })
}
/** Overlapping stretches joined: the time when at least one agent was in that state. */
function joined(segs: Stretch[], state: Stretch['state']): Stretch[] {
  const out: Stretch[] = []
  for (const x of segs.filter((s) => s.state === state).sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1]
    if (last && x.from <= last.to) last.to = Math.max(last.to, x.to); else out.push({ from: x.from, to: x.to, state })
  }
  return out
}

/** A stretch of time as one bar: blue where agents worked, amber where they waited for you. */
function Lane({ segs, from, to, label, small }: { segs: Stretch[]; from: number; to: number; label: string; small?: boolean }) {
  const w = Math.max(1, to - from)
  return (
    <div class={`ribbon${small ? ' pp-lane' : ''}`} role="img" aria-label={label}>
      {segs.map((s, i) => (
        <i key={i} class={s.state} style={{ left: `${(Math.max(0, s.from - from) / w) * 100}%`, width: `max(2px, ${((s.to - Math.max(from, s.from)) / w) * 100}%)` }}
          title={`${s.state === 'waiting' ? 'Waiting for you' : 'Working'} ${hm(s.from)}–${hm(s.to)} · ${span(s.to - s.from)}`} />
      ))}
    </div>
  )
}

function AgentTile({ l, d, segs, now }: { l: Live; d?: Detail; segs: Stretch[]; now: number }) {
  const ctx = d?.context_tokens ?? 0, win = WINDOW(ctx)
  const doing = l.state === 'working' && d?.last?.tool ? d.last : null
  const context = ctx > 0 && (
    <span class="pp-ctx" title={`Context window: ${short(ctx)} of ${short(win)} tokens`}>
      Context<Meter parts={[{ value: ctx, color: ctx / win > 0.8 ? 'var(--c-wait)' : INK_BAR }]} max={win} /><span class="num">{Math.round((ctx / win) * 100)}%</span>
    </span>
  )
  return (
    <div class="tile wide pp-agent">
      <div class="pp-agent-top" title={toolName(l.tool)}>
        <StateMark state={l.state} />
        <b class="clip">{place(l.project, l.tool)}</b>
        {/* The last hour: pauses under two minutes joined, waits of half a minute or more. */}
        <Lane small segs={[...merge(segs.filter((s) => s.state === 'working'), 2 * 60_000).map((s) => ({ ...s, state: 'working' as const })), ...merge(segs.filter((s) => s.state === 'waiting')).filter((s) => s.to - s.from >= 30_000).map((s) => ({ ...s, state: 'waiting' as const }))]} from={now - HOUR} to={now} label="The last hour" />
        {l.state === 'waiting' ? <Chip color="var(--c-wait)" title="Needs you">{span(now - l.since)}</Chip> : <span class="pp-timer num">{timer(now - (l.started || l.since))}</span>}
      </div>
      <div class="pp-agent-line" title={l.prompt}>
        <span class="clip">{d?.title || l.prompt || (l.state === 'working' ? `${toolName(l.tool)} is working` : 'Waiting for a permission or an answer')}</span>
        {!doing && context}
      </div>
      {doing && <div class="pp-agent-line" title="What it is doing now"><span class="mono clip"><b>{doing.tool}</b>{doing.what && ` ${doing.what}`}</span>{context}</div>}
    </div>
  )
}

function AgentPanel() {
  const [live, setLive] = useState<Live[] | null>(null)
  const [log, setLog] = useState<Finished[]>([])
  const [checked] = useChecked()
  const [changes, setChanges] = useState<Changes>([])
  const [detail, setDetail] = useState<Record<string, Detail>>({})
  const [now, setNow] = useState(Date.now())
  usePoll(() => {
    invoke<Live[]>('activity').then((r) => setLive(r ?? []), () => setLive([]))
    invoke<Finished[]>('agent_history').then((r) => setLog(r ?? []), () => {})
  }, 2000)
  usePoll(() => setNow(Date.now()), 1000) // live timers
  const list = live ?? []
  const working = list.filter((l) => l.state === 'working' && now - l.since < 3 * HOUR)
  const waiting = list.filter((l) => l.state === 'waiting' && now - l.since < DAY)
  const active = waiting.length + working.length > 0
  // The day's changes and what each agent is doing: slower, and the transcripts only while any runs.
  usePoll(() => {
    invoke<Changes>('agent_timeline', { since: dayStart(Date.now()) - DAY }).then((r) => setChanges(r ?? []), () => {})
    if (active) invoke<Record<string, Detail>>('agent_detail').then((r) => setDetail(r ?? {}), () => {})
  }, 6000, [active])

  const today = dayStart(now)
  const segs = stretches(changes, list, today, now)
  const hour = stretches(changes, list, now - HOUR, now)
  // As on the Agents screen: work with pauses under 10 minutes joined, waits of a minute or more.
  const bars: Stretch[] = [...merge(segs.filter((s) => s.state === 'working'), PAUSE).map((s) => ({ ...s, state: 'working' as const })), ...merge(segs.filter((s) => s.state === 'waiting')).filter((s) => s.to - s.from >= 60_000).map((s) => ({ ...s, state: 'waiting' as const }))]
  const from = Math.min(now - 10 * 60_000, ...segs.map((s) => s.from))
  const worked = joined(segs, 'working').reduce((n, s) => n + s.to - s.from, 0), waited = joined(segs, 'waiting').reduce((n, s) => n + s.to - s.from, 0)
  const done = log.filter((f) => f.at >= today).length
  const shown = Math.max(2, 5 - Math.max(0, waiting.length + working.length - 2) * 2) // fewer finished rows when many agents are live
  const counts: [string, number, string][] = [['working', working.length, 'working'], ['waiting', waiting.length, waiting.length === 1 ? 'needs you' : 'need you'], ['done', done, late(now) ? 'done lately' : 'done today']]

  if (!live) return <Shell title="Agents"><Skel h={104} /><Skel h={62} /><Skel h={62} /></Shell>
  const nothing = !active && !log.length && !segs.length
  return (
    <Shell title="Agents" right={worked > 0 && <span class="num" title={`Agents worked ${span(worked)} today${waited ? ` and waited for you ${span(waited)}` : ''}`}>{span(worked)} today</span>}>
      <AwayRecap />
      {nothing ? (
        <Quiet mark={<StateMark state="idle" size={26} />} title="No agents running">Start Claude Code or Codex, in a terminal or an editor, and they show up here.</Quiet>
      ) : (
        <div class="tile wide pp-agents-hero">
          <div class="pp-counts">
            {counts.map(([state, n, label]) => (
              <div key={state} class={n ? '' : 'zero'}><span class="pp-count num"><StateMark state={state} size={14} />{n}</span><span class="tile-label">{label}</span></div>
            ))}
          </div>
          {segs.length > 0 && <>
            <Lane segs={bars} from={from} to={now} label={`Today: agents worked ${span(worked)}${waited ? `, waited for you ${span(waited)}` : ''}`} />
            <div class="pp-axis num"><span>{hm(from)}</span><span>now</span></div>
          </>}
        </div>
      )}
      {[...waiting, ...working].map((l) => <AgentTile key={l.id} l={l} d={detail[l.id]} segs={hour.filter((s) => s.id === l.id)} now={now} />)}
      {log.length > 0 && (
        <div class="tile wide">
          <Label>Finished</Label>
          <div class="pp-rows">
            {log.slice(0, shown).map((f, i) => (
              <div class="pp-row" key={`${f.at}-${i}`} title={[toolName(f.tool), f.prompt, proofText(f.receipt)].filter(Boolean).join(' · ')}>
                {/* Tests that failed, or ran before later edits: not a plain green check. */}
                <StateMark state={toCheck(f, log, checked) ? 'waiting' : 'done'} size={12} />
                <span class="clip"><b>{place(f.project, f.tool)}</b>{f.prompt && <small>{f.prompt}</small>}</span>
                <span class="pp-row-v num">{when(f.at, now)}{f.took > 0 && ` · ${span(f.took)}`}</span>
              </div>
            ))}
          </div>
          {log.length > shown && <button class="pp-more" onClick={() => openTab('agents')}>{log.length - shown} more<Icon k="go" size={12} /></button>}
        </div>
      )}
    </Shell>
  )
}

/** The agents on this computer right now, the ones that need you first (top of the combined panel). */
export function AgentRows() {
  const [list, setList] = useState<Live[]>([])
  usePoll(() => { invoke<Live[]>('activity').then((r) => setList(r ?? []), () => {}) }, 2000)
  const now = Date.now()
  const order = { waiting: 0, working: 1, done: 2 }
  const recent = list.filter((s) => now - s.since < (s.state === 'working' ? 3 : s.state === 'done' ? 1 : 24) * HOUR).sort((x, y) => order[x.state] - order[y.state] || y.since - x.since)
  if (!recent.length) return null
  return (
    <div class="tile wide" aria-label="Agents">
      <div class="pp-rows">
        {recent.slice(0, 5).map((s) => (
          <div class="pp-row" key={s.id} title={`${s.state === 'waiting' ? 'Needs you' : s.state === 'working' ? 'Working' : 'Done'} · ${toolName(s.tool)}`}>
            <StateMark state={s.state} />
            <span class="clip"><b>{place(s.project, s.tool)}</b>{s.prompt && <small>{s.prompt}</small>}</span>
            <span class="pp-row-v num">{span(now - (s.state === 'working' && s.started ? s.started : s.since))}</span>
          </div>
        ))}
      </div>
      {recent.length > 5 && <button class="pp-more" onClick={() => openTab('agents')}>{recent.length - 5} more<Icon k="go" size={12} /></button>}
    </div>
  )
}

// ---------- This computer ----------

/** One strip per part of this computer (in the combined panel): its value now and the last minutes. */
export function ModuleStrips({ storage }: { storage: boolean }) {
  const { s, h } = useLive()
  if (!s) return <Skel h={202} />
  const mem = s.mem_total ? s.mem_used / s.mem_total : 0, disk = s.disk_total ? (s.disk_total - s.disk_free) / s.disk_total : 0
  const strips: { k: string; name: string; value: string; title?: string; tab: string; spark?: number[]; max?: number; meter?: number; tone?: string }[] = [
    { k: 'cpu', name: 'CPU', value: `${Math.round(s.cpu)}%`, tab: 'system', spark: h.map((x) => x.cpu), max: 100 },
    { k: 'mem', name: 'Memory', value: `${Math.round(mem * 100)}%`, title: `${gb(s.mem_used)} of ${gb(s.mem_total)} in use`, tab: 'system', spark: h.map((x) => x.mem), max: 100 },
    { k: 'net', name: 'Network', value: `↓ ${rate(s.net_down)}`, title: `Download ${rate(s.net_down)}, upload ${rate(s.net_up)}`, tab: 'system', spark: h.map((x) => x.down) },
    { k: 'disk', name: 'Disk', value: `${gb(s.disk_free)} free`, title: `${gb(s.disk_total - s.disk_free)} of ${gb(s.disk_total)} used`, tab: storage ? 'storage' : 'system', meter: disk, tone: disk >= 0.9 ? 'var(--c-bad)' : disk >= 0.8 ? 'var(--c-wait)' : INK_BAR },
    ...(s.battery != null ? [{ k: 'battery', name: 'Battery', value: `${Math.round(s.battery)}%`, title: s.charging ? 'Charging' : 'On battery', tab: 'system', meter: s.battery / 100, tone: s.battery <= 20 && !s.charging ? 'var(--c-bad)' : s.charging ? 'var(--c-done)' : INK_BAR }] : []),
  ]
  return (
    <div class="tile wide pp-strips" aria-label="This computer">
      {strips.map((x) => (
        <button class="pp-strip" key={x.k} title={x.title} onClick={() => openTab(x.tab)}>
          <Icon k={x.k} /><span class="pp-strip-name">{x.name}</span>
          <span class="pp-spark">{x.spark ? <Trend values={x.spark} max={x.max} height={20} color={INK} dot={false} label={`${x.name} over the last minutes`} /> : <Meter parts={[{ value: x.meter ?? 0, color: x.tone }]} max={1} />}</span>
          <b class="num">{x.value}</b>
        </button>
      ))}
    </div>
  )
}

function Processes({ list, by }: { list: Proc[]; by: 'cpu' | 'mem' }) {
  if (!list.length) return null
  return (
    <div class="tile wide">
      <Label>Top processes</Label>
      <RankRows color="color-mix(in srgb, var(--fg) 55%, transparent)" items={list.slice(0, 5).map((p, i) => ({ key: `${p.name}-${i}`, label: p.name, value: by === 'cpu' ? p.cpu : p.mem, text: by === 'cpu' ? `${p.cpu.toFixed(1)}%` : mb(p.mem) }))} />
    </div>
  )
}

type NetDetails = { checks: (number | null)[]; latency: number | null; jitter: number | null; dns: string[]; mac: string; total_down: number; total_up: number; reset: boolean }
type PublicIp = { ip?: string; country?: string; city?: string; org?: string }
type NetApp = { name: string; down: number; up: number }
const SLOW = 150 // ms

function NetPanel() {
  const { s, h } = useLive()
  const [d, setD] = useState<NetDetails | null>(null)
  const [apps, setApps] = useState<NetApp[]>([])
  const [pub, setPub] = useState<PublicIp | null>(null)
  const loadPub = (refresh: boolean) => { if (refresh) setPub(null); invoke<PublicIp>('public_ip', { refresh }).then((r) => setPub(r ?? {}), () => setPub({})) }
  usePoll(() => {
    invoke<NetDetails>('net_details').then(setD, () => {})
    invoke<NetApp[]>('net_processes').then((r) => setApps(r ?? []), () => {})
  }, 2000)
  useEffect(() => loadPub(false), [])
  if (!s) return <Shell title="Network"><Skel h={150} /><Skel h={96} /><Skel h={64} /></Shell>
  const checks = d?.checks ?? []
  const cells = [...Array(Math.max(0, 90 - checks.length)).fill(null), ...checks.slice(-90).map((c) => (c == null ? 'bad' : c > SLOW ? 'slow' : 'ok'))] as ('ok' | 'slow' | 'bad' | null)[]
  const failed = cells.filter((c) => c === 'bad').length, slow = cells.filter((c) => c === 'slow').length
  const online = checks.length ? checks[checks.length - 1] != null : null
  const [dn, dnUnit] = rateParts(s.net_down), [up, upUnit] = rateParts(s.net_up)
  const ms = (v: number | null | undefined) => (v != null ? Math.round(v) : '–')
  const top = [...apps].sort((a, b) => b.down + b.up - (a.down + a.up)).slice(0, 5)
  return (
    <Shell title="Network" right={s.net_iface}>
      <div class="tile wide">
        <div class="pp-pair">
          <div><Label><i class="dot" style={{ background: 'var(--c-work)' }} />Download</Label><Num v={dn} unit={dnUnit} /></div>
          <div><Label><i class="dot" style={{ background: 'var(--c-alt)' }} />Upload</Label><Num v={up} unit={upUnit} /></div>
        </div>
        <Mirror up={h.map((p) => p.up)} down={h.map((p) => p.down)} format={rate} height={64} />
        <span class="pp-take pp-totals num" title={d?.reset ? 'In total since you set them to zero' : 'In total since the computer started'}>
          {d?.reset ? 'Since you reset' : 'Since startup'}<b>↓ {total(d?.total_down ?? s.net_total_down)}</b><b>↑ {total(d?.total_up ?? s.net_total_up)}</b>
          <button class="pp-ic small" title="Start the totals from zero" aria-label="Reset totals" onClick={() => invoke('reset_net_totals').then(() => invoke<NetDetails>('net_details').then(setD), () => {})}><Icon k="again" size={13} /></button>
        </span>
      </div>
      <div class="tile wide">
        <div class="pp-conn">
          <b><i class="dot" style={{ background: online == null ? 'var(--faint)' : online ? 'var(--c-done)' : 'var(--c-bad)' }} />{online == null ? 'Checking' : online ? 'Connected' : 'No connection'}</b>
          <span class="num" title="How long a check takes, and how much that varies"><b>{ms(d?.latency)}</b> ms<i />jitter <b>{ms(d?.jitter)}</b> ms</span>
        </div>
        <DotStrip cells={cells} label={`Connection checks over the last 3 minutes: ${failed} failed, ${slow} slow`} />
        <span class="pp-take">Last 3 minutes: {failed || slow ? [failed && `${failed} failed`, slow && `${slow} slow`].filter(Boolean).join(', ') : checks.length ? 'every check answered' : 'first checks on their way'}</span>
      </div>
      {top.length > 0 && (
        <div class="tile wide">
          <Label>Apps using the network</Label>
          <RankRows items={top.map((a) => ({ key: a.name, label: a.name, value: a.down + a.up, text: `↓ ${rate(a.down)}  ↑ ${rate(a.up)}` }))} />
        </div>
      )}
      <div class="tile wide pp-details"><details>
        <summary><Icon k="go" size={12} />Details</summary>
        <dl class="kv">
          <dt>Interface</dt><dd>{s.net_iface || '–'}</dd>
          {d?.mac && <><dt>MAC address</dt><dd class="num">{d.mac}</dd></>}
          <dt>Local IP</dt><dd class="num">{s.local_ip || '–'}</dd>
          <dt>Public IP</dt>
          <dd class="num">{pub == null ? 'Looking…' : pub.ip ? <>{pub.country && /^[A-Z]{2}$/.test(pub.country) && <span class="pp-cc" title="Country">{pub.country}</span>}{pub.ip}</> : '–'}
            <button class="pp-ic small" title="Look it up again" aria-label="Refresh public IP" onClick={() => loadPub(true)}><Icon k="again" size={13} /></button></dd>
          {pub?.org && <><dt>Provider</dt><dd>{pub.org.replace(/^AS\d+\s*/, '')}</dd></>}
          {pub?.city && <><dt>Location</dt><dd>{pub.city}{pub.country ? `, ${pub.country}` : ''}</dd></>}
          {d && d.dns.length > 0 && <><dt>DNS</dt><dd class="num">{d.dns.join(', ')}</dd></>}
        </dl>
      </details></div>
    </Shell>
  )
}

function CpuPanel() {
  const { s, h, p } = useLive('cpu')
  if (!s) return <Shell title="CPU"><Skel h={116} /><Skel h={190} /></Shell>
  const cpu = h.map((x) => x.cpu)
  const avg = cpu.length ? cpu.reduce((a, b) => a + b, 0) / cpu.length : s.cpu, peak = Math.max(s.cpu, ...cpu)
  const temps = h.filter((x) => x.temp != null)
  return (
    <Shell title="CPU">
      <div class="tile wide">
        <div class="pp-lead">
          <Rings rings={[{ value: s.cpu / 100 }]} size={72} label={`CPU ${Math.round(s.cpu)}% in use`}>{Math.round(s.cpu)}%</Rings>
          <Trend values={cpu} max={100} height={64} label="CPU over the last minutes" format={(v, i) => `${Math.round(v)}% · ${back(h[i].t)}`} />
        </div>
        <span class="pp-take num">The last {h.length > 1 ? mins(Math.max(1, Math.round((h[h.length - 1].t - h[0].t) / 60_000))) : 'minutes'}: {Math.round(avg)}% on average, {Math.round(peak)}% at most</span>
      </div>
      {s.cpu_temp != null && (
        <div class="tile wide pp-side">
          <div><Label>Temperature</Label><span class="tile-num num">{Math.round(s.cpu_temp)}<small>°C</small></span></div>
          {temps.length > 1 && <Trend values={temps.map((x) => x.temp ?? 0)} max={100} height={40} color={INK} label="CPU temperature over the last minutes" format={(v) => `${Math.round(v)} °C`} />}
        </div>
      )}
      <Processes list={p} by="cpu" />
    </Shell>
  )
}

function MemPanel() {
  const { s, h, p } = useLive('mem')
  if (!s) return <Shell title="Memory"><Skel h={150} /><Skel h={190} /></Shell>
  const used = s.mem_total ? s.mem_used / s.mem_total : 0
  return (
    <Shell title="Memory">
      <div class="tile wide">
        <div class="pp-lead">
          <Rings rings={[{ value: used }]} size={72} label={`Memory ${Math.round(used * 100)}% in use`}>{Math.round(used * 100)}%</Rings>
          <div class="pp-lead-text">
            <Num v={(s.mem_used / 1e9).toFixed(1)} unit={`of ${gb(s.mem_total).replace('.0', '')}`} />
            <span class="pp-take num">{gb(Math.max(0, s.mem_total - s.mem_used))} free</span>
          </div>
        </div>
        <Trend values={h.map((x) => x.mem)} max={100} height={56} color="var(--c-alt)" label="Memory over the last minutes" format={(v, i) => `${Math.round(v)}% · ${back(h[i].t)}`} />
      </div>
      <Processes list={p} by="mem" />
    </Shell>
  )
}

type Day = { day: string; free: number; total: number }
const dayText = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' })

function DiskPanel() {
  const { s } = useLive()
  const [days, setDays] = useState<Day[]>([])
  useEffect(() => { invoke<{ days?: Day[] }>('storage_history').then((r) => setDays(r?.days ?? []), () => {}) }, [])
  if (!s) return <Shell title="Disk"><Skel h={96} /><Skel h={112} /></Shell>
  const used = s.disk_total ? (s.disk_total - s.disk_free) / s.disk_total : 0
  const free = days.map((d) => d.free)
  // Drawn from just under its lowest day, so a few GB of change shows on a disk of hundreds.
  const floor = free.length ? Math.max(0, Math.min(...free) - (Math.max(...free) - Math.min(...free)) * 0.35) : 0
  const change = days.length > 1 ? days[days.length - 1].free - days[0].free : 0
  // From the last scan on the Storage screen (which is done again when it is a day old).
  const can = freeable()
  return (
    <Shell title="Disk" right={used >= 0.9 ? <Chip color="var(--c-bad)">Almost full</Chip> : used >= 0.8 ? <Chip color="var(--c-wait)">Getting full</Chip> : undefined}>
      <div class="tile wide">
        <div class="pp-lead">
          <Rings rings={[{ value: used }]} size={72} label={`Disk ${Math.round(used * 100)}% used`}>{Math.round(used * 100)}%<small>used</small></Rings>
          <div class="pp-lead-text">
            <Num v={gb(s.disk_free).replace(' GB', '')} unit="GB free" />
            <span class="pp-take num">{gb(s.disk_total - s.disk_free)} used of {gb(s.disk_total)}</span>
          </div>
        </div>
      </div>
      {days.length > 1 && (
        <div class="tile wide">
          <Label right={<span class="num">{Math.abs(change) < 5e8 ? 'steady' : `${change > 0 ? '+' : '−'}${gb(Math.abs(change))}`}</span>}>Free space since {dayText(days[0].day)}</Label>
          <Trend values={free.map((v) => v - floor)} height={56} color={INK} label="Free space over the last days" format={(_, i) => `${dayText(days[i].day)} · ${gb(days[i].free)}`} />
        </div>
      )}
      <button class="tile wide pp-link" onClick={() => openTab('storage')}>{can && can.bytes >= 1e8 ? <span>{gb(can.bytes)} can be freed safely<small class="pp-sub">in {can.count} {can.count === 1 ? 'cache' : 'caches'}, when last scanned</small></span> : "What's using space"}<Icon k="go" size={13} /></button>
    </Shell>
  )
}

function BatteryPanel() {
  const { s } = useLive()
  if (!s) return <Shell title="Battery"><Skel h={84} /><Skel h={70} /><Skel h={70} /></Shell>
  if (s.battery == null) return <Shell title="Battery"><Quiet mark={<Icon k="battery" size={26} />} title="No battery">This computer runs on mains power.</Quiet></Shell>
  const m = s.battery_minutes
  const head = s.charging ? (m != null ? `Full in ${mins(m)}` : s.battery >= 99 ? 'Fully charged' : 'Charging') : m != null ? `${mins(m)} left` : s.battery >= 95 ? 'On mains' : 'On battery'
  const health = s.battery_health
  return (
    <Shell title="Battery" right={s.charging ? <Chip color="var(--c-done)"><i class="dot" style={{ background: 'var(--c-done)' }} />Charging</Chip> : undefined}>
      <div class="tile wide">
        <div class="pp-lead">
          <BatteryGlyph level={s.battery / 100} charging={s.charging} width={96} />
          <div class="pp-lead-text">
            <span class="pp-head2 num">{head}</span>
            <span class="pp-take num">{Math.round(s.battery)}% charged</span>
          </div>
        </div>
      </div>
      <div class="tiles">
        {health != null && (
          <Tile label="Health" value={Math.round(health)} unit="%" title="What the battery still holds of its capacity when new">
            <span class="pp-tile-ring"><Rings rings={[{ value: health / 100, color: health < 60 ? 'var(--c-bad)' : health < 80 ? 'var(--c-wait)' : 'var(--fg)' }]} size={38} label={`Battery health ${Math.round(health)}%`} /></span>
          </Tile>
        )}
        {s.battery_cycles != null && <Tile label="Cycles" value={s.battery_cycles.toLocaleString('en')} title="Full charges so far" />}
        {s.battery_watts != null && <Tile label="Power" value={s.battery_watts.toFixed(1)} unit="W" title={s.charging ? 'Going into the battery' : 'Drawn from the battery'} />}
        <Tile label="Up for" value={<Uptime s={s.uptime} />} title="Since this computer last started" />
      </div>
    </Shell>
  )
}

function ClockPanel() {
  const [now, setNow] = useState(new Date())
  usePoll(() => setNow(new Date()), 1000)
  const y = now.getFullYear(), mo = now.getMonth()
  const lead = (new Date(y, mo, 1).getDay() + 6) % 7 // weeks start on Monday
  // Always six weeks (the panel keeps its height); days of the months beside it are faint.
  const cells = Array.from({ length: 42 }, (_, i) => new Date(y, mo, 1 - lead + i))
  // ISO week: the week of this week's Thursday.
  const thu = new Date(y, mo, now.getDate() + 3 - ((now.getDay() + 6) % 7)), jan4 = new Date(thu.getFullYear(), 0, 4)
  const week = 1 + Math.round(((thu.getTime() - jan4.getTime()) / DAY - 3 + ((jan4.getDay() + 6) % 7)) / 7)
  const parts = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' }).formatToParts(now)
  const cut = parts.findIndex((p) => p.type === 'second') - 1 // the separator before the seconds
  const text = (from: number, to?: number) => parts.slice(from, to).map((p) => p.value).join('')
  return (
    <Shell title="Clock" right={<span class="num">Week {week}</span>}>
      <div class="tile wide pp-clock">
        <span class="pp-time num" role="timer" aria-label={now.toLocaleTimeString()}>{cut > 0 ? <>{text(0, cut)}<small>{text(cut)}</small></> : text(0)}</span>
        <span class="pp-take">{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
      </div>
      <div class="tile wide">
        <Label>{now.toLocaleDateString(undefined, { month: 'long' })}</Label>
        <div class="pp-cal num" role="img" aria-label={now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={`h${i}`} class="h">{d}</span>)}
          {cells.map((d, i) => <span key={i} class={d.getMonth() !== mo ? 'out' : d.getDate() === now.getDate() ? 'today' : i % 7 > 4 ? 'rest' : ''}><b>{d.getDate()}</b></span>)}
        </div>
      </div>
    </Shell>
  )
}

export const PANEL_TITLE: Record<string, string> = { agent: 'Agents', net: 'Network', cpu: 'CPU', temp: 'CPU', mem: 'Memory', disk: 'Disk', battery: 'Battery', clock: 'Clock' }

/** The panel for one menu-bar item, or null for "all" / "tokens" (the usage popover). */
export function ModulePanel({ panel }: { panel: string }) {
  switch (panel) {
    case 'agent': return <AgentPanel />
    case 'net': return <NetPanel />
    case 'cpu': case 'temp': return <CpuPanel />
    case 'mem': return <MemPanel />
    case 'disk': return <DiskPanel />
    case 'battery': return <BatteryPanel />
    case 'clock': return <ClockPanel />
    default: return null
  }
}
