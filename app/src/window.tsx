// The main window (replaces the web dashboard). Compact, native-looking, concise.
// Admin: everything, with prompt text only behind Settings → Prompts. A connected machine: its own
// tokens and session times only (no prompts, no titles, no other devices).
import { invoke } from '@tauri-apps/api/core'
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart'
import { Fragment, type ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { listen } from '@tauri-apps/api/event'
import { OpenLink, Onboarding, SignIn, TOKEN_URL } from './onboarding'
import { Mark, modelName } from './brands'
import { AppGroup, Checklist } from './updates'
import { StorageTab, gbText } from './storage'
import { AgentsTab, WeekTab, type Live } from './agents'
import { AlertsTab } from './alerts'
import { AccessGroup } from './access'
import { AboutMe, AuditLog, Requests, TrustSettings } from './trust'
import { againstUsual, Card, changeFrom, Chip as StatusChip, Empty, Heat, inkRamp, Logo, median, Meter, ramp, Ring as LimitRing, Share, short, span, Stat, StateMark, Strip, usualOf } from './ui'
import { DayGrid, DayStrip, PaceBar, RankRows, Trend } from './charts'
import './screens.css'
import { ContextTab } from './context'
import { LimitRows, useLimits, verdict, type Windows } from './limits'
import { QualityTab } from './quality'
import { SystemTab } from './system'

const api = <T,>(path: string, method = 'GET', body?: unknown) => invoke<T>('api', { method, path, body: body ?? null })

// Three digits that matter: 523M, 36.3M, 1.28B.
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 })
const whole = new Intl.NumberFormat('en')
export const fmt = (n: number) => (n < 10_000 ? whole.format(n) : compact.format(n))
const usd = (n: number) => new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' }).format(n)
// Durations read the same everywhere ("1 h 37 min", as `span`); under a minute in seconds.
const dur = (s: number) => (s < 60 ? `${Math.round(s)} s` : span(s * 1000))
const when = (ts: number) => new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const time = (ts: number) => new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
// Device health from "last seen": computers with the app check in every 5 minutes.
const health = (ts: number | null): { state: 'online' | 'idle' | 'offline'; text: string } => {
  if (!ts) return { state: 'offline', text: 'Never checked in' }
  const m = (Date.now() - ts) / 60000
  if (m < 15) return { state: 'online', text: 'Online' }
  if (m < 1440) return { state: 'idle', text: `Idle · seen ${ago(ts)}` }
  return { state: 'offline', text: `Offline for ${Math.round(m / 1440)} d` }
}
/** Online / idle / offline from the last contact. With `appAt`, an online computer whose app
 *  hasn't reported for 15 minutes (only the tracker's background check-in comes) says "app closed". */
const Health = ({ ts, appAt }: { ts: number | null; appAt?: number | null }) => {
  const h = health(ts)
  const appClosed = appAt != null && h.state !== 'offline' && Date.now() - appAt > 15 * 60_000
  return <span class={`health ${appClosed ? 'idle' : h.state}`} title={(ts ? `Last seen ${new Date(ts).toLocaleString()}` : 'Never seen') + (appClosed ? ` · the DeviceTally app last ran ${new Date(appAt!).toLocaleString()}; usage still arrives` : '')}><i />{h.text}{appClosed ? ' · app closed' : ''}</span>
}
const ago = (ts: number | null) => {
  if (!ts) return 'never'
  const m = (Date.now() - ts) / 60000
  return m < 2 ? 'now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`
}

const SHAPES = [
  <circle cx="6" cy="6" r="5" />, <path d="M6 1l5 9H1z" />, <rect x="1.5" y="1.5" width="9" height="9" rx="1" />,
  <path d="M6 .8l5.2 5.2L6 11.2.8 6z" />, <circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" stroke-width="2.4" />,
  <rect x="1" y="3.5" width="10" height="5" rx="1" />,
]
export const Chip = ({ i }: { i: number }) => <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">{SHAPES[Math.max(0, i) % 6]}</svg>

type Status = { server: string; signed_in: boolean; this_device_connected: boolean; agent_server: string; local?: boolean }

function useLoad<T>(path: string | null, deps: unknown[] = []) {
  const [s, set] = useState<{ data?: T; error?: string }>({})
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!path) return
    let live = true
    set((x) => ({ data: x.data }))
    api<T>(path).then((data) => live && set({ data }), (e) => live && set({ error: String(e) }))
    return () => { live = false }
  }, [path, n, ...deps])
  return { ...s, reload: () => setN((x) => x + 1) }
}

/** A plain explanation of an error code from the app or the server: what happened, then what to do. */
export function explain(error: string): { title: string; detail: string; link?: [string, string] } {
  if (error === 'offline') return { title: 'Can’t reach your server', detail: 'Check the internet connection. Usage keeps being recorded on each computer and uploads when the server is back.' }
  if (error === 'db_limit') {
    const reset = new Date(); reset.setUTCHours(24, 0, 0, 0)
    const hours = Math.max(1, Math.round((reset.getTime() - Date.now()) / 3600_000))
    return {
      title: 'Your server reached today’s free limit',
      detail: `Cloudflare’s free plan pauses the database until ${reset.getDate() !== new Date().getDate() ? 'tomorrow ' : 'today '}at ${reset.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, in about ${hours} hour${hours === 1 ? '' : 's'}. Nothing is lost: each computer uploads its usage then.`,
      link: ['Raise the limit (Workers Paid, $5/month)', 'https://dash.cloudflare.com/?to=/:account/workers/plans'],
    }
  }
  if (error === 'server_404') return { title: 'Your server needs an update', detail: 'This screen needs a newer server. Update it in Settings, under Server.' }
  if (/^server_5\d\d$|^server_error$/.test(error)) return { title: 'Your server had a problem', detail: 'It’s usually temporary. Try again in a minute; if it keeps happening, update the server in Settings.' }
  return { title: 'Could not load this', detail: error }
}

/** Shown above this computer's own count when the server couldn't answer. */
export function FallbackNote({ error }: { error: string }) {
  const e = explain(error)
  return <div class="notice fallback-note" role="status" title={e.detail}><i class="dot" style={{ background: 'var(--c-wait)' }} /><span><b>{e.title}.</b> Showing this computer's own count, without a cost estimate, until it's back.</span></div>
}

const ERR_ICON: Record<string, ComponentChildren> = {
  offline: <><path d="M2.8 8.4a10.2 10.2 0 0 1 14.4 0M5.6 11.3a6.2 6.2 0 0 1 8.8 0" /><circle cx="10" cy="14.6" r="1" fill="currentColor" stroke="none" /><path d="M4 3.5l12 13" /></>,
  db_limit: <><circle cx="10" cy="10" r="7" /><path d="M10 6v4.2l2.7 1.6" /></>,
  other: <><path d="M10 5.2v6" /><circle cx="10" cy="14.4" r="1" fill="currentColor" stroke="none" /></>,
}

/** What went wrong in one sentence, the next step, and a way to try again. */
export function ErrorState({ error, retry }: { error: string; retry: () => void }) {
  const e = explain(error)
  const kind = error === 'db_limit' || error === 'offline' ? error : 'other'
  return (
    <div class="state err-state" role="alert">
      <span class={`err-ic${kind === 'other' ? '' : ' wait'}`} aria-hidden="true"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">{ERR_ICON[kind]}</svg></span>
      <strong>{e.title}</strong>
      <span>{e.detail}</span>
      <span class="err-actions">
        <button class="btn" onClick={retry}>Try again</button>
        {e.link && <button class="link-btn" onClick={() => import('@tauri-apps/plugin-opener').then((m) => m.openUrl(e.link![1]))}>{e.link[0]}</button>}
      </span>
    </div>
  )
}

/** A still placeholder in the shape of what is loading: a card with its headline and a graphic,
 *  then two cards of rows (`stack`: one). Inside a card only the lines show (screens.css). */
function Skeleton({ shape }: { shape?: 'page' | 'stack' }) {
  const rows = <><i class="sk-line" /><i class="sk-line big" /><i class="sk-row" /><i class="sk-row" /><i class="sk-row" /></>
  return (
    <div class="sk" aria-label="Loading" aria-busy="true">
      <div class="sk-card wide"><i class="sk-line" /><i class="sk-line big" /><i class="sk-block" /><i class="sk-row in-card" /><i class="sk-row in-card" /><i class="sk-row in-card" /></div>
      {shape === 'stack' ? <div class="sk-card wide">{rows}</div> : <><div class="sk-card">{rows}</div><div class="sk-card">{rows}</div></>}
    </div>
  )
}

function Load<T>({ q, children, shape }: { q: ReturnType<typeof useLoad<T>>; children: (d: T) => ComponentChildren; shape?: 'page' | 'stack' }) {
  if (q.error) return <ErrorState error={q.error} retry={q.reload} />
  if (!q.data) return <Skeleton shape={shape} />
  return <>{children(q.data)}</>
}

/** The way back from a detail page, first in its page head. */
const Back = ({ to, onClick }: { to: string; onClick: () => void }) => (
  <button class="btn back" onClick={onClick}><svg width="7" height="11" viewBox="0 0 7 11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 1L1.5 5.5l4 4.5" /></svg>{to}</button>
)

function Bars({ items, max }: { items: { key: string; label: ComponentChildren; value: number; text: string }[]; max?: number }) {
  if (!items.length) return <p class="hint">Nothing in this range.</p>
  const m = max ?? Math.max(1, ...items.map((i) => i.value))
  return (
    <>
      {items.map((i) => (
        <div class="row" key={i.key}>
          <span class="name">{i.label}</span><span class="val num">{i.text}</span>
          <div class="track" aria-hidden="true"><div style={{ width: `${(i.value / m) * 100}%` }} /></div>
        </div>
      ))}
    </>
  )
}

const RANGES = [['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '12 months']] as const

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div class="seg" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map(([k, l]) => <button key={k} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  )
}

// ---------- Overview ----------
type Totals = { tokens: number; cost: number; turns: number; sessions: number; active_seconds: number; prompts: number }
type Overview = {
  totals: Totals; previous: Totals
  unpriced?: string[] // models used that have no price here: the cost is short by them
  daily: ({ day: string } & Totals)[]
  by: Record<'device' | 'model' | 'tool' | 'project', ({ key: string } & Totals)[]>
  heat?: number[][]
  labels: { devices: { id: string; name: string }[]; projects: { key: string; display_name: string | null }[]; tools: Record<string, string>; tools_seen: string[] }
}

const dayName = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

type DeviceUsage = { id: string; name: string; os: string | null; chip: number; today: number; week: number; month: number; active_week: number; last_active: number | null; last_prompt: number | null; last_seen: number | null }

/** Online on a weekday afternoon with no usage today, though it normally has plenty: usage may be
 * happening where DeviceTally can't see it. Only a hint. */
function quiet(d: DeviceUsage): boolean {
  const now = new Date()
  const day = now.getDay()
  return day > 0 && day < 6 && now.getHours() >= 14 && d.today === 0 && d.month / 30 > 200_000
    && health(d.last_seen).state !== 'offline' && Date.now() - (d.last_seen ?? 0) < 30 * 60_000
}

// Admin: every computer side by side, so it's clear which one uses how much. Click to filter.
function DevicesAtGlance({ selected, select }: { selected: string; select: (id: string) => void }) {
  // One tokens column with a range picker, instead of Today / 7 days / 30 days side by side.
  const [span, setSpan] = useState<'today' | 'week' | 'month'>(() => { try { return (localStorage.getItem('dt-glance') as 'today' | 'week' | 'month') || 'week' } catch { return 'week' } })
  const q = useLoad<DeviceUsage[]>('/device-usage')
  const devs = useLoad<Device[]>('/devices')
  // Tracking problems reported by a computer's app (details under Devices).
  const problems = (devs.data ?? []).filter((d) => !d.revoked_at && d.health && !(d.last_seen && Date.now() - d.last_seen > 30 * 86400_000)).flatMap((d) => {
    const h = d.health!
    const out: string[] = []
    if (h.hooks === 'missing') out.push(`${d.name}: Claude Code tracking hooks are missing`)
    if (h.paused) out.push(`${d.name}: tracking is paused`)
    if (h.server_blocked) out.push(`${d.name}: DeviceTally's server is blocked in its hosts file${h.hosts_changed_at ? ` (edited ${ago(h.hosts_changed_at)})` : ''}; usage still gets through`)
    else if (h.hosts_lines?.length) out.push(`${d.name}: its hosts file sends DeviceTally's server to another address (${h.hosts_lines.join(' | ')})`)
    if (h.dns_routed && !h.server_blocked) out.push(`${d.name}: DNS on this computer or its network blocks DeviceTally's server; usage still gets through`)
    const events = (h.events ?? []).filter((e) => notable(e) && Date.now() - e.at < 7 * 86400_000).length
    if (events) out.push(`${d.name}: ${events} tracking event${events > 1 ? 's' : ''} in the last 7 days (see Devices)`)
    const removed = (h.removed ?? []).filter((r) => Date.now() - r.at < 7 * 86400_000).length
    if (removed) out.push(`${d.name}: ${removed} Claude Code transcript${removed > 1 ? 's were' : ' was'} deleted before upload`)
    if (!h.locked && h.config_dirs?.length) out.push(`${d.name}: Claude Code has another settings folder that isn't tracked`)
    if (d.disk_full_in_days != null && d.disk_full_in_days < 14) out.push(`${d.name}: disk full in about ${d.disk_full_in_days} days`)
    return out
  })
  // A computer not heard from for a month is left to Devices: here it would only be a row of zeros.
  const gone = (d: DeviceUsage) => { const t = d.last_seen ?? d.last_active; return !!t && Date.now() - t > 30 * 86400_000 }
  const inUse = q.data?.filter((d) => !gone(d))
  const away = (q.data?.length ?? 0) - (inUse?.length ?? 0)
  return (
    <Card label="Computers" take={inUse ? `${inUse.filter((d) => health(d.last_seen ?? d.last_active).state === 'online').length} of ${inUse.length} online${away ? ` · ${away} not seen for a month or more` : ''}` : undefined}>
      <Load q={q}>
        {(all) => { const rows = all.filter((d) => !gone(d)); return (<>
          {(problems.length > 0 || rows.some(quiet) || rows.some((d) => health(d.last_seen ?? d.last_active).state === 'offline')) && (
            <div class="notes" role="status">
              {rows.filter((d) => health(d.last_seen ?? d.last_active).state === 'offline').map((d) => {
                const h = devs.data?.find((x) => x.id === d.id)?.health
                const why = h?.server_blocked || h?.hosts_lines?.length ? ' · its hosts file names the DeviceTally server' : h?.hooks === 'missing' ? ' · its tracking hooks were missing' : h?.paused ? ' · tracking was paused' : ''
                return (
                  <div key={d.id} class="note">
                    <span class="note-ic off" aria-hidden="true" />
                    <span title="Nothing from its app or tracker. It may be switched off, offline, or DeviceTally was removed from it."><b>{d.name}</b> isn't reporting · last heard from {ago(d.last_seen ?? d.last_active)}{why}</span>
                  </div>
                )
              })}
              {rows.filter(quiet).map((d) => (
                <div key={'q' + d.id} class="note">
                  <span class="note-ic warn" aria-hidden="true" />
                  <span title="Online, but no usage reached DeviceTally today. Claude Code may be running from a folder, user account or virtual machine DeviceTally doesn't see, or the transcripts were removed."><b>{d.name}</b> · online but no usage today (usually about {fmt(d.month / 30)} a day)</span>
                </div>
              ))}
              {problems.map((p) => (
                <div key={p} class="note">
                  <span class="note-ic warn" aria-hidden="true" />
                  <span><b>{p.split(': ')[0]}</b> · {p.split(': ').slice(1).join(': ')}</span>
                </div>
              ))}
            </div>
          )}
          <table class="list glance">
            <colgroup><col style={{ width: '30%' }} /><col style={{ width: '32%' }} /><col style={{ width: '18%' }} /><col style={{ width: '20%' }} /></colgroup>
            <thead><tr><th>Device</th><th>Status</th>
              <th class="r"><select class="th-pick" aria-label="Tokens for" value={span} onChange={(e) => { const v = e.currentTarget.value as typeof span; setSpan(v); try { localStorage.setItem('dt-glance', v) } catch { /* fine */ } }}>
                <option value="today">Tokens today</option><option value="week">Tokens · 7 days</option><option value="month">Tokens · 30 days</option></select></th>
              <th>Last prompt</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} tabIndex={0} aria-selected={selected === d.id} class={selected === d.id ? 'selected' : ''}
                  onClick={() => select(selected === d.id ? '' : d.id)} onKeyDown={(e) => e.key === 'Enter' && select(selected === d.id ? '' : d.id)}>
                  <td><span class="name"><Chip i={d.chip} /> {d.name}</span></td>
                  <td><Health ts={d.last_seen ?? d.last_active} /></td>
                  <td class="num" title={`Active ${dur(d.active_week)} in the last 7 days · last active ${ago(d.last_active ?? d.last_seen)}`}><div style={{ display: 'grid', gap: 3, justifyItems: 'end' }}>{fmt(span === 'today' ? d.today : span === 'week' ? d.week : d.month)}
                    <div style={{ width: '100%' }}><Meter parts={[{ value: span === 'today' ? d.today : span === 'week' ? d.week : d.month }]} max={Math.max(1, ...rows.map((x) => (span === 'today' ? x.today : span === 'week' ? x.week : x.month)))} /></div></div></td>
                  <td class="muted">{ago(d.last_prompt)}</td>
                </tr>
              ))}
            </tbody>
          </table></>
        ) }}
      </Load>
      {selected && <p class="hint" style={{ margin: 0 }}>Showing one device below. <button class="link-btn" onClick={() => select('')}>Show all</button></p>}
    </Card>
  )
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
function busiest(heat: number[][]) {
  let best = [0, 0, -1]
  heat.forEach((row, d) => row.forEach((v, h) => { if (v > best[2]) best = [d, h, v] }))
  return best[2] > 0 ? `Busiest on ${['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'][best[0]]} around ${String(best[1]).padStart(2, '0')}:00` : ''
}

// The Usage screen (docs/dev/DESIGN.md, 2.5): answers before charts. Today against a usual day and
// whether the plan limits will last; then the chosen period; then where it went.
type Finished = { at: number; project: string; receipt?: { tests?: string } | null }

const usualDay = (base: Overview) => usualOf(base.daily)
/** A cost that leaves out a model with no price is a floor, and says so. */
const atLeast = (o: Overview) => (o.unpriced?.length ? '≥ ' : '')
const priced = (o: Overview, text: string) => (o.unpriced?.length ? `${text} Not counted: ${o.unpriced.join(', ')} (no price known; updating the server brings new prices).` : text)
/** Whole weeks ending today, oldest first: a year reads better by week than by day. */
const byWeek = (days: { day: string; tokens: number }[]) => {
  const out: { day: string; tokens: number }[] = []
  for (let i = days.length % 7; i < days.length; i += 7) out.push({ day: days[i].day, tokens: days.slice(i, i + 7).reduce((n, d) => n + d.tokens, 0) })
  return out
}
/** A share as a whole percentage; something that is there but rounds to nothing reads "<1%", not "0%". */
const pct = (v: number, of: number) => (of > 0 ? (v > 0 && v / of < 0.005 ? '<1%' : `${Math.round((v / of) * 100)}%`) : '')
type Fact = [value: string, label: string, title?: string]
/** What the weekday-by-hour grid adds up to. */
const hours = (heat: number[][]): Fact[] => {
  const of = (pick: (day: number, hour: number) => boolean) => heat.reduce((n, row, d) => n + row.reduce((m, v, h) => m + (pick(d, h) ? v : 0), 0), 0)
  const all = of(() => true)
  return [[pct(of((d) => d >= 5), all), 'At weekends'], [pct(of((_, h) => h < 9), all), 'Before 09:00'], [pct(of((_, h) => h >= 21), all), 'After 21:00']]
}
/** Small numbers under a graphic, each with its name: only the ones there are. */
function Facts({ items }: { items: (Fact | false | null | undefined)[] }) {
  const shown = items.filter(Boolean) as Fact[]
  if (!shown.length) return null
  return <div class="strip-stats facts">{shown.map(([value, label, title]) => <Stat key={label} value={value} label={label} title={title} />)}</div>
}

/** Today so far, against what a day usually comes to. */
function TodayCard({ base, span }: { base: Overview; span: number }) {
  const today = base.daily[base.daily.length - 1]
  if (!today) return null
  const usual = usualDay(base)
  const scale = Math.max(today.tokens, usual) * 1.15 || 1
  const say = againstUsual(today.tokens, usual)
  const week = base.daily.slice(-7).reduce((n, d) => n + d.tokens, 0)
  return (
    <Card span={span} label="Today" take={<span class="focal-num">{fmt(today.tokens)}<small>tokens</small></span>}>
      {usual > 0 && (
        <div class="vs-usual" title="A usual day: the middle one of the days you used it in the last 30. The tick marks it.">
          <PaceBar used={today.tokens / scale} pace={usual / scale} color="var(--c-work)" mark={`A usual day: ${fmt(usual)} tokens`} />
          <span>{say}</span><span class="v num">usual {fmt(usual)}</span>
        </div>
      )}
      <Facts items={[
        // `base.unpriced` is the 30 days': whether such a model was used today isn't known, so no "≥" here.
        today.cost > 0 && [usd(today.cost), 'At API prices', `What today would cost at API prices. Subscriptions are a flat fee.${base.unpriced?.length ? ` Not counted, if used today: ${base.unpriced.join(', ')} (no price known).` : ''}`],
        today.sessions > 0 && [fmt(today.sessions), 'Sessions'],
        today.active_seconds > 0 && [dur(today.active_seconds), 'Active'],
        week > today.tokens && [fmt(week), 'Last 7 days'],
      ]} />
    </Card>
  )
}

/** Plan limits from Claude Code (its status line): will they last, then each window as a pace bar. */
function LimitsCard({ w, span }: { w: Windows; span: number }) {
  const v = verdict(w)
  return (
    <Card span={span} label={<span title="Claude Code's own numbers, read from its status line">Plan limits</span>}
      take={<>{v.tone && <i class="dot" style={{ background: v.tone === 'bad' ? 'var(--c-bad)' : 'var(--c-wait)' }} />}{v.text}</>}>
      <LimitRows w={w} said={v.of} />
    </Card>
  )
}

/** No plan limits to show yet: the one answer this screen can't give until Claude Code's status
 *  line is read. Says so, with the switch (the same one as in Alerts). */
function LimitsOff({ on, set, span }: { on: boolean; set: (on: boolean) => void; span: number }) {
  const [err, setErr] = useState('')
  return (
    <Card span={span} label="Plan limits" take={on ? 'No plan limits to show yet' : 'Will your plan limit last?'}>
      <span class="quiet">{on ? 'How much of the 5-hour and weekly limits is used arrives with a reply in Claude Code on a Pro or Max plan. With an API key, or another tool, there are none.'
        : 'Claude Code tells its status line how much of your 5-hour and weekly limits is used. DeviceTally can read that and say whether they will last. Your own status line keeps showing.'}</span>
      {!on && <span class="btn-row"><button class="btn primary" onClick={() => { setErr(''); invoke('set_limits_feed', { on: true }).then(() => set(true), (e) => setErr(String(e))) }}>Read plan limits</button></span>}
      {err && <div class="notice bad" role="alert"><span>{err}</span></div>}
    </Card>
  )
}

/** The chosen period: its total and change, the days as a trend with the usual day drawn across, then the facts. */
function PeriodCard({ d, name, usual, span }: { d: Overview; name: string; usual: number; span: number }) {
  const t = d.totals
  const change = changeFrom(t.tokens, d.previous.tokens)
  const weekly = d.daily.length > 100
  const series = weekly ? byWeek(d.daily) : d.daily
  const top = d.daily.reduce((a, x) => (x.tokens > a.tokens ? x : a), d.daily[0])
  const on = d.daily.filter((x) => x.tokens > 0).length
  const short = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' })
  return (
    <Card span={span} label={`Last ${name}`} take={<span class="focal-num">{fmt(t.tokens)}<small>tokens</small></span>}
      right={change !== null && <Stat value={`${change >= 0 ? '↑' : '↓'} ${Math.abs(change)}%`} label={`vs the ${name} before`} />}>
      {series.length > 1 && <div class="trend-box">
        <Trend values={series.map((x) => x.tokens)} height={132} label={weekly ? 'Tokens per week' : 'Tokens per day'}
          format={(v, i) => `${weekly ? `Week of ${short(series[i].day)}` : dayName(series[i].day)} · ${fmt(v)}`}
          level={!weekly && usual ? { value: usual, label: `usual day ${fmt(usual)}` } : undefined} />
        <div class="daystrip-x"><span>{short(series[0].day)}</span>{series.length > 20 && <span>{short(series[Math.floor(series.length / 2)].day)}</span>}<span>{weekly ? 'This week' : 'Today'}</span></div>
      </div>}
      <Facts items={[
        t.cost > 0 && [atLeast(d) + usd(t.cost), 'At API prices', priced(d, 'What this usage would cost at API prices. Subscriptions are a flat fee.')],
        t.sessions > 0 && [fmt(t.sessions), 'Sessions'],
        t.active_seconds > 0 && [dur(t.active_seconds), 'Active'],
        top && top.tokens > 0 && [fmt(top.tokens), `Busiest · ${dayName(top.day)}`],
        d.daily.length > 1 && [`${on} of ${d.daily.length}`, 'Days used'],
      ]} />
    </Card>
  )
}

/** Where it went, by project: each with its share, and on this Mac what the agents finished there. */
function ProjectsCard({ d, range, history, here, span }: { d: Overview; range: string; history: Finished[]; here: boolean; span: number }) {
  const rows = d.by.project
  const total = rows.reduce((n, x) => n + x.tokens, 0)
  const name = (k: string) => d.labels.projects.find((p) => p.key === k)?.display_name ?? k
  // Finished tasks are kept for about a week, so they are only counted for Today and 7 days; and
  // they are this computer's Claude Code and Codex tasks, so not beside another computer's or
  // another tool's usage (`here`).
  const now = new Date()
  const since = !here ? 0 : range === '1' ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() : range === '7' ? Date.now() - 7 * 86_400_000 : 0
  const outcome = (project: string) => {
    const done = since ? history.filter((f) => f.at >= since && f.project === project) : []
    if (!done.length) return undefined
    const ok = done.filter((f) => f.receipt?.tests === 'passed').length
    return `${done.length} ${done.length === 1 ? 'task' : 'tasks'} done${ok ? ` · ${ok} with tests passed` : ''}`
  }
  const rest = rows.slice(6)
  const restSum = rest.reduce((n, x) => n + x.tokens, 0)
  return (
    <Card span={span} label="Projects" take={rows[0] ? `Mostly ${name(rows[0].key)}` : undefined}>
      <RankRows items={[
        ...rows.slice(0, 6).map((x) => ({ key: x.key, label: name(x.key), value: x.tokens, text: `${fmt(x.tokens)} · ${pct(x.tokens, total)}`, note: outcome(name(x.key)), title: 'Finished tasks are counted on this computer' })),
        ...(rest.length ? [{ key: ' rest', label: <span class="muted">{rest.length} more</span>, value: restSum, text: `${fmt(restSum)} · ${pct(restSum, total)}` }] : []),
      ]} />
    </Card>
  )
}

/** Where it went, by model, tool and computer: one bar of shares each (tools and computers only when there are several). */
function SharesCard({ d, admin, span }: { d: Overview; admin: boolean; span: number }) {
  const parts = (rows: ({ key: string } & Totals)[], name: (k: string) => string, color: (i: number) => string) => [
    ...rows.slice(0, 4).map((x, i) => ({ label: name(x.key), value: x.tokens, color: color(i) })),
    ...(rows.length > 4 ? [{ label: 'Other', value: rows.slice(4).reduce((n, x) => n + x.tokens, 0), color: color(4) }] : []),
  ]
  const tools = d.by.tool.length > 1
  const computers = admin && d.labels.devices.length > 1 && d.by.device.length > 1
  return (
    <Card span={span} label="Models" take={`Mostly ${modelName(d.by.model[0].key)}`}>
      <Share parts={parts(d.by.model, modelName, ramp)} />
      {tools && <><div class="sub-head">Tools</div><Share parts={parts(d.by.tool, (k) => d.labels.tools[k] ?? k, inkRamp)} /></>}
      {computers && <><div class="sub-head">Computers</div><Share parts={parts(d.by.device, (k) => d.labels.devices.find((v) => v.id === k)?.name ?? 'Unknown', inkRamp)} /></>}
    </Card>
  )
}

function OverviewTab({ admin }: { admin: boolean }) {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>('30')
  const [tool, setTool] = useState('')
  const [device, setDevice] = useState('')
  const filter = `${tool ? `&tool=${tool}` : ''}${device ? `&device=${device}` : ''}`
  const q = useLoad<Overview>(`/overview?days=${range}${filter}`)
  // Today and the usual day are read from the last 30 days, whatever period is shown below.
  const month = useLoad<Overview>(range === '30' ? null : `/overview?days=30${filter}`)
  const kept = useRef<Overview | undefined>(undefined)
  const fresh = q.data?.daily.length === 30 ? q.data : range === '30' ? undefined : month.data
  if (fresh) kept.current = fresh
  const base = kept.current && kept.current.totals.tokens > 0 ? kept.current : undefined
  const limits = useLimits()
  // Whether Claude Code's status line is being read for them (null: not known, nothing is offered).
  const [feed, setFeed] = useState<boolean | null>(null)
  useEffect(() => { invoke<boolean>('limits_feed').then(setFeed, () => {}) }, [])
  // Both known (`limits` is undefined while it loads) and there are none: the card that says why.
  const noLimits = limits === null && feed !== null
  const [history, setHistory] = useState<Finished[]>([])
  useEffect(() => { invoke<Finished[]>('agent_history').then(setHistory, () => {}) }, [])
  const rangeName = RANGES.find((r) => r[0] === range)![1].toLowerCase()
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>Usage</h1>
        {q.data && !(q.data as { local?: boolean }).local && q.data.labels.tools_seen.length > 0 && (
          <select aria-label="Tool" value={tool} onChange={(e) => setTool(e.currentTarget.value)}>
            <option value="">All tools</option>
            {['claude', ...q.data.labels.tools_seen].map((t) => <option key={t} value={t}>{q.data!.labels.tools[t] ?? t}</option>)}
          </select>
        )}
        {admin && q.data && q.data.labels.devices.length > 1 && (
          <select aria-label="Device" value={device} onChange={(e) => setDevice(e.currentTarget.value)}>
            <option value="">All devices</option>
            {q.data.labels.devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
        <Seg label="Period" value={range} options={RANGES} onChange={setRange} />
      </div>
      <AccountNotice admin={admin} />
      {(base || limits) && (
        <div class="grid">
          {base && <TodayCard base={base} span={limits || noLimits ? 7 : 12} />}
          {limits ? <LimitsCard w={limits} span={base ? 5 : 12} /> : noLimits && <LimitsOff on={feed!} set={setFeed} span={base ? 5 : 12} />}
        </div>
      )}
      <Load q={q}>
        {(d) => {
          const fallback = (d as { fallback?: string }).fallback
          const heat = range !== '1' && !!d.heat && d.heat.flat().some((v) => v > 0)
          const shares = d.by.model.length > 0
          if (d.totals.tokens === 0 && !d.by.project.length && !shares) {
            return <>{fallback && <FallbackNote error={fallback} />}<Card><Empty>{range === '1' ? 'Nothing used yet today.' : `Nothing used in the last ${rangeName}.`} It fills in as you use Claude Code.</Empty></Card></>
          }
          return (
            <>
              {fallback && <FallbackNote error={fallback} />}
              <div class="grid">
                {range !== '1' && <PeriodCard d={d} name={rangeName} usual={base ? usualDay(base) : 0} span={heat ? 7 : 12} />}
                {heat && <Card span={5} class="foot" label="When you code" take={busiest(d.heat!)}><Heat grid={d.heat!} /><Facts items={hours(d.heat!)} /></Card>}
                {d.daily.length > 100 && <Card span={12} label="Every day"><DayGrid days={d.daily.map((x) => ({ day: x.day, value: x.tokens }))} format={(v) => `${fmt(v)} tokens`} /></Card>}
                {d.by.project.length > 0 && <ProjectsCard d={d} range={range} history={history} here={!device && (!tool || tool === 'claude')} span={shares ? 7 : 12} />}
                {shares && <SharesCard d={d} admin={admin} span={d.by.project.length > 0 ? 5 : 12} />}
              </div>
            </>
          )
        }}
      </Load>
      {admin && <DevicesAtGlance selected={device} select={setDevice} />}
    </div>
  )
}

type Tracking = { account?: { uuid: string; email: string; status: string } }
/** Usage of a Claude account the admin hasn't approved isn't uploaded: say so, with the way out. */
function AccountNotice({ admin }: { admin: boolean }) {
  const [a, setA] = useState<Tracking['account'] | null>(null)
  useEffect(() => { invoke<Tracking>('tracking_status').then((t) => setA(t.account ?? null), () => {}) }, [])
  if (!a || !a.uuid || a.status === 'approved' || a.status === '') return null
  const approve = () => api(`/accounts/${a.uuid}`, 'PATCH', { status: 'approved' }).then(() => setA({ ...a, status: 'approved' }))
  return (
    <div class="notice" role="status">
      <span><b>{a.email || 'This Claude account'}</b> {a.status === 'ignored' ? 'is set to not be tracked' : 'is waiting for approval'}: its usage stays on this computer and isn't in these numbers.</span>
      {admin ? <button class="btn primary" onClick={approve}>Approve and track it</button> : <span class="stat-label">Ask your admin (Devices, Accounts)</span>}
    </div>
  )
}

// ---------- Sessions ----------
type SessionRow = { id: string; device_id: string; project_key: string; title: string | null; started_at: number; ended_at: number; active_seconds: number; tokens: number }
type Detail = {
  session: SessionRow & { entrypoint: string | null }
  prompts: { id: string; ts: number }[]
  turns: { id: string; ts: number; model: string | null; in_tok: number; out_tok: number; cache_write_tok: number; cache_read_tok: number; is_subagent: number; cost: number | null }[]
}

function SessionsTab({ admin }: { admin: boolean }) {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>('30')
  const [open, setOpen] = useState<string | null>(null)
  const [by, setBy] = useState<'new' | 'long' | 'big'>('new')
  const q = useLoad<SessionRow[]>(`/sessions?days=${range}`)
  const meta = useLoad<Overview>(`/overview?days=365`)
  const project = (k: string) => meta.data?.labels.projects.find((p) => p.key === k)?.display_name ?? k.replace(/^local\//, '')
  const devices = meta.data?.labels.devices ?? []
  if (open) return <SessionDetail id={open} admin={admin} back={() => setOpen(null)} project={project} devices={devices} />
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>Sessions</h1><Seg label="Range" value={range} options={RANGES} onChange={setRange} /></div>
      <Load q={q}>
        {(rows) => {
          if (!rows.length) return <Card><div class="empty">No Claude Code sessions in this range.</div></Card>
          // Sessions per day (the list holds the newest 50), and each one's share of the biggest.
          const iso = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
          const counts = new Map<string, number>()
          for (const r of rows) counts.set(iso(r.started_at), (counts.get(iso(r.started_at)) ?? 0) + 1)
          // Every day from the oldest listed session to today, so quiet days show as quiet.
          const perDay: [string, number][] = []
          for (let t = new Date(Math.min(...rows.map((r) => r.started_at))).setHours(0, 0, 0, 0); t <= Date.now(); t += 86_400_000) perDay.push([iso(t), counts.get(iso(t)) ?? 0])
          const top = Math.max(1, ...rows.map((r) => r.tokens))
          const active = rows.reduce((n, r) => n + r.active_seconds, 0)
          // Which ones stand out: the usual length, the longest, the one that took the most, the fullest day.
          const longest = rows.reduce((m, r) => (r.active_seconds > m.active_seconds ? r : m))
          const biggest = rows.reduce((m, r) => (r.tokens > m.tokens ? r : m))
          const fullest = perDay.reduce((m, d) => (d[1] > m[1] ? d : m))
          // Where the active time went: the five projects with the most, the rest as one.
          const per = new Map<string, number>()
          for (const r of rows) per.set(r.project_key, (per.get(r.project_key) ?? 0) + r.active_seconds)
          const ranked = [...per].sort((a, b) => b[1] - a[1])
          const time = [...ranked.slice(0, 5).map(([k, v], i) => ({ label: project(k), value: v, color: ramp(i) })), ...(ranked.length > 5 ? [{ label: `${ranked.length - 5} more`, value: ranked.slice(5).reduce((n, [, v]) => n + v, 0), color: 'var(--c-other)' }] : [])]
          const sorted = by === 'new' ? rows : [...rows].sort((a, b) => (by === 'long' ? b.active_seconds - a.active_seconds : b.tokens - a.tokens))
          return (<>
            <Card class={perDay.length <= 20 * 7 ? 'beside' : undefined} label={rows.length === 1 ? 'The latest session' : `The latest ${rows.length} sessions`} take={`${dur(active)} of active time, ${fmt(rows.reduce((n, r) => n + r.tokens, 0))} tokens`}>
              <DayGrid days={perDay.map(([day, n]) => ({ day, value: n }))} format={(v) => `${v} ${v === 1 ? 'session' : 'sessions'}`} />
              {time.length > 1 && <div class="sess-share"><span class="stat-label">Active time by project</span><Share parts={time} value={dur} /></div>}
              {rows.length > 2 && <Facts items={[
                [dur(median(rows.map((r) => r.active_seconds))), 'A usual session', 'The middle one by active time'],
                [dur(longest.active_seconds), `Longest · ${project(longest.project_key)}`, `Started ${when(longest.started_at)}`],
                [fmt(biggest.tokens), `Most tokens · ${project(biggest.project_key)}`, `Started ${when(biggest.started_at)}`],
                fullest[1] > 1 && [dayName(fullest[0]), `Fullest day · ${fullest[1]} sessions`],
              ]} />}
            </Card>
            <Card right={rows.length > 2 ? <Seg label="Order" value={by} options={[['new', 'Newest'], ['long', 'Longest'], ['big', 'Most tokens']] as const} onChange={setBy} /> : undefined}>
              <table class="list">
                <thead><tr><th>Started</th><th>Project</th>{admin && devices.length > 1 && <th>Device</th>}<th class="r">Active</th><th style={{ width: '22%' }}>Tokens</th></tr></thead>
                <tbody>
                  {sorted.map((s) => (
                    <tr key={s.id} tabIndex={0} onClick={() => setOpen(s.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(s.id)}>
                      <td class="num">{when(s.started_at)}</td>
                      {/* Titles are written from prompt text, so only the admin sees them. */}
                      <td>{project(s.project_key)}{admin && s.title && <div class="hint" style={{ margin: 0 }}>{s.title}</div>}</td>
                      {admin && devices.length > 1 && <td><span class="name"><Chip i={devices.findIndex((d) => d.id === s.device_id)} /> {devices.find((d) => d.id === s.device_id)?.name}</span></td>}
                      <td class="r num">{dur(s.active_seconds)}</td>
                      <td class="num"><div style={{ display: 'grid', gap: 3 }}>{fmt(s.tokens)}<Meter parts={[{ value: s.tokens }]} max={top} /></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>)
        }}
      </Load>
    </div>
  )
}

const turnTokens = (t: Detail['turns'][number]) => t.in_tok + t.out_tok + t.cache_write_tok + t.cache_read_tok

/** One session: its numbers, tokens per reply as a trend, then each prompt (time only) with the
 *  replies that followed it. Models, subagents and cost are the admin's. */
function SessionDetail({ id, admin, back, project, devices }: { id: string; admin: boolean; back: () => void; project: (k: string) => string; devices: { id: string; name: string }[] }) {
  const q = useLoad<Detail>(`/sessions/${encodeURIComponent(id)}`)
  // Long runs of replies under one prompt are folded until asked for.
  const [all, setAll] = useState<Record<number, boolean>>({})
  const head = q.data?.session
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region>
        <Back to="Sessions" onClick={back} />
        <h1 class="clip">{head ? (admin && head.title ? head.title : project(head.project_key)) : 'Session'}</h1>
        {head && <span class="head-meta">
          <StatusChip>{project(head.project_key)}</StatusChip>
          {devices.length > 1 && devices.some((x) => x.id === head.device_id) && <StatusChip><Chip i={devices.findIndex((x) => x.id === head.device_id)} />{devices.find((x) => x.id === head.device_id)!.name}</StatusChip>}
        </span>}
      </div>
      <Load q={q} shape="stack">
        {(d) => {
          const s = d.session
          const per = d.turns.map(turnTokens)
          const tok = per.reduce((a, n) => a + n, 0)
          const peak = Math.max(1, ...per)
          const cost = d.turns.reduce((a, t) => a + (t.cost ?? 0), 0)
          // Group replies under the prompt (time only) that preceded them.
          const steps: { at?: number; turns: Detail['turns'] }[] = []
          let pi = 0
          for (const t of d.turns) {
            while (pi < d.prompts.length && d.prompts[pi].ts <= t.ts) steps.push({ at: d.prompts[pi++].ts, turns: [] })
            if (!steps.length) steps.push({ turns: [] })
            steps.at(-1)!.turns.push(t)
          }
          const byModel = new Map<string, number>()
          for (const t of d.turns) if (t.model) byModel.set(t.model, (byModel.get(t.model) ?? 0) + turnTokens(t))
          const models = [...byModel].sort((a, b) => b[1] - a[1])
          const prompts = steps.filter((st) => st.at).length
          const plural = (n: number, one: string, many: string) => `${short(n)} ${n === 1 ? one : many}`
          return (
            <>
              <Card label={`${when(s.started_at)} to ${time(s.ended_at)}`} take={`${plural(d.turns.length, 'reply', 'replies')} to ${plural(prompts, 'prompt', 'prompts')}`}>
                <div class="sd-top">
                  <div class="strip-stats">
                    <Stat value={fmt(tok)} label="Tokens" />
                    <Stat value={dur(s.active_seconds)} label="Active" />
                    <Stat value={dur((s.ended_at - s.started_at) / 1000)} label="Start to end" />
                    {admin && <Stat value={usd(cost)} label="At API prices" title="What this session would cost at API prices. Subscriptions are a flat fee." />}
                  </div>
                  {admin && models.length > 0 && <Share parts={[...models.slice(0, 4).map(([m, n], i) => ({ label: modelName(m), value: n, color: ramp(i) })), ...(models.length > 4 ? [{ label: 'Other', value: models.slice(4).reduce((a, x) => a + x[1], 0), color: 'var(--c-other)' }] : [])]} />}
                </div>
                {per.length > 1 && <div class="chart-foot">
                  <Trend values={per} height={104} label="Tokens per reply over the session" format={(v, i) => `${time(d.turns[i].ts)} · ${short(v)} tokens`} />
                  <div class="ends"><span>{time(d.turns[0].ts)}</span><span>Tokens per reply</span><span>{time(d.turns.at(-1)!.ts)}</span></div>
                </div>}
              </Card>
              <Card label="Timeline" take={d.turns.length ? `The biggest reply used ${short(peak)} tokens` : 'No replies were recorded'}
                right={<span class="legend"><span><i class="tl-node ring" />Prompt</span><span><i class="tl-node" style={{ background: 'var(--c-work)' }} />Reply</span>{admin && d.turns.some((t) => t.is_subagent) && <span><i class="tl-node" style={{ background: 'var(--c-alt)' }} />Subagent</span>}</span>}>
                <div class="tl">
                  {steps.map((st, i) => {
                    const g = st.turns
                    const shown = all[i] || g.length <= 8 ? g : g.slice(0, 6)
                    const rest = g.slice(shown.length)
                    return (
                      <Fragment key={i}>
                        <div class="tl-row prompt">
                          <span class="tl-time num">{time(st.at ?? g[0]?.ts ?? s.started_at)}</span>
                          <i class="tl-node ring" />
                          <span class="fill-cell"><span class="clip"><b>{st.at ? 'Prompt' : 'Before the first prompt'}</b><span class="quiet">{plural(g.length, 'reply', 'replies')}</span></span><b class="num">{short(g.reduce((a, t) => a + turnTokens(t), 0))}</b></span>
                        </div>
                        {shown.map((t) => {
                          const n = turnTokens(t)
                          const sub = admin && !!t.is_subagent
                          const color = sub ? 'var(--c-alt)' : 'var(--c-work)'
                          return (
                            <div class="tl-row" key={t.id} title={`In ${short(t.in_tok)} · out ${short(t.out_tok)} · cache written ${short(t.cache_write_tok)} · cache read ${short(t.cache_read_tok)}`}>
                              <span class="tl-time num">{time(t.ts)}</span>
                              <i class="tl-node" style={{ background: color }} />
                              <span class="fill-cell"><i class="rank-fill" style={{ width: `${(n / peak) * 100}%`, background: color }} />
                                <span class="clip">{admin && t.model ? <StatusChip title={t.model}>{modelName(t.model)}</StatusChip> : <span>Reply</span>}{sub && <StatusChip color="var(--c-alt)">Subagent</StatusChip>}</span>
                                <b class="num">{short(n)}</b></span>
                            </div>
                          )
                        })}
                        {rest.length > 0 && <div class="tl-row"><span /><i class="tl-node" style={{ background: 'var(--c-other)' }} />
                          <span><button class="link-btn" onClick={() => setAll({ ...all, [i]: true })}>{plural(rest.length, 'more reply', 'more replies')} · {short(rest.reduce((a, t) => a + turnTokens(t), 0))} tokens</button></span></div>}
                      </Fragment>
                    )
                  })}
                </div>
              </Card>
            </>
          )
        }}
      </Load>
    </div>
  )
}

// ---------- Devices (admin) ----------
type Device = { id: string; name: string; os: string | null; arch: string | null; agent_version: string | null; last_seen: number | null; revoked_at: number | null; disconnect_requested_at?: number | null; checkins?: boolean[]; silent_since?: number | null
  health?: DeviceHealth | null; health_at?: number | null; disk_full_in_days?: number | null }
type DeviceHealth = { hooks?: 'locked' | 'user' | 'missing'; locked?: boolean; paused?: boolean; removed?: { path: string; at: number }[]; config_dirs?: string[]; disk_free?: number; disk_total?: number; app?: string; agent?: string; update_error?: string; app_at?: number; tracker_at?: number; app_running?: boolean; app_on_disk?: string; reopens?: boolean; server_blocked?: boolean
  hosts_lines?: string[]; hosts_changed_at?: number; dns_routed?: boolean; proxy?: string; events?: DeviceEvent[] }
type DeviceEvent = { at: number; kind: string; text: string }
/** Events worth the admin's attention (a lost internet connection isn't). */
const notable = (e: DeviceEvent) => !e.text.includes('no internet connection')

const TONE: Record<string, string> = { ok: 'var(--c-done)', warn: 'var(--c-wait)', bad: 'var(--c-bad)' }
/** A chip with its state as a dot: green fine, amber look at it, red a problem; none is neutral. */
const Flag = ({ kind, children, title }: { kind?: string; children: ComponentChildren; title?: string }) => (
  <StatusChip color={kind ? TONE[kind] : undefined} title={title}>{kind && <i class="dot" style={{ background: TONE[kind] }} />}{children}</StatusChip>
)

/** Under each computer in Devices: tracking health, what happened there, the projects it's meant
 *  for, its version and its disk, each as a small section. */
function DeviceDetails({ d, settings, saved }: { d: Device; settings: SettingRow[]; saved: () => void }) {
  const h = d.health
  const own = JSON.parse(settings.find((r) => r.scope === 'device' && r.scope_id === d.id)?.json ?? '{}') as { allowed_projects?: string[]; app_updates?: string; update_now?: number }
  const globalUpdates = (JSON.parse(settings.find((r) => r.scope === 'global')?.json ?? '{}') as { app_updates?: string }).app_updates === 'ask' ? 'ask' : 'auto'
  const [mine, setMine] = useState('')
  useEffect(() => { import('@tauri-apps/api/app').then((m) => m.getVersion()).then(setMine, () => {}) }, [])
  const behind = !!(h?.app && mine && newer(mine, h.app))
  const setDevice = async (patch: Record<string, unknown>) => { await api(`/settings/device/${d.id}`, 'PUT', { ...own, ...patch }); saved() }
  const asked = own.update_now && (!d.health_at || d.health_at < own.update_now + 10 * 60_000) && behind
  const allowed = own.allowed_projects ?? []
  const month = useLoad<Overview>(`/overview?days=30&device=${d.id}`)
  const week = useLoad<Overview>(`/overview?days=7&device=${d.id}`)
  const [editing, setEditing] = useState<string[] | null>(null)
  const name = (k: string) => month.data?.labels.projects.find((p) => p.key === k)?.display_name ?? k.split('/').pop() ?? k
  const outside = allowed.length ? (week.data?.by.project ?? []).filter((p) => p.tokens > 0 && !allowed.includes(p.key)) : []
  const recentRemoved = (h?.removed ?? []).filter((r) => Date.now() - r.at < 7 * 86400_000)
  const save = async () => {
    await api(`/settings/device/${d.id}`, 'PUT', { ...own, allowed_projects: editing })
    setEditing(null); saved()
  }
  const badges: [string, string, string][] = [] // [kind, text, title]
  if (h) {
    badges.push(h.locked ? ['ok', 'Locked', 'Tracking is in Claude Code\'s system-wide settings'] : ['', 'Not locked', 'Settings → Lock this computer, on that computer'])
    if (h.hooks === 'missing') badges.push(['bad', 'Tracking hooks missing', 'Claude Code isn\'t reporting to DeviceTally on this computer'])
    if (h.paused) badges.push(['warn', 'Tracking paused', 'Someone ran "devicetally pause"'])
    const lines = h.hosts_lines?.length ? `\n\nLines:\n${h.hosts_lines.join('\n')}${h.hosts_changed_at ? `\n\nHosts file last changed ${new Date(h.hosts_changed_at).toLocaleString()}` : ''}` : ''
    if (h.server_blocked) badges.push(['bad', 'Blocked in the hosts file', 'Someone added a line to this computer\'s hosts file (/etc/hosts) that sends the DeviceTally server\'s address nowhere. Usage still gets through, because DeviceTally routes around it. To remove it, delete the line with the server\'s address from /etc/hosts on that computer (needs its admin password).' + lines])
    else if (h.hosts_lines?.length) badges.push(['bad', 'Server redirected in the hosts file', 'This computer\'s hosts file sends the DeviceTally server\'s name to another address. DeviceTally tries the real address when that one fails.' + lines])
    if (h.dns_routed && !h.server_blocked) badges.push(['bad', 'DNS blocks DeviceTally', 'This computer\'s DNS (or a blocker such as NextDNS, AdGuard or Pi-hole, or the network\'s) gives the server a wrong address or none. Usage still gets through: DeviceTally asks 1.1.1.1 for the real address and checks the server\'s certificate.'])
    if (h.proxy) badges.push(['', 'Uses a proxy', h.proxy])
    if (recentRemoved.length) badges.push(['bad', `${recentRemoved.length} transcript${recentRemoved.length > 1 ? 's' : ''} deleted`, recentRemoved.map((r) => r.path).join('\n')])
    if (h.config_dirs?.length) badges.push([h.locked ? '' : 'warn', `Other Claude settings folder${h.config_dirs.length > 1 ? 's' : ''}${h.locked ? ' (covered by the lock)' : ''}`, h.config_dirs.join('\n')])
  } else badges.push(['', 'No health report yet', 'Reports come from DeviceTally 0.10 or newer on that computer'])
  const eventWhen = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return (
    <div class="dd">
      <section>
        <div class="sub-head">Tracking</div>
        <div class="dd-chips">{badges.map(([k, t, title]) => <Flag key={t} kind={k} title={title}>{t}</Flag>)}</div>
      </section>
      {!!h?.events?.length && (
        <section>
          <div class="sub-head">Events<span class="quiet">{h.events.length}, the last {ago(h.events[h.events.length - 1].at)}</span></div>
          <ol class="ev">{[...h.events].reverse().map((e) => (
            <li key={e.at + e.kind} class={notable(e) ? '' : 'minor'}><i aria-hidden="true" /><span>{e.text}<span class="quiet num">{eventWhen(e.at)}</span></span></li>
          ))}</ol>
        </section>
      )}
      <section>
        <div class="sub-head">Projects{!editing && <button class="link-btn" onClick={() => setEditing(allowed)}>Change</button>}</div>
        {!editing ? (
          <div class="dd-chips">
            {allowed.length ? allowed.map((k) => <Flag key={k}>{name(k)}</Flag>) : <Flag title="No list of projects: nothing is flagged">Any project</Flag>}
            {outside.length > 0 && <Flag kind="bad" title="In the last 7 days">Used outside: {outside.map((p) => name(p.key)).join(', ')}</Flag>}
          </div>
        ) : (
          <>
            <div class="dd-chips" role="group" aria-label="Projects this computer is meant for">
              {(month.data?.by.project ?? []).map((p) => (
                <button key={p.key} class="chip" aria-pressed={editing.includes(p.key)} onClick={() => setEditing(editing.includes(p.key) ? editing.filter((x) => x !== p.key) : [...editing, p.key])}>{name(p.key)}</button>
              ))}
              {!month.data?.by.project.length && <span class="quiet">No projects used on this computer yet.</span>}
            </div>
            <span class="quiet">Used here in the last 30 days. Use outside the chosen ones is flagged; none chosen means any.</span>
            <span class="btn-row"><button class="btn primary" onClick={save}>Save</button><button class="btn" onClick={() => setEditing(null)}>Cancel</button></span>
          </>
        )}
      </section>
      <section>
        <div class="sub-head">App
          <select aria-label="Updates" title="How this computer gets new versions" value={own.app_updates ?? ''} onChange={(e) => { const v = e.currentTarget.value; setDevice({ app_updates: v || undefined }) }}>
            <option value="">Updates: default ({globalUpdates === 'auto' ? 'automatic' : 'ask'})</option><option value="ask">Updates: ask the user</option><option value="auto">Updates: automatic</option></select></div>
        <div class="dd-chips">
          <Flag kind={h?.app ? (behind ? 'warn' : 'ok') : ''} title={`App ${h?.app ?? 'unknown'} · tracker ${h?.agent ?? d.agent_version ?? 'unknown'}`}>{h?.app ? `Version ${h.app}${behind ? `, ${mine} is out` : ', up to date'}` : 'Version unknown'}</Flag>
          {h?.update_error && <Flag kind="bad" title={h.update_error}>Couldn't update{/permission|denied|not permitted|read-only/i.test(h.update_error) ? ': needs admin rights there' : ''}</Flag>}
          {behind && <button class="btn" disabled={!!asked} title="It updates at its next check-in (within about 5 minutes) and restarts there by itself" onClick={() => setDevice({ update_now: Date.now(), update_for: mine })}>{asked ? 'Update requested' : 'Update now'}</button>}
        </div>
      </section>
      {(!!h?.disk_total || !!d.health_at) && (
        <section>
          <div class="sub-head">Disk</div>
          <dl class="kv">
            {!!h?.disk_total && <><dt>Free</dt><dd class="num">{gbText(h.disk_free ?? 0)} of {gbText(h.disk_total)}</dd></>}
            {d.disk_full_in_days != null && <><dt>Full in about</dt><dd class="num">{d.disk_full_in_days < 30 && <i class="dot" style={{ background: 'var(--c-wait)' }} />}{d.disk_full_in_days < 14 ? `${d.disk_full_in_days} days` : `${Math.round(d.disk_full_in_days / 7)} weeks`}</dd></>}
            {!!d.health_at && <><dt>Reported</dt><dd>{ago(d.health_at)}</dd></>}
          </dl>
        </section>
      )}
    </div>
  )
}
const OS: Record<string, string> = { darwin: 'macOS', linux: 'Linux', windows: 'Windows' }

/** What a computer that is on but whose app is closed gets. On a Mac the tracker says, from 2.7
 *  on, whether it opens the app again (`reopens`: an update closed it, or it was asked to update;
 *  three times for a version) and which version is installed there. A tracker from before 2.7
 *  can't open the app and can't say whether a newer one will: it first updates itself, once a
 *  day, unless "Automatic tracker updates" is off for that computer. `mine`: the version the
 *  computer is asked to get; `asks`: its user is asked before an update. */
const closedApp = (d: Device, mine: string, trackerUpdates: boolean, asks: boolean) => {
  const h = d.health, tracker = h?.agent ?? d.agent_version
  const closed = asks ? 'DeviceTally is closed there: its user is asked once it is opened' : 'DeviceTally is closed there: it updates once it is opened'
  if (d.os !== 'darwin' || !tracker) return closed
  if (newer('2.7.0', tracker)) return trackerUpdates ? 'DeviceTally is closed there: its tracker updates itself within a day, and can then open it' : closed
  if (h?.reopens) return 'DeviceTally is closed there: its tracker opens it within 5 minutes'
  return h?.app_on_disk && !newer(mine, h.app_on_disk) ? `DeviceTally ${h.app_on_disk} is installed there but closed: it starts at the next login, or when it is opened` : closed
}

/** Devices, first: is every computer on the same version, and if not, which one is behind and
 *  why. The admin's app asks the ones behind to update (`level_versions` in the app); a computer
 *  that is off can only update when it is next on, and this says so. */
function VersionsCard({ list, settings }: { list: Device[]; settings: SettingRow[] }) {
  const [mine, setMine] = useState('')
  useEffect(() => { import('@tauri-apps/api/app').then((m) => m.getVersion()).then(setMine, () => {}) }, [])
  if (!mine || list.length < 2) return null
  const row = (scope: string, id: string) => JSON.parse(settings.find((r) => r.scope === scope && r.scope_id === id)?.json ?? '{}') as { app_updates?: string; auto_update?: boolean }
  const asks = (d: Device) => (row('device', d.id).app_updates ?? row('global', '').app_updates) === 'ask'
  const trackerUpdates = (d: Device) => (row('device', d.id).auto_update ?? row('global', '').auto_update) !== false
  const on = (d: Device) => health(d.last_seen).state === 'online'
  const same = list.filter((d) => d.health?.app === mine)
  const others = list.filter((d) => d.health?.app !== mine).sort((a, b) => (b.last_seen ?? 0) - (a.last_seen ?? 0))
  const why = (d: Device) => {
    const h = d.health
    if (!h?.app) return 'has not said its version yet'
    if (newer(h.app, mine)) return `${h.app} · newer than this computer, which updates next`
    // The tracker says whether the app runs; the app may have checked in since. A closed app
    // comes before "its user is asked": nobody is asked while no DeviceTally runs there.
    const shut = on(d) && h.app_running === false && (h.tracker_at ?? 0) > (h.app_at ?? 0)
    const next = h.update_error ? `couldn't update${/permission|denied|not permitted|read-only/i.test(h.update_error) ? ': needs admin rights there' : ''}`
      : shut ? closedApp(d, mine, trackerUpdates(d), asks(d))
        : asks(d) ? 'its user is asked to update'
          : !on(d) ? 'updates when it is next on' : 'updates at its next check-in, within 5 minutes'
    return `${h.app} · ${on(d) ? 'on now' : d.last_seen ? `off since ${Date.now() - d.last_seen < 86400_000 ? time(d.last_seen) : new Date(d.last_seen).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'never seen'} · ${next}`
  }
  return (
    <Card label="Versions" take={others.length ? `${same.length} of ${list.length} computers ${same.length === 1 ? 'is' : 'are'} on ${mine}` : `Every computer is on ${mine}`}>
      <div class="ver-row" role="img" aria-label={`${same.length} of ${list.length} on ${mine}`}>
        {[...same, ...others].map((d) => <i key={d.id} class={d.health?.app === mine ? 'same' : on(d) ? 'soon' : ''} title={`${d.name}: ${d.health?.app ?? 'unknown'}`} />)}
      </div>
      {others.length > 0 && (
        <div class="notes" role="status">
          {others.map((d) => <div key={d.id} class="note"><span class={`note-ic ${on(d) ? 'warn' : 'quiet'}`} aria-hidden="true" /><span><b>{d.name}</b> · {why(d)}</span></div>)}
        </div>
      )}
    </Card>
  )
}

function DevicesTab({ server }: { server: string }) {
  const q = useLoad<Device[]>('/devices')
  const settings = useLoad<SettingRow[]>('/settings')
  const usage = useLoad<Overview>('/overview?days=30')
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  const [err, setErr] = useState('')
  const live = (q.data ?? []).filter((d) => !d.revoked_at)
  const create = async (e: Event) => {
    e.preventDefault()
    try {
      setCode((await api<{ code: string }>('/devices/enroll', 'POST', { name })).code)
    } catch (x) { setErr(String(x)) }
  }
  // Inline, not prompt()/confirm(): those browser dialogs don't appear in the app window.
  const [edit, setEdit] = useState<{ id: string; mode: 'rename' | 'disconnect'; name: string } | null>(null)
  const act = (fn: () => Promise<unknown>) => async (e?: Event) => {
    e?.preventDefault()
    try { await fn(); setEdit(null); q.reload() } catch (x) { setErr(String(x)) }
  }
  const rename = (d: Device, name: string) => act(() => api(`/devices/${d.id}`, 'PATCH', { name: name.trim() }))
  const revoke = (d: Device) => act(() => api(`/devices/${d.id}`, 'PATCH', { revoked: true }))
  const decline = async (d: Device) => { await api(`/devices/${d.id}`, 'PATCH', { decline_disconnect: true }); q.reload() }
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => setCopied(t))
  const cmds = code ? [['macOS / Linux', `curl -fsSL ${server}/i/${code} | sh`], ['Windows', `irm ${server}/i/${code} | iex`]] : []
  // A ready-to-send note for the other computer: install the app, then join with these two values.
  const invite = code ? `To add a computer to DeviceTally:
1. Install the app. macOS / Linux, in Terminal:
   curl -fsSL ${server}/app | sh
   Windows: https://github.com/bipul0525/devicetally/releases/latest
2. Open DeviceTally and choose "Join with a code".
   Server address: ${server}
   Code: ${code} (valid 15 minutes)` : ''
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>Devices</h1><span class="stat-label">{live.filter((d) => health(d.last_seen).state === 'online').length} of {live.length} reporting</span>
        <button class="btn primary" onClick={() => { setAdding(true); setCode(null); setName('') }}>Add a computer</button></div>
      <Requests />
      {adding && (
        <div class="group" style={{ padding: 12 }}>
          {!code ? (
            <form class="name-row" style={{ padding: 0 }} onSubmit={create}>
              <input aria-label="Device name" placeholder="Office PC" required value={name} onInput={(e) => setName(e.currentTarget.value)} />
              <button class="btn primary">Create code</button><button type="button" class="btn" onClick={() => setAdding(false)}>Cancel</button>
            </form>
          ) : (
            <div class="section">
              <div><span class="hint" style={{ margin: 0 }}>One-time code, valid 15 minutes</span><div class="big num" style={{ letterSpacing: '0.12em' }}>{code}</div></div>
              <span class="hint" style={{ margin: 0 }}>Send this to the other computer (or read it from there):</span>
              <div class="cmd"><code style={{ whiteSpace: 'pre', fontSize: 11 }}>{invite}</code><button class="btn" onClick={() => copy(invite)}>{copied === invite ? 'Copied' : 'Copy'}</button></div>
              <span class="hint" style={{ margin: 0 }}>Or, without the app, connect it from a terminal:</span>
              {cmds.map(([l, c]) => (
                <div key={l} class="cmd"><span class="hint" style={{ margin: 0, width: 92 }}>{l}</span><code>{c}</code><button class="btn" onClick={() => copy(c)}>{copied === c ? 'Copied' : 'Copy'}</button></div>
              ))}
              <div class="actions"><button class="btn" onClick={() => { setAdding(false); q.reload() }}>Done</button></div>
            </div>
          )}
          {err && <p class="err">{err}</p>}
        </div>
      )}
      <Load q={q}>
        {(list) => {
          const tokens = (id: string) => usage.data?.by.device.find((x) => x.key === id)?.tokens ?? 0
          const top = Math.max(1, ...list.map((d) => tokens(d.id)))
          // Not heard from for a month: kept, folded away, so the page is about the computers in use.
          const gone = (d: Device) => !d.revoked_at && !!d.last_seen && Date.now() - d.last_seen > 30 * 86400_000
          const cards = (some: Device[]) => (
            <div class="grid2">
              {some.map((d) => {
                const i = list.indexOf(d)
                const h = d.health
                const state = d.revoked_at ? 'off' : d.silent_since ? 'silent' : h?.server_blocked ? 'blocked' : h?.paused ? 'paused' : health(d.last_seen).state
                const chip = { off: ['Disconnected', 'var(--c-other)'], silent: [`Silent since ${ago(d.silent_since ?? 0)}`, 'var(--c-bad)'], blocked: ['Server blocked', 'var(--c-bad)'], paused: ['Paused', 'var(--c-wait)'], online: ['Reporting', 'var(--c-done)'], idle: [`Idle · seen ${ago(d.last_seen)}`, 'var(--c-wait)'], offline: ['Offline', 'var(--c-bad)'] }[state]!
                const disk = h?.disk_total ? 1 - (h.disk_free ?? 0) / h.disk_total : null
                return (
                  <section class="card" key={d.id} style={d.revoked_at ? { opacity: 0.55 } : undefined}>
                    <div class="card-head">
                      <div><span class="card-take"><Chip i={i} /> {d.name}</span><span class="card-label">{d.os ? `${OS[d.os] ?? d.os} · ${h?.app ?? `tracker ${d.agent_version ?? '?'}`}` : 'Waiting for its first sync'}{h?.locked ? ' · locked' : ''}</span></div>
                      <StatusChip color={chip[1]}>{chip[0]}</StatusChip>
                    </div>
                    {!d.revoked_at && <>
                      <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                        {disk !== null && <LimitRing value={disk} size={54} label="Disk" sub={d.disk_full_in_days != null ? `Full in about ${d.disk_full_in_days} days` : undefined} />}
                        <div style={{ flex: 1, display: 'grid', gap: 10, minWidth: 0 }}>
                          <div class="hbar-row"><span class="stat-label">Tokens, 30 days</span><span class="v num">{fmt(tokens(d.id))}</span><Meter parts={[{ value: tokens(d.id) }]} max={top} /></div>
                          {d.checkins && <div class="hbar-row" title="One cell per hour, oldest first"><span class="stat-label">Check-ins, 24 hours</span><span class="v num">{d.checkins.filter(Boolean).length}/24</span><div style={{ gridColumn: '1 / -1' }}><Strip cells={d.checkins} /></div></div>}
                        </div>
                      </div>
                      {d.disconnect_requested_at && <div class="notice"><span>Asks to be disconnected · {ago(d.disconnect_requested_at)}</span><button class="btn" onClick={() => decline(d)}>Decline</button><button class="btn primary" onClick={revoke(d)}>Approve</button></div>}
                      {edit?.id === d.id ? (
                        edit.mode === 'rename' ? (
                          <form class="inline-confirm" style={{ justifyContent: 'flex-start' }} onSubmit={rename(d, edit.name)}>
                            <input class="in" style={{ width: 180 }} aria-label="New name" value={edit.name} onInput={(e) => setEdit({ ...edit, name: e.currentTarget.value })} />
                            <button class="btn primary" disabled={!edit.name.trim()}>Save</button><button type="button" class="btn" onClick={() => setEdit(null)}>Cancel</button>
                          </form>
                        ) : (
                          <span class="inline-confirm" style={{ justifyContent: 'flex-start' }}><span>Stop tracking it now? Past usage stays.</span>
                            <button class="btn danger" onClick={revoke(d)}>Disconnect</button><button class="btn" onClick={() => setEdit(null)}>Cancel</button></span>
                        )
                      ) : null}
                      <details><summary class="stat-label" style={{ display: 'flex', gap: 10 }}>Details
                        <span class="spacer" />
                        <button class="link-btn" onClick={(e) => { e.preventDefault(); setEdit({ id: d.id, mode: 'rename', name: d.name }) }}>Rename</button>
                        <button class="link-btn" onClick={(e) => { e.preventDefault(); setEdit({ id: d.id, mode: 'disconnect', name: d.name }) }}>Disconnect</button></summary>
                        <DeviceDetails d={d} settings={settings.data ?? []} saved={settings.reload} />
                      </details>
                    </>}
                  </section>
                )
              })}
            </div>
          )
          const old = list.filter(gone)
          return (<>
            <VersionsCard list={list.filter((d) => !d.revoked_at)} settings={settings.data ?? []} />
            {cards(list.filter((d) => !gone(d)))}
            {old.length > 0 && <details class="card"><summary>Not seen for a month or more · {old.length}</summary>{cards(old)}</details>}
          </>)
        }}
      </Load>
      <AccountsSection />
      <TrustSettings />
      <AuditLog />
    </div>
  )
}

// ---------- People (admin) ----------
// One owner, several computers: a "person" is a Claude account. Waiting accounts come first.
type Person = { uuid: string; email: string | null; display_name: string | null; plan: string | null; status: 'approved' | 'ignored' | 'pending'; today: number; week: number; month: number; last_active: number | null; devices: { id: string; name: string }[] }

// Shown under Devices: most people use one account, so it doesn't need its own tab.
const ACCOUNT: Record<Person['status'], [string, string, string]> = {
  pending: ['Waiting', 'warn', 'Not tracked until you approve it'],
  approved: ['Tracked', 'ok', 'Its usage is uploaded and counted'],
  ignored: ['Ignored', '', 'Its usage stays on the computers and is not counted'],
}

function AccountsSection() {
  const q = useLoad<Person[]>('/people')
  const set = async (uuid: string, status: string) => { await api(`/accounts/${uuid}`, 'PATCH', { status }); q.reload() }
  const n = q.data?.length ?? 0
  const waiting = q.data?.filter((p) => p.status === 'pending').length ?? 0
  const tracked = q.data?.filter((p) => p.status === 'approved').length ?? 0
  const top = Math.max(1, ...(q.data ?? []).map((p) => p.month))
  return (
    <Card label="Claude accounts" take={!q.data || !n ? undefined : `${n} ${n === 1 ? 'account' : 'accounts'}, ${waiting ? `${waiting} waiting for you` : tracked === n ? (n === 1 ? 'tracked' : 'all tracked') : `${tracked} tracked`}`}
      right={waiting > 0 ? <span class="stat-label">A new account is not tracked until you approve it</span> : undefined}>
      <Load q={q}>
        {(list) => !list.length ? <div class="empty">No accounts yet. They appear after a computer's first sync.</div> : (
          <div class="rows">
            {list.map((p) => {
              const [label, kind, hint] = ACCOUNT[p.status]
              return (
                <div class={`acct${p.status === 'ignored' ? ' off' : ''}`} key={p.uuid}>
                  <span class="acct-who"><b class="clip">{p.email ?? p.display_name ?? p.uuid}</b>
                    <span class="quiet clip">{p.devices.length ? p.devices.map((d) => d.name).join(', ') : p.status === 'approved' ? 'No recent use' : 'No computer yet'}</span></span>
                  <span><Flag kind={kind} title={hint}>{label}</Flag></span>
                  <span class="fill-cell" title={`Today ${fmt(p.today)} · 7 days ${fmt(p.week)} · 30 days ${fmt(p.month)}`}>
                    <i class="rank-fill" style={{ width: `${(p.month / top) * 100}%`, background: 'var(--c-work)' }} />
                    <b class="num">{fmt(p.month)} in 30 days</b></span>
                  <span class="quiet num" title="Last active">{ago(p.last_active)}</span>
                  <span class="btn-row">
                    {p.status === 'pending' && <button class="btn" onClick={() => set(p.uuid, 'ignored')}>Ignore</button>}
                    {p.status === 'pending' && <button class="btn primary" onClick={() => set(p.uuid, 'approved')}>Approve</button>}
                    {p.status === 'approved' && <button class="btn" onClick={() => set(p.uuid, 'ignored')}>Stop tracking</button>}
                    {p.status === 'ignored' && <button class="btn" onClick={() => set(p.uuid, 'approved')}>Track</button>}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </Load>
    </Card>
  )
}

// ---------- Prompts (admin, reached from Settings only) ----------
type PromptRow = { id: string; ts: number; text: string | null; project_key: string; device_id: string; session_id: string; title: string | null }

const dayLabel = (ts: number) => {
  const d = new Date(ts), now = new Date()
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  const full = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  if (same(d, now)) return `Today · ${full}`
  if (same(d, new Date(now.getTime() - 86400_000))) return `Yesterday · ${full}`
  return full
}
// On each prompt: "Thu, 1 Oct · 6:44 PM" (with the year when it isn't this year).
const promptWhen = (ts: number) => {
  const d = new Date(ts)
  const date = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
  return `${date} · ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}

function Highlight({ text }: { text: string }) {
  return <>{text.split('\u0002').map((part, i) => {
    if (!i) return part
    const [hit, rest = ''] = part.split('\u0003')
    return <><mark>{hit}</mark>{rest}</>
  })}</>
}

// Admin only, reached from Settings: prompts by device and day, newest first.
const PROMPT_RANGES = [['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', 'Year'], ['custom', 'Dates']] as const
const RANGES_TEXT: Record<string, string> = { 1: 'Today', 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days', 365: 'Last 12 months', custom: 'Chosen dates' }

function PromptsView({ back }: { back: () => void }) {
  // Prompts opened in full (the list has the first 400 characters).
  const [full, setFull] = useState<Record<string, string>>({})
  const [text, setText] = useState('')
  const [q2, setQ2] = useState('')
  const [device, setDevice] = useState('')
  const [project, setProject] = useState('')
  const [range, setRange] = useState<(typeof PROMPT_RANGES)[number][0]>('30')
  const [dates, setDates] = useState({ from: '', to: '' })
  useEffect(() => { const t = setTimeout(() => setQ2(text.trim()), 300); return () => clearTimeout(t) }, [text])
  const usage = useLoad<DeviceUsage[]>('/device-usage')
  const labels = useLoad<Overview>('/overview?days=365')
  const settings = useLoad<SettingRow[]>('/settings')
  // A device's allowed projects (Devices → Projects); prompts elsewhere are flagged.
  const allowedOn = (id: string) => (JSON.parse(settings.data?.find((r) => r.scope === 'device' && r.scope_id === id)?.json ?? '{}').allowed_projects ?? []) as string[]
  // Device names come from the overview (every server version); last-prompt times when the server has them.
  const devices = (labels.data?.labels.devices ?? []).map((d, chip) => ({ ...d, chip, last_prompt: usage.data?.find((u) => u.id === d.id)?.last_prompt ?? null }))
  const projects = (labels.data?.labels.projects ?? []).slice().sort((a, b) => (a.display_name ?? a.key).localeCompare(b.display_name ?? b.key))
  const projectName = (key: string) => projects.find((p) => p.key === key)?.display_name ?? key.split('/').pop() ?? key
  const dev = (id: string) => devices.find((d) => d.id === id)
  const when_ = range === 'custom' ? `${dates.from ? `&from=${dates.from}` : ''}${dates.to ? `&to=${dates.to}` : ''}${!dates.from ? '&days=3650' : ''}` : `&days=${range}`
  const base = `/prompts?${when_.slice(1)}${device ? `&device=${device}` : ''}${project ? `&project=${encodeURIComponent(project)}` : ''}${q2 ? `&q=${encodeURIComponent(q2)}` : ''}`
  // Newest 50 first; "Load more" asks for the 50 before the oldest shown.
  const [rows, setRows] = useState<PromptRow[]>([])
  const [state, setState] = useState<{ loading: boolean; more: boolean; error: string }>({ loading: true, more: false, error: '' })
  const load = (before?: number) => {
    setState((s) => ({ ...s, loading: true, error: '' }))
    api<PromptRow[]>(`${base}${before ? `&before=${before}` : ''}`).then((r) => {
      setRows((old) => (before ? [...old, ...r] : r))
      setState({ loading: false, more: r.length >= 50, error: '' })
    }, (e) => setState({ loading: false, more: false, error: String(e) }))
  }
  useEffect(() => { setRows([]); load() }, [base])
  const groups: [string, PromptRow[]][] = []
  for (const p of rows) {
    const label = dayLabel(p.ts)
    if (groups.at(-1)?.[0] !== label) groups.push([label, []])
    groups.at(-1)![1].push(p)
  }
  const filtered = !!(device || project || q2 || range !== '30')
  const clear = () => { setDevice(''); setProject(''); setText(''); setRange('30') }
  // Prompts per day, from what is loaded: back to the oldest one shown while there is more to
  // load, and over the whole range once everything is here (so quiet days show as quiet).
  const iso = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const counts = new Map<string, number>()
  for (const p of rows) counts.set(iso(p.ts), (counts.get(iso(p.ts)) ?? 0) + 1)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const oldest = rows.length ? new Date(rows.at(-1)!.ts).setHours(0, 0, 0, 0) : today.getTime()
  const rangeStart = range === 'custom' ? (dates.from ? new Date(`${dates.from}T00:00:00`).getTime() : oldest) : new Date(today.getFullYear(), today.getMonth(), today.getDate() - (Number(range) - 1)).getTime()
  const first = new Date(state.more || state.loading ? oldest : Math.min(oldest, rangeStart))
  const perDay: { day: string; value: number }[] = []
  for (let i = 0; ; i++) {
    const t = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i).getTime()
    if (t > today.getTime() || i > 3660) break
    perDay.push({ day: iso(t), value: counts.get(iso(t)) ?? 0 })
  }
  const busiest = [...counts].sort((a, b) => b[1] - a[1])[0]
  const count = (n: number) => `${fmt(n)} ${n === 1 ? 'prompt' : 'prompts'}`
  const scope = [RANGES_TEXT[range], device ? dev(device)?.name : 'All devices', project ? projectName(project) : '', q2 ? `“${q2}”` : ''].filter(Boolean).join(' · ')
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region>
        <Back to="Settings" onClick={back} /><h1>Prompts</h1>
        <input class="pr-search" type="search" placeholder="Search prompt text" aria-label="Search prompts" value={text} onInput={(e) => setText(e.currentTarget.value)} />
        <select aria-label="Project" value={project} onChange={(e) => setProject(e.currentTarget.value)}>
          <option value="">All projects</option>
          {projects.map((p) => <option key={p.key} value={p.key}>{p.display_name ?? p.key}</option>)}
        </select>
        {range === 'custom' && <span class="head-meta">
          <input type="date" aria-label="From" value={dates.from} onInput={(e) => setDates({ ...dates, from: e.currentTarget.value })} /><span class="stat-label">to</span>
          <input type="date" aria-label="To" value={dates.to} onInput={(e) => setDates({ ...dates, to: e.currentTarget.value })} />
        </span>}
        <Seg label="When" value={range} options={PROMPT_RANGES} onChange={setRange} />
      </div>
      <Card label={scope} take={state.loading && !rows.length ? 'Loading…' : !rows.length ? 'No prompts' : `${state.more ? `The latest ${count(rows.length)}` : count(rows.length)} on ${counts.size} ${counts.size === 1 ? 'day' : 'days'}${busiest && counts.size > 1 ? `, ${busiest[1]} on ${new Date(`${busiest[0]}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}` : ''}`}
        right={filtered ? <button class="btn" onClick={clear}>Clear filters</button> : undefined}>
        {rows.length > 0 && (perDay.length <= 100
          ? <DayStrip days={perDay} format={count} />
          : <DayGrid days={perDay} format={count} />)}
        <div class="pr-devices" role="group" aria-label="Device">
          <button class="chip" aria-pressed={!device} onClick={() => setDevice('')}>All devices</button>
          {devices.map((d) => (
            <button key={d.id} class="chip" aria-pressed={device === d.id} onClick={() => setDevice(d.id)}>
              <Chip i={d.chip} />{d.name}{usage.data && <span class="quiet">last prompt {ago(d.last_prompt)}</span>}
            </button>
          ))}
        </div>
      </Card>
      {state.error && <ErrorState error={state.error} retry={() => load()} />}
      {state.loading && !rows.length && <Skeleton shape="stack" />}
      {!state.loading && !rows.length && !state.error && (
        <div class="state frame">
          <span>No prompts{device ? ' on this device' : ''}{project ? ` in ${projectName(project)}` : ''}{q2 ? ` for “${q2}”` : ''} in this time range.</span>
          {filtered && <button class="btn" onClick={clear}>Clear filters</button>}
        </div>
      )}
      {groups.map(([label, list], gi) => (
        <Card key={label} label={label} take={`${count(list.length)}${state.more && gi === groups.length - 1 ? ' so far' : ''}`}>
          <div class="rows">
            {list.map((p) => {
              const d = dev(p.device_id)
              const allowed = allowedOn(p.device_id)
              const outside = allowed.length > 0 && !allowed.includes(p.project_key)
              // Notes the editor adds by itself (e.g. which file is open), not typed by anyone.
              const notice = /^\s*<ide_/.test(p.text ?? '')
              return (
                <div key={p.id} class={`pr-row${notice ? ' auto' : ''}`}>
                  <span class="pr-time num" title={promptWhen(p.ts)}>{time(p.ts)}</span>
                  <div class="pr-body">
                    <div class="pr-meta">
                      {d && <button class="chip" title="Show only this device" onClick={() => setDevice(d.id)}><Chip i={d.chip} />{d.name}</button>}
                      <button class="chip" title={`Project: ${p.project_key} (show only this project)`} onClick={() => setProject(p.project_key)}>{projectName(p.project_key)}</button>
                      {outside && <StatusChip color="var(--c-bad)" title="Not in this computer's allowed projects (Devices)"><i class="dot" style={{ background: 'var(--c-bad)' }} />Outside its projects</StatusChip>}
                      {notice && <StatusChip title="Added automatically by the editor, not typed">Editor notice</StatusChip>}
                      {p.title && <span class="quiet clip" title="Session">{p.title}</span>}
                    </div>
                    {/* Without a search the list shows the first 400 characters of each prompt. */}
                    {full[p.id] != null ? <div class="pr-text">{full[p.id]} <button class="link-btn" onClick={() => setFull(({ [p.id]: _, ...rest }) => rest)}>Show less</button></div>
                      : <div class="pr-text"><Highlight text={p.text ?? ''} />{!q2 && (p.text?.length ?? 0) >= 400 && <>… <button class="link-btn" onClick={() => api<{ text: string }>(`/prompts/${encodeURIComponent(p.id)}`).then((r) => setFull((f) => ({ ...f, [p.id]: r.text })), () => {})}>Show full prompt</button></>}</div>}
                  </div>
                </div>
              )
            })}
          </div>
        </Card>
      ))}
      <div class="actions" style={{ justifyContent: 'center' }}>
        {state.loading ? (rows.length ? <span class="stat-label">Loading…</span> : null)
          : state.more ? <button class="btn" onClick={() => load(rows.at(-1)!.ts)}>Load more</button>
          : rows.length ? <span class="stat-label">{count(rows.length)} · that's all in this range</span> : null}
      </div>
    </div>
  )
}

// ---------- Settings ----------
// One form look (screens.css): a card per subject, rows with a short label and one quiet line, the
// control on the right. Longer explanations are tooltips.
const TOGGLES = [
  ['tracking', 'Tracking', 'Off pauses everything'],
  ['prompt_text', 'Collect prompt text', 'Off: only that a prompt happened, not its words'],
  ['redact_secrets', 'Redact secrets', 'Keys, tokens and passwords are removed before upload'],
  ['subagents', 'Subagent usage', ''],
  ['auto_update', 'Automatic tracker updates', ''],
] as const
const host = (url: string) => url.replace(/^https?:\/\//, '')

function ConnectionGroup({ st, refresh }: { st: Status; refresh: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [conn, setConn] = useState({ server: '', code: '' })
  const [mode, setMode] = useState<'none' | 'signin' | 'create'>('none')
  const [f, setF] = useState({ server: '', email: '', password: '', token: '' })
  const [autostart, setAutostart] = useState(false)
  const [name, setName] = useState(navigator.userAgent.includes('Mac') ? 'My Mac' : navigator.userAgent.includes('Windows') ? 'My PC' : 'My computer')
  const [saved, setSaved] = useState<string[]>([])
  useEffect(() => {
    isEnabled().then(setAutostart, () => {})
    invoke<{ saved: string[] } | null>('servers').then((r) => setSaved(r?.saved ?? []))
  }, [st.server])
  const run = (fn: () => Promise<unknown>) => async (e?: Event) => {
    e?.preventDefault(); setBusy(true); setErr('')
    try { await fn(); setMode('none'); refresh() } catch (x) { setErr(String(x)) } finally { setBusy(false) }
  }
  const server = f.server || st.agent_server
  return (
    <Card span={6} label="Connection" take={st.this_device_connected ? `This computer reports to ${host(st.agent_server)}` : 'This computer is not connected'}
      right={<Flag kind={st.this_device_connected ? 'ok' : ''}>{st.this_device_connected ? 'Connected' : 'Not connected'}</Flag>}>
      <div class="rows">
        {!st.this_device_connected && !st.signed_in && (
          <form class="rows" onSubmit={run(() => invoke('connect_with_code', conn))}>
            <div class="field"><label for="cs">Server</label><input id="cs" type="url" placeholder="Paste the server address" required value={conn.server} onInput={(e) => setConn({ ...conn, server: e.currentTarget.value })} /></div>
            <div class="field"><label for="cc">Code</label><input id="cc" type="text" placeholder="6 letters" required maxLength={6} value={conn.code} onInput={(e) => setConn({ ...conn, code: e.currentTarget.value })} /></div>
            {/* Disclosure, shown once when connecting (owner's prompt collection is their choice; people are told). */}
            <div class="field"><span class="quiet">Usage from this computer, including prompt text if the admin collects it, is sent to this server's admin.</span>
              <button class="btn primary" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button></div>
          </form>
        )}
        {!st.this_device_connected && st.signed_in && (
          <div class="field">
            <input type="text" aria-label="Name for this computer" value={name} onInput={(e) => setName(e.currentTarget.value)} />
            <button class="btn primary" disabled={busy || !name.trim()} onClick={run(() => invoke('add_this_device', { name }))}>{busy ? 'Connecting…' : 'Add this computer'}</button>
          </div>
        )}
        <div class="field"><label for="a">Open at login</label>
          <input id="a" type="checkbox" checked={autostart} onChange={async (e) => { const on = e.currentTarget.checked; await (on ? enable() : disable()); setAutostart(on) }} /></div>
        {st.signed_in && mode === 'none' ? (
          <div class="field">
            {saved.length > 1 ? (
              <label class="inline">Admin of <select aria-label="Server" value={st.server} onChange={(e) => run(() => invoke('switch_server', { server: e.currentTarget.value }))()}>
                {saved.map((x) => <option key={x} value={x}>{host(x)}</option>)}
              </select></label>
            ) : <span>Admin of {host(st.server)}</span>}
            <span class="btn-row"><button class="btn" onClick={() => setMode('signin')}>Add server</button><button class="btn" disabled={busy} onClick={run(() => invoke('sign_out'))}>Sign out</button></span>
          </div>
        ) : mode === 'none' ? (
          <div class="field"><span>Admin</span><span class="btn-row"><button class="btn" onClick={() => setMode('signin')}>Sign in</button><button class="btn" onClick={() => setMode('create')}>New server</button></span></div>
        ) : (
          <form class="rows" onSubmit={run(() => mode === 'signin' ? invoke('sign_in', { server, email: f.email, password: f.password })
            : invoke('create_admin', { server, token: f.token, email: f.email, password: f.password, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }))}>
            <div class="field"><label for="s">Server</label><input id="s" type="url" required placeholder="Paste the server address" value={server} onInput={(e) => setF({ ...f, server: e.currentTarget.value })} /></div>
            {mode === 'create' && <div class="field"><label for="t">Setup token</label><input id="t" type="password" required value={f.token} onInput={(e) => setF({ ...f, token: e.currentTarget.value })} /></div>}
            <div class="field"><label for="e">Email</label><input id="e" type="email" required value={f.email} onInput={(e) => setF({ ...f, email: e.currentTarget.value })} /></div>
            <div class="field"><label for="p">Password</label><input id="p" type="password" required minLength={mode === 'create' ? 10 : 1} value={f.password} onInput={(e) => setF({ ...f, password: e.currentTarget.value })} /></div>
            <div class="field end">
              <button type="button" class="btn" onClick={() => setMode('none')}>Cancel</button>
              <button class="btn primary" disabled={busy}>{busy ? 'Working…' : mode === 'signin' ? 'Sign in' : 'Create admin login'}</button>
            </div>
          </form>
        )}
      </div>
      {err && <div class="notice bad" role="alert"><span>{err}</span></div>}
    </Card>
  )
}

type SettingRow = { scope: string; scope_id: string; json: string }
type ToolInfo = { tool: string; label: string; enabled: boolean; devices: unknown[] }

/** A padlock, closed on a green tile when locked, open on a plain one when not (amber: needs a look). */
function LockMark({ locked, warn }: { locked: boolean; warn?: boolean }) {
  return (
    <span class="lockmark" style={{ '--c': warn ? 'var(--c-wait)' : locked ? 'var(--c-done)' : 'var(--c-other)' } as never} role="img" aria-label={locked ? 'Locked' : 'Not locked'}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="5" y="10.5" width="14" height="10" rx="2.6" />
        {locked ? <path d="M8.3 10.5V7.7a3.7 3.7 0 0 1 7.4 0v2.8" /> : <path d="M8.3 10.5V7.2a3.7 3.7 0 0 1 7.2-1.2" />}
        <path d="M12 14.6v2" />
      </svg>
    </span>
  )
}

// Admin, on a connected computer: put tracking where only an administrator can change it.
function LockGroup() {
  const [st, setSt] = useState<{ locked: boolean; outdated: boolean; supported: boolean } | null>(null)
  const [opts, setOpts] = useState({ only_ours: false, block_skip: true })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const load = () => invoke<typeof st>('lock_status').then(setSt, () => {})
  useEffect(() => { load() }, [])
  if (!st) return null
  const run = (cmd: string, args: Record<string, unknown> = {}) => async () => {
    setBusy(true); setMsg('')
    try { await invoke(cmd, args); setMsg(cmd === 'lock_computer' ? 'Locked.' : 'Unlocked.') } catch (x) { setMsg(String(x)) } finally { setBusy(false); load() }
  }
  const ask = 'Best on a standard (not administrator) account. The system asks for an administrator.'
  return (
    <section class="card s6">
      <div class="card-head">
        <LockMark locked={st.locked} warn={st.outdated} />
        <div class="lead"><span class="card-label">Lock this computer</span>
          <span class="card-take">{st.locked ? (st.outdated ? 'Locked, with an older tracker' : 'Locked') : 'Not locked'}</span>
          <span class="quiet">{st.locked ? 'Only an administrator of this computer can turn tracking off.' : 'Lock it and only an administrator of this computer can turn tracking off.'}</span></div>
        {st.supported && (st.locked
          ? <span class="btn-row">{st.outdated && <button class="btn primary" disabled={busy} title={ask} onClick={run('lock_computer', opts)}>Update lock</button>}<button class="btn" disabled={busy} title={ask} onClick={run('unlock_computer')}>Unlock</button></span>
          : <button class="btn primary" disabled={busy} title={ask} onClick={run('lock_computer', opts)}>{busy ? 'Waiting for the administrator…' : 'Lock'}</button>)}
      </div>
      {!st.locked && st.supported && <div class="rows">
        <div class="field"><label for="lk1">Block "skip permissions" mode<span class="quiet">Claude Code won't start with --dangerously-skip-permissions</span></label>
          <input id="lk1" type="checkbox" checked={opts.block_skip} onChange={(e) => setOpts({ ...opts, block_skip: e.currentTarget.checked })} /></div>
        <div class="field"><label for="lk2">Only DeviceTally's hooks<span class="quiet">Hooks the person adds themselves won't run</span></label>
          <input id="lk2" type="checkbox" checked={opts.only_ours} onChange={(e) => setOpts({ ...opts, only_ours: e.currentTarget.checked })} /></div>
      </div>}
      <span class="quiet" role="status">{msg || ask}</span>
    </section>
  )
}

function AdminSettings({ openPrompts }: { openPrompts: () => void }) {
  const rows = useLoad<SettingRow[]>('/settings')
  const tools = useLoad<ToolInfo[]>('/tools')
  const me = useLoad<{ timezone: string }>('/auth/me')
  const devices = useLoad<Device[]>('/devices')
  const [msg, setMsg] = useState('')
  const global = JSON.parse(rows.data?.find((r) => r.scope === 'global')?.json ?? '{}')
  const save = async (patch: object) => {
    try { await api('/settings/global', 'PUT', { ...global, ...patch }); rows.reload(); tools.reload(); setMsg('Saved') } catch (x) { setMsg(String(x)) }
  }
  const [del, setDel] = useState({ scope: 'device', id: '', from: '', to: '' })
  const [delConfirm, setDelConfirm] = useState<string | null>(null)
  const doDelete = async () => {
    try { const r = await api<{ deleted: boolean }>('/data/delete', 'POST', del); setMsg(r.deleted ? 'Deleted.' : 'Nothing matched.'); setDelConfirm(null) } catch (x) { setMsg(String(x)) }
  }
  // "Saved" goes away by itself; a file path or an error stays until dismissed.
  useEffect(() => { if (msg !== 'Saved') return; const t = setTimeout(() => setMsg(''), 2500); return () => clearTimeout(t) }, [msg])
  const zones = (Intl as any).supportedValuesOf?.('timeZone') as string[] | undefined
  const on = (k: string) => global[k] ?? true
  const tracked = (tools.data ?? []).filter((t) => t.enabled).length
  return (
    <>
      <Card span={6} label="Tracking, on every computer" take={!on('tracking') ? 'Tracking is paused everywhere' : `Tracking is on, ${on('prompt_text') ? 'with' : 'without'} prompt text`}>
        <div class="rows">
          {TOGGLES.map(([k, l, h]) => (
            <div class="field" key={k}><label for={`g-${k}`}>{l}{h && <span class="quiet">{h}</span>}</label>
              <input id={`g-${k}`} type="checkbox" checked={on(k)} onChange={(e) => save({ [k]: e.currentTarget.checked })} /></div>
          ))}
          <div class="field"><label for="g-upd" title={'Ask: a "new version" card with Update now and Later. Automatic: installs when DeviceTally isn\'t in use, then says so.'}>App updates on joined computers<span class="quiet">Each computer can have its own, in Devices</span></label>
            <select id="g-upd" value={global.app_updates === 'ask' ? 'ask' : 'auto'} onChange={(e) => save({ app_updates: e.currentTarget.value })}><option value="auto">Automatic</option><option value="ask">Ask the user</option></select></div>
          <div class="field"><label for="keep">Keep prompt text for</label>
            <select id="keep" value={String(global.keep_prompts_days === null ? 'forever' : global.keep_prompts_days ?? 90)} onChange={(e) => save({ keep_prompts_days: e.currentTarget.value === 'forever' ? null : Number(e.currentTarget.value) })}>
              {[30, 90, 180, 365].map((d) => <option key={d} value={d}>{d} days</option>)}<option value="forever">Forever</option>
            </select></div>
        </div>
      </Card>
      {!!tools.data?.length && <Card span={6} label="Other AI tools" take={`${tracked} of ${tools.data.length} tracked`}>
        <div class="rows">
          {tools.data.map((t) => (
            <div class="field" key={t.tool}><label for={`t-${t.tool}`}><span class="with-mark"><Mark of={t.tool} />{t.label}</span><span class="quiet">{t.devices.length ? `Found on ${t.devices.length} ${t.devices.length > 1 ? 'computers' : 'computer'}` : 'Not found yet'}</span></label>
              <input id={`t-${t.tool}`} type="checkbox" checked={t.enabled} onChange={(e) => save({ tools: { ...(global.tools ?? {}), [t.tool]: e.currentTarget.checked } })} /></div>
          ))}
        </div>
      </Card>}
      <Card span={6} label="Data">
        <div class="rows">
          <div class="field"><label for="tz">Time zone<span class="quiet">Where a day starts and ends</span></label>
            <select id="tz" value={me.data?.timezone} onChange={async (e) => { await api('/owner/timezone', 'PUT', { timezone: e.currentTarget.value }); me.reload(); setMsg('Saved') }}>
              {[...new Set([me.data?.timezone ?? 'UTC', ...(zones ?? [])])].map((z) => <option key={z} value={z}>{z}</option>)}
            </select></div>
          <div class="field"><span>Export<span class="quiet">Everything, or a row per day</span></span><span class="btn-row">
            <button class="btn" onClick={async () => setMsg(`Saved to ${await invoke<string>('save_export', { format: 'json' })}`)}>JSON</button>
            <button class="btn" onClick={async () => setMsg(`Saved to ${await invoke<string>('save_export', { format: 'csv' })}`)}>Daily CSV</button></span></div>
          <div class="field"><span>Prompts<span class="quiet">By day and computer, with search</span></span><button class="btn" onClick={openPrompts}>View prompts</button></div>
          <div class="field"><span>Sign out on every computer</span><button class="btn" onClick={async () => { await api('/auth/logout-everywhere', 'POST', {}); location.reload() }}>Sign out everywhere</button></div>
        </div>
      </Card>
      <DeleteEverything>
        <div class="field"><span>Delete usage data<span class="quiet">Of one computer, or between two dates</span></span><span class="btn-row">
          <select aria-label="Delete what" value={del.scope} onChange={(e) => setDel({ ...del, scope: e.currentTarget.value })}><option value="device">Device</option><option value="range">Dates</option></select>
          {del.scope === 'device' ? (
            <select aria-label="Device" value={del.id} onChange={(e) => setDel({ ...del, id: e.currentTarget.value })}>
              <option value="">Choose…</option>{(devices.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          ) : (
            <><input type="date" aria-label="From" value={del.from} onInput={(e) => setDel({ ...del, from: e.currentTarget.value })} /><input type="date" aria-label="To" value={del.to} onInput={(e) => setDel({ ...del, to: e.currentTarget.value })} /></>
          )}
          <button class="btn" disabled={del.scope === 'device' ? !del.id : !(del.from && del.to)} onClick={() => setDelConfirm('')}>Delete…</button></span></div>
        {delConfirm !== null && <div class="field"><span>This permanently deletes the selected data.<span class="quiet">Type DELETE to confirm</span></span><span class="btn-row">
          <input class="in confirm" aria-label="Type DELETE" placeholder="DELETE" value={delConfirm} onInput={(e) => setDelConfirm(e.currentTarget.value)} />
          <button class="btn danger" disabled={delConfirm !== 'DELETE'} onClick={doDelete}>Delete</button><button class="btn" onClick={() => setDelConfirm(null)}>Cancel</button></span></div>}
      </DeleteEverything>
      {msg && <div class="toast" role="status"><span>{msg}</span>{msg !== 'Saved' && <button class="link-btn" aria-label="Dismiss" onClick={() => setMsg('')}>OK</button>}</div>}
    </>
  )
}

/** Admin, stopping DeviceTally: delete the server and database in Cloudflare and the tracking here.
 *  The card is the danger zone: deleting usage data (its rows come from AdminSettings) sits in it too. */
function DeleteEverything({ children }: { children?: ComponentChildren }) {
  const meta = useLoad<{ host?: string }>('/meta')
  const [open, setOpen] = useState(false)
  const [token, setToken] = useState('')
  const [confirmText, setConfirm] = useState('')
  const [log, setLog] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    const un = listen<string>('setup-progress', (e) => setLog((l) => [...l, e.payload]))
    return () => { un.then((f) => f()) }
  }, [])
  const go = async (e: Event) => {
    e.preventDefault(); setBusy(true); setErr(''); setLog([])
    try { await invoke('delete_server', { cfToken: token }); location.reload() } catch (x) { setErr(String(x)) } finally { setBusy(false) }
  }
  return (
    <Card span={12} class="danger" label="Danger zone" take="Deleting can't be undone">
      <div class="rows">
        {children}
        {meta.data?.host === 'node' ? (
          <div class="field"><span>Stop using DeviceTally<span class="quiet">Your server runs on your own machine. Export first if you want a copy, then stop it and delete its data there.</span></span><code class="mono">docker compose down -v</code></div>
        ) : !open ? (
          <div class="field"><span>Stop using DeviceTally<span class="quiet">Deletes your server, its database and all usage in Cloudflare, and removes tracking from this computer</span></span><button class="btn danger" onClick={() => setOpen(true)}>Delete DeviceTally…</button></div>
        ) : (
          <form class="guide" onSubmit={go}>
            <span><b>Delete DeviceTally.</b> Export your data first if you want a copy. Other computers stop syncing; remove the app from them by dragging it to the Bin.</span>
            <ol class="guide-steps">
              <li><span>Open Cloudflare's token page, signed in to the account where DeviceTally runs.</span><OpenLink url={TOKEN_URL} label="Open Cloudflare's token page" /></li>
              <li><span>Choose <b>Continue to summary</b>, <b>Create Token</b>, then <b>Copy</b>, and paste it here. It's used once and not stored.</span>
                <input class="in" type="password" aria-label="Cloudflare token" placeholder="Paste the token" required value={token} onInput={(e) => setToken(e.currentTarget.value)} disabled={busy} /></li>
              <li><span>Type DELETE to confirm.</span>
                <input class="in confirm" aria-label="Type DELETE to confirm" placeholder="DELETE" value={confirmText} onInput={(e) => setConfirm(e.currentTarget.value)} disabled={busy} /></li>
            </ol>
            {busy && <Checklist log={log} />}
            {err && <div class="notice bad" role="alert"><span>{err}</span></div>}
            <div class="field end"><span class="quiet">Afterwards, drag DeviceTally from Applications to the Bin to remove the app itself.</span>
              <button type="button" class="btn" onClick={() => setOpen(false)} disabled={busy}>Cancel</button><button class="btn danger" disabled={busy || !token.trim() || confirmText !== 'DELETE'}>{busy ? 'Deleting…' : 'Delete everything'}</button></div>
          </form>
        )}
      </div>
    </Card>
  )
}

function DeviceSettings({ st, refresh }: { st: Status; refresh: () => void }) {
  const [autostart, setAutostart] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { isEnabled().then(setAutostart, () => {}) }, [])
  // The admin decides: this computer can only ask. Once approved, it can remove DeviceTally here.
  const [req, setReq] = useState<{ requested_at: number | null } | 'approved'>({ requested_at: null })
  const [confirmRemove, setConfirmRemove] = useState(false)
  const loadReq = () => api<{ requested_at: number | null }>('/disconnect-request').then(setReq, (e) => { if (String(e) === 'signed_out') setReq('approved'); else setErr(`Couldn't check the request: ${e}`) })
  useEffect(() => { loadReq() }, [])
  const run = (fn: () => Promise<unknown>) => async () => {
    setBusy(true); setErr('')
    try { await fn(); await loadReq() } catch (x) { setErr(String(x)) } finally { setBusy(false) }
  }
  const remove = run(async () => { await invoke('disconnect_this_computer'); refresh() })
  return (
    <Card span={6} label="This computer" take={req === 'approved' ? 'Disconnected by the admin' : `Reports to ${host(st.agent_server)}`}
      right={req === 'approved' ? <Flag>Disconnected</Flag> : req.requested_at ? <Flag kind="warn">Asked to disconnect</Flag> : <Flag kind="ok">Connected</Flag>}>
      <div class="rows">
        <div class="field"><label for="a">Open at login<span class="quiet">Required while this computer is connected</span></label>
          <input id="a" type="checkbox" checked={autostart} disabled title="Required while this computer is connected. Ask your DeviceTally admin." /></div>
        {req === 'approved' ? (
          <div class="field"><span>Remove tracking<span class="quiet">Deletes DeviceTally's hooks here. Usage already sent stays on the server.</span></span>
            {confirmRemove ? <span class="btn-row"><button class="btn danger" disabled={busy} onClick={remove}>Remove</button><button class="btn" onClick={() => setConfirmRemove(false)}>Cancel</button></span>
              : <button class="btn" onClick={() => setConfirmRemove(true)}>Remove tracking…</button>}</div>
        ) : req.requested_at ? (
          <div class="field"><span>Request sent {ago(req.requested_at)}<span class="quiet">The admin sees it under Devices. This computer keeps tracking until they approve.</span></span><button class="btn" disabled={busy} onClick={run(() => api('/disconnect-request', 'DELETE'))}>Cancel request</button></div>
        ) : (
          <div class="field"><span>Stop tracking<span class="quiet">The admin approves this from their Devices list</span></span><button class="btn" disabled={busy} onClick={run(() => api('/disconnect-request', 'POST', {}))}>Ask the admin to disconnect</button></div>
        )}
      </div>
      {err && <div class="notice bad" role="alert"><span>{err}</span></div>}
    </Card>
  )
}

// Admin: keep the server on the same version as this app (servers created by the app have no
// checked-out code for `npm run update`). Needs a Cloudflare token again; it isn't stored.
const newer = (a: string, b: string) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false }

/** Paste a Cloudflare token, update the server, show progress. Used in Settings and in the banner. */
function UpdateServerForm({ close, done }: { close: () => void; done: () => void }) {
  const [token, setToken] = useState('')
  const [log, setLog] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    const un = listen<string>('setup-progress', (e) => setLog((l) => [...l, e.payload]))
    return () => { un.then((f) => f()) }
  }, [])
  const update = async (e: Event) => {
    e.preventDefault(); setBusy(true); setLog([]); setErr('')
    try { await invoke('update_server', { cfToken: token }); setToken(''); done() } catch (x) { setErr(String(x)) } finally { setBusy(false) }
  }
  return (
    <form class="guide" onSubmit={update}>
      <ol class="guide-steps">
        <li><span>Open Cloudflare's token page, signed in to the account where DeviceTally runs.</span><OpenLink url={TOKEN_URL} label="Open Cloudflare's token page" /></li>
        <li><span>Choose <b>Continue to summary</b>, <b>Create Token</b>, then <b>Copy</b>, and paste it here. It's used once and not stored.</span>
          <input class="in" type="password" aria-label="Cloudflare token" placeholder="Paste the token" required value={token} onInput={(e) => setToken(e.currentTarget.value)} disabled={busy} /></li>
      </ol>
      {busy && <Checklist log={log} />}
      {err && <div class="notice bad" role="alert"><span>{err}</span></div>}
      <div class="field end"><button type="button" class="btn" onClick={close} disabled={busy}>Cancel</button><button class="btn primary" disabled={busy || !token.trim()}>{busy ? 'Updating…' : 'Update server'}</button></div>
    </form>
  )
}

/** How to update a server that runs outside Cloudflare (Docker / Node): the app can't do it from here. */
const SELF_HOSTED_UPDATE = 'In the folder you run it from: git pull && docker compose up -d --build'

function ServerGroup() {
  const meta = useLoad<{ version: string; host?: string }>('/meta')
  const [bundled, setBundled] = useState('')
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => { invoke<string>('bundled_server_version').then(setBundled) }, [])
  // A server too old to answer /meta is outdated too.
  const outdated = !!bundled && (meta.error ? true : !!meta.data && newer(bundled, meta.data.version))
  return (
    <Card span={6} label="Server" take={meta.data ? `Version ${meta.data.version}${outdated ? `, ${bundled} is ready` : ', up to date'}` : meta.error ? `An older version${bundled ? `, ${bundled} is ready` : ''}` : 'Checking the version…'}
      right={(meta.data || meta.error) ? <Flag kind={outdated ? 'warn' : 'ok'}>{outdated ? 'Update ready' : 'Up to date'}</Flag> : undefined}>
      <div class="rows">
        {meta.data?.host === 'node' ? <div class="field"><span>{outdated ? `Update to ${bundled}` : 'Update'}<span class="quiet">{SELF_HOSTED_UPDATE.split(': ')[0]}</span></span><code class="mono">{SELF_HOSTED_UPDATE.split(': ')[1]}</code></div>
        : !open && <div class="field"><span>{outdated ? `Update to ${bundled}` : 'Reinstall the server code'}<span class="quiet">Needs a Cloudflare token once; it isn't stored</span></span><button class={outdated ? 'btn primary' : 'btn'} onClick={() => { setOpen(true); setMsg('') }}>Update server</button></div>}
        {open && <UpdateServerForm close={() => setOpen(false)} done={() => { setOpen(false); setMsg('Server updated.'); meta.reload(); window.dispatchEvent(new Event('dt:server-updated')) }} />}
      </div>
      {msg && <span class="quiet" role="status">{msg}</span>}
    </Card>
  )
}

// ---------- Menu bar (every computer: it's this computer's menu bar) ----------
type ItemStyle = { label: '' | 'text' | 'icon' | 'inside' | 'none'; color: string; label_color: string; scale: number; layout: '' | 'row' | 'stacked' | 'top' }
const CLOCK_SPACING = ['tight', 'thin', '', 'wide']
type ClockCfg = { hour12: boolean; ampm: boolean; weekday: boolean; day: boolean; month: boolean; spacing: string }
type MenuBarCfg = { items: string[]; layout: 'row' | 'stacked' | 'top'; size: string; spacing: string; labels: boolean; net_stack: boolean; scale: number; gap: number
  gap_pt: number | null; weight: 'regular' | 'medium' | 'bold'; font: string; label_color: string; value_color: string
  styles: Record<string, ItemStyle>; clock: ClockCfg; max_width: number; status_dot: boolean; combined: boolean; ring_color: boolean; agent_motion: string; agent_animate: boolean; agent_done: string
  alerts: { done_banner: boolean; done_sound: string; done_sound_on: boolean; wait_banner: boolean; wait_sound: string; wait_sound_on: boolean; min_seconds: number; disk_alert: boolean } }
// The menu bar's own colour, then the app's muted role colours (the dark-mode steps, which read on both bars) and white.
const COLORS: [string, string][] = [['', 'Menu bar colour'], ['#4f8bd6', 'Blue'], ['#d99a1e', 'Amber'], ['#3aac83', 'Green'], ['#9a7fd1', 'Violet'], ['#c34f51', 'Red'], ['#ffffff', 'White']]
const presetScale = (c: MenuBarCfg) => c.scale > 0 ? c.scale : c.size === 'tiny' ? 0.85 : c.size === 'normal' ? 1.2 : 1
const presetGap = (c: MenuBarCfg) => c.gap_pt != null ? c.gap_pt : c.gap > 0 ? c.gap : c.spacing === 'tight' ? 3 : c.spacing === 'loose' ? 9 : 5.5
const MB_ITEMS: [string, string][] = [['agent', 'Agent status'], ['limit', 'Plan limit (5 h)'], ['tokens', 'Tokens today'], ['net', 'Network ↑ ↓'], ['cpu', 'CPU'], ['temp', 'CPU temperature'], ['mem', 'Memory'], ['disk', 'Disk free'], ['battery', 'Battery'], ['clock', 'Clock']]
// Same keys as FONTS in menubar.rs (fonts every Mac has).
const FONTS: [string, string, string][] = [
  ['system', 'System (SF Pro)', 'system-ui'], ['rounded', 'SF Pro Rounded', 'ui-rounded'], ['mono', 'SF Mono', 'ui-monospace'],
  ['newyork', 'New York', 'ui-serif'],
  ['helvetica', 'Helvetica Neue', 'Helvetica Neue'], ['menlo', 'Menlo', 'Menlo'], ['monaco', 'Monaco', 'Monaco'],
  ['din', 'DIN Alternate', 'DIN Alternate'], ['futura', 'Futura', 'Futura'], ['avenir', 'Avenir', 'Avenir'],
  ['georgia', 'Georgia', 'Georgia'], ['verdana', 'Verdana', 'Verdana'],
]
const NO_STYLE: ItemStyle = { label: '', color: '', label_color: '', scale: 0, layout: '' }

function ColorPick({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const cur = value.toLowerCase()
  const custom = !COLORS.some(([c]) => c === cur)
  return (
    <span class="swatches2" role="radiogroup" aria-label={label}>
      {COLORS.map(([c, n]) => (
        <button key={n} type="button" role="radio" aria-checked={cur === c} aria-label={n} class={`swc${c ? '' : ' auto'}`}
          title={c ? n : 'Menu bar colour: black in light mode, white in dark mode'} style={c ? { background: c } : undefined} onClick={() => onChange(c)}>
          {!c && <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 0a9 9 0 0 0 0 18z" fill="#1d1d1f" /><path d="M9 0a9 9 0 0 1 0 18z" fill="#fff" /><circle cx="9" cy="9" r="8.5" fill="none" stroke="rgb(128 128 128 / 0.55)" /></svg>}
        </button>
      ))}
      {/* Any other colour: a plus (filled with the colour once one is picked) over the system picker. */}
      <label class="swc any" data-on={String(custom)} title={custom ? `Another colour: ${cur}` : 'Another colour'} style={custom ? { background: value } : undefined}>
        {!custom && <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M5 1.5v7M1.5 5h7" /></svg>}
        <input type="color" aria-label={`${label}: another colour`} value={value || '#ffffff'} onChange={(e) => onChange(e.currentTarget.value)} />
      </label>
    </span>
  )
}

/** Base64 RGBA pixels (2x) → an image at real size. */
const toUrl = (b64: string, w: number, h: number) => {
  const bin = atob(b64), px = new Uint8ClampedArray(bin.length)
  for (let i = 0; i < bin.length; i++) px[i] = bin.charCodeAt(i)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  c.getContext('2d')!.putImageData(new ImageData(px, w, h), 0, 0)
  return c.toDataURL()
}

type PreviewImg = { width: number; height: number; light?: string; dark?: string; hidden?: number; text: string }

/** The menu-bar item as drawn, on a light and a dark bar. At most one render is in flight, so a
 *  slider being dragged never queues up stale frames; the latest value always wins. */
function Preview({ cfg }: { cfg: MenuBarCfg }) {
  const [img, setImg] = useState<{ light: string; dark: string; w: number; h: number; hidden: number } | { text: string } | null>(null)
  const want = useRef(cfg), busy = useRef(false), alive = useRef(true)
  const pump = () => {
    if (busy.current || !alive.current) return
    busy.current = true
    const asked = want.current
    invoke<PreviewImg>('menubar_preview', { cfg: asked }).then((r) => {
      if (!alive.current) return
      setImg(r.width && r.light && r.dark ? { light: toUrl(r.light, r.width, r.height), dark: toUrl(r.dark, r.width, r.height), w: r.width, h: r.height, hidden: r.hidden ?? 0 } : { text: r.text })
    }, () => {}).finally(() => { busy.current = false; if (want.current !== asked) pump() })
  }
  useEffect(() => { want.current = cfg; pump() }, [cfg])
  useEffect(() => { alive.current = true; const t = setInterval(() => document.visibilityState === 'visible' && pump(), 2000); return () => { alive.current = false; clearInterval(t) } }, [])
  if (!img) return <div class="mb-preview"><div class="mb-bar light" /><div class="mb-bar dark" /></div>
  if ('text' in img) return <p class="hint">{cfg.items.length ? img.text : 'Nothing is shown: only the DeviceTally icon appears. Turn on an item on the left.'}</p>
  const size = { width: `${img.w / 2}px`, height: `${img.h / 2}px` }
  return (
    <div class="mb-preview">
      <div class="mb-bar light"><img alt="Menu bar preview, light" src={img.light} style={size} /></div>
      <div class="mb-bar dark"><img alt="Menu bar preview, dark" src={img.dark} style={size} /></div>
      <span class="hint" style={{ margin: 0 }}>Real size · {Math.round(img.w / 2)} pt wide
        {img.hidden > 0 && <b class="warn"> · {img.hidden} item{img.hidden > 1 ? 's' : ''} at the end left out to fit the maximum width (General)</b>}</span>
    </div>
  )
}

type ItemImg = { k: string; light: string; dark: string; w: number; h: number }

/** A realistic macOS menu bar with your items as they're drawn. Separate items are separate
 *  images you can click to select; the combined item is one image. Light or dark follows the system,
 *  and can be flipped. At most one render round is in flight while a slider moves. */
function BarPreview({ cfg, sel, select }: { cfg: MenuBarCfg; sel: string; select: (k: string) => void }) {
  const [imgs, setImgs] = useState<ItemImg[] | null>(null)
  const [hidden, setHidden] = useState(0)
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  // Start from how the real menu bar looks (it follows the wallpaper too, not only dark mode).
  useEffect(() => { invoke<boolean>('menubar_dark').then(setDark, () => {}) }, [])
  const want = useRef(cfg), busy = useRef(false), alive = useRef(true)
  const pump = () => {
    if (busy.current || !alive.current) return
    busy.current = true
    const asked = want.current
    const groups = asked.combined ? [{ k: 'all', cfg: asked }] : asked.items.map((k) => ({ k, cfg: { ...asked, items: [k] } }))
    Promise.all(groups.map((g) => invoke<PreviewImg>('menubar_preview', { cfg: g.cfg }).then((r) => ({ k: g.k, r }))))
      .then((rs) => {
        if (!alive.current) return
        setHidden(rs.reduce((a, x) => a + (x.r.hidden ?? 0), 0))
        setImgs(rs.filter((x) => x.r.width && x.r.light && x.r.dark).map((x) => ({ k: x.k, light: toUrl(x.r.light!, x.r.width, x.r.height), dark: toUrl(x.r.dark!, x.r.width, x.r.height), w: x.r.width, h: x.r.height })))
      }, () => {})
      .finally(() => { busy.current = false; if (want.current !== asked) pump() })
  }
  useEffect(() => { want.current = cfg; pump() }, [cfg])
  useEffect(() => { alive.current = true; const t = setInterval(() => document.visibilityState === 'visible' && pump(), 2000); return () => { alive.current = false; clearInterval(t) } }, [])
  const total = (imgs ?? []).reduce((a, x) => a + x.w / 2, 0)
  const n = cfg.items.length
  return (
    <Card label="Your menu bar, at real size" take={n ? `${n} ${n === 1 ? 'item' : 'items'}${cfg.combined && n > 1 ? ' in one' : ''}, ${Math.round(total)} pt wide` : 'Only the DeviceTally icon'}
      right={<Seg label="Menu bar" value={dark ? 'dark' : 'light'} options={[['light', 'Light'], ['dark', 'Dark']] as const} onChange={(v) => setDark(v === 'dark')} />}>
      <div class={`fake-bar ${dark ? 'dark' : 'light'}`}>
        <span class="fake-menus"><b>Finder</b><span>File</span><span>Edit</span><span>View</span></span>
        <span class={`fake-items ${cfg.combined ? '' : 'sep'}`}>
          {(imgs ?? []).map((x) => (
            <button key={x.k} class={`fake-item ${sel === x.k || (x.k === 'all' && sel === 'general') ? 'sel' : ''}`} title={x.k === 'all' ? 'Combined item' : `${MB_ITEMS.find((m) => m[0] === x.k)?.[1]}: click to change`} onClick={() => select(x.k === 'all' ? 'general' : x.k)}>
              <img alt="" src={dark ? x.dark : x.light} style={{ width: `${x.w / 2}px`, height: `${x.h / 2}px` }} />
            </button>
          ))}
          <svg class="fake-sys" width="17" height="13" viewBox="0 0 17 13" aria-hidden="true"><path d="M8.5 11.5l2-2.3a3 3 0 0 0-4 0zM4.3 7.2a6 6 0 0 1 8.4 0l1.3-1.5a8 8 0 0 0-11 0zM1.7 4.3a9.6 9.6 0 0 1 13.6 0l1.2-1.4a11.5 11.5 0 0 0-16 0z" fill="currentColor" /></svg>
          <span class="fake-clock">Sat 9:41</span>
        </span>
      </div>
      <span class="legend">
        <span>{!n ? 'Turn on an item in the list.' : cfg.combined ? 'One item that opens everything.' : 'Click an item to change it.'}</span>
        {hidden > 0 && <Flag kind="warn" title="General, Maximum width">{hidden} left out to fit the maximum width</Flag>}
      </span>
    </Card>
  )
}

/** Visual choices: each option shows a small example instead of a plain word. A name written
 *  "Title · detail" gets a wider tile with the detail as a quiet second line. */
function Tiles<T extends string>({ value, options, onChange, label }: { value: T; options: [T, ComponentChildren, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div class={`opts${options.some(([, , name]) => name.includes(' · ')) ? ' wide' : ''}`} role="radiogroup" aria-label={label}>
      {options.map(([v, sample, name]) => {
        const [title, detail] = name.split(' · ')
        return (
          <button key={v} type="button" role="radio" aria-checked={value === v} class="opt" onClick={() => onChange(v)}>
            <span class="opt-sample">{sample}</span><span class="opt-name">{title}{detail && <span class="quiet">{detail}</span>}</span>
          </button>
        )
      })}
    </div>
  )
}

// Example values for the tiles (what each item looks like with a label, an icon, or neither).
const SAMPLE: Record<string, [string, string]> = { limit: ['5H', '62%'], tokens: ['T', '48M'], net: ['↑', '2.4M'], cpu: ['CPU', '23%'], temp: ['TEMP', '47°'], mem: ['MEM', '61%'], disk: ['SSD', '212G'], battery: ['BAT', '82%'], clock: ['', '9:41'] }
const SampleIcon = ({ k }: { k: string }) => <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{NAV_ICON[k]}</svg>
// The agent mark as still samples, in ink: done (a check, a badge, a check in a ring) and the three ways of working.
const MARK = { width: 16, height: 16, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true } as const
const DONE_MARK: Record<string, ComponentChildren> = {
  check: <svg {...MARK} stroke-width="2"><path d="M1.6 6.6l3 3L10.6 3" /></svg>,
  badge: <svg {...MARK} stroke="none"><circle cx="6" cy="6" r="6" fill="currentColor" /><path d="M3.2 6.2l1.9 1.9 3.6-4" stroke="var(--card)" stroke-width="1.6" /></svg>,
  ring: <svg {...MARK}><circle cx="6" cy="6" r="5.3" stroke-width="1.1" /><path d="M3.6 6.2l1.6 1.6 3.2-3.5" stroke-width="1.4" /></svg>,
}
const WORK_MARK: Record<string, ComponentChildren> = {
  ring: <svg {...MARK} stroke-width="2"><circle cx="6" cy="6" r="4.6" stroke-opacity=".28" /><path d="M6 1.4a4.6 4.6 0 0 1 4.6 4.6" /></svg>,
  pulse: <svg {...MARK} stroke-width="1.4"><circle cx="6" cy="6" r="5" stroke-opacity=".3" /><circle cx="6" cy="6" r="2.4" fill="currentColor" stroke="none" /></svg>,
  dots: <svg {...MARK} stroke="none" fill="currentColor"><circle cx="2" cy="6.6" r="1.4" opacity=".4" /><circle cx="6" cy="5" r="1.4" /><circle cx="10" cy="6.6" r="1.4" opacity=".4" /></svg>,
}

const SIZE_PRESETS: [number, string][] = [[70, 'Small'], [100, 'Normal'], [140, 'Large'], [200, 'Max']]
function SizeControl({ id, value, live, save }: { id: string; value: number; live: (v: number) => void; save: (v: number) => void }) {
  return (
    <div class="size-ctl">
      <div class="seg presets" role="group" aria-label="Size presets">
        {SIZE_PRESETS.map(([v, l]) => <button key={v} aria-pressed={value === v} onClick={() => save(v)}>{l}</button>)}
      </div>
      <span class="slider"><input id={id} type="range" min={50} max={200} step={5} value={value} aria-label="Size"
        onInput={(e) => live(Number(e.currentTarget.value))} onChange={(e) => save(Number(e.currentTarget.value))} /><b class="num">{value}%</b></span>
    </div>
  )
}

/** A card of setting rows in the Menu bar tab. */
const MbCard = ({ title, children, span = 12 }: { title: string; children: ComponentChildren; span?: number }) => <Card label={title} span={span}><div class="rows">{children}</div></Card>

/** A slider row: shows the value while dragging, calls `live` on every move and `save` on release. */
function Slider({ id, label, hint, min, max, step, value, fmt, live, save, reset }: {
  id: string; label: string; hint?: string; min: number; max: number; step: number; value: number; fmt: (v: number) => string
  live: (v: number) => void; save: (v: number) => void; reset?: () => void
}) {
  return (
    <div class="field"><label for={id}>{label}{hint && <span class="quiet">{hint}</span>}</label>
      <span class="slider"><input id={id} type="range" min={min} max={max} step={step} value={value}
        onInput={(e) => live(Number(e.currentTarget.value))} onChange={(e) => save(Number(e.currentTarget.value))} />
        <b class="num">{fmt(value)}</b>{reset && <button class="link-btn" onClick={reset}>Reset</button>}</span></div>
  )
}

const LABEL_OPTS: Record<string, [ItemStyle['label'], string][]> = {
  clock: [['', 'None'], ['icon', 'Icon']],
  agent: [['', 'Ring'], ['text', 'Ring + word']],
  net: [['', 'Default'], ['text', 'Arrows'], ['none', 'None']],
  battery: [['', 'Default'], ['text', 'Text'], ['icon', 'Icon'], ['inside', 'In icon'], ['none', 'None']],
}
const ITEM_HINT: Record<string, string> = {
  agent: 'What your coding agents are doing, with notifications and sounds when a task finishes or needs you. Claude Code and Codex.',
  tokens: "Today's tokens across your tracked accounts.",
  net: 'Upload and download speed of this computer.',
  cpu: 'How busy the processor is.',
  temp: 'The hottest CPU sensor. Not every computer reports one; then nothing shows.',
  mem: 'Memory in use.',
  disk: 'Free space on the system disk. Turns orange at 80% full and red at 90%.',
  battery: '"In icon" shows the percentage inside the battery, like the iPhone.',
  clock: 'Time, and optionally the day and date.',
}

/** The head of a pane: what it is in one line, and its one control. */
const PaneHead = ({ k, name, hint, children }: { k: string; name: string; hint: string; children?: ComponentChildren }) => (
  <section class="card s12">
    <div class="card-head">
      <span class="mb-title-icon"><NavIcon k={k} /></span>
      <div class="lead"><span class="card-take">{name}</span><span class="quiet">{hint}</span></div>
      {children}
    </div>
  </section>
)

/** One item's settings, in cards: what it shows, its size, its colours (and the clock's format). */
function ItemPane({ k, cfg, save, live }: { k: string; cfg: MenuBarCfg; save: (c: MenuBarCfg) => void; live: (c: MenuBarCfg) => void }) {
  const name = MB_ITEMS.find((x) => x[0] === k)![1]
  const on = cfg.items.includes(k)
  const st = { ...NO_STYLE, ...cfg.styles?.[k] }
  const with_ = (patch: Partial<ItemStyle>) => ({ ...cfg, styles: { ...cfg.styles, [k]: { ...st, ...patch } } })
  const c = cfg.clock
  const clock = (patch: Partial<ClockCfg>) => save({ ...cfg, clock: { ...c, ...patch } })
  const layout = st.layout || 'row'
  const insideBattery = k === 'battery' && st.label === 'inside'
  const [lab, val] = SAMPLE[k] ?? ['', '']
  const labelTiles: [ItemStyle['label'], ComponentChildren, string][] = k === 'agent'
    ? [['', <>{DONE_MARK.check}<span>3</span></>, 'Mark, and how many'], ['none', DONE_MARK.check, 'Mark only'], ['text', <>{DONE_MARK.check}<span>Done</span></>, 'Mark and word']]
    : k === 'clock'
      ? [['', <span>{val}</span>, 'Digital'], ['icon', <SampleIcon k="clock" />, 'Analog']]
      : k === 'net'
        ? [['', <span>{cfg.labels ? '↑ ' : ''}{val}</span>, 'Default'], ['text', <span>↑ {val}</span>, 'Arrows'], ['none', <span>{val}</span>, 'None']]
        : [['', <span>{cfg.labels ? <small>{lab} </small> : null}{val}</span>, 'Default'], ['text', <span><small>{lab} </small>{val}</span>, 'Text'], ['icon', <><SampleIcon k={k} /> {val}</>, 'Icon'],
          ...(k === 'battery' ? [['inside', <span class="bat-sample">{val.replace('%', '')}</span>, 'In icon'] as [ItemStyle['label'], ComponentChildren, string]] : []),
          ['none', <span>{val}</span>, 'None']]
  const layoutTiles: ['row' | 'stacked' | 'top', ComponentChildren, string][] = [
    ['row', <span><small>{lab || 'CPU'} </small>{val}</span>, 'Side by side'],
    ['stacked', <span class="stack2"><span><small>{lab || 'CPU'}</small> {val}</span><span><small>MEM</small> 61%</span></span>, 'Stacked'],
    ['top', <span class="stack2 center"><small>{lab || 'CPU'}</small><span>{val}</span></span>, 'Label on top'],
  ]
  const hasLayout = k !== 'net' && k !== 'agent' && !insideBattery
  const colour = (
    <MbCard title="Colour" span={5}>
      {k === 'agent' && <div class="field"><label for="ringc" title="Off: the menu bar's own colour; the shapes still differ.">State colours<span class="quiet">Blue working, amber needs you, green done</span></label>
        <input id="ringc" type="checkbox" checked={cfg.ring_color} onChange={(e) => save({ ...cfg, ring_color: e.currentTarget.checked })} /></div>}
      {(k !== 'agent' || st.label === 'text' || st.label === 'icon') && <div class="field"><span>{k === 'agent' ? 'Word' : insideBattery ? 'Battery' : 'Number'}</span><ColorPick label="Number colour" value={st.color} onChange={(v) => save(with_({ color: v }))} /></div>}
      {hasLayout && <div class="field"><span>{k === 'clock' ? 'Icon' : 'Label'}</span><ColorPick label="Label colour" value={st.label_color} onChange={(v) => save(with_({ label_color: v }))} /></div>}
    </MbCard>
  )
  return (
    <div class="grid">
      <PaneHead k={k} name={name} hint={ITEM_HINT[k]}>
        <label class="switch"><span class="stat-label">{on ? 'In the menu bar' : 'Hidden'}</span><input type="checkbox" class="sw" checked={on} onChange={() => save({ ...cfg, items: on ? cfg.items.filter((x) => x !== k) : [...cfg.items, k] })} /></label>
      </PaneHead>
      {on ? <>
        <Card span={hasLayout || k === 'agent' ? 7 : 12} label={k === 'agent' ? 'Show as' : 'Label'}>
          <Tiles label="Label" value={st.label as ItemStyle['label']} options={labelTiles} onChange={(v) => save(with_({ label: v }))} />
          {k === 'net' && <div class="rows"><div class="field"><label for="mbn">Upload over download<span class="quiet">One narrow column instead of two side by side</span></label>
            <input id="mbn" type="checkbox" checked={cfg.net_stack} onChange={(e) => save({ ...cfg, net_stack: e.currentTarget.checked })} /></div></div>}
        </Card>
        {hasLayout && <Card span={5} label="Layout"><Tiles label="Layout" value={layout} options={layoutTiles} onChange={(v) => save(with_({ layout: v }))} /></Card>}
        {k === 'agent' && <>
          {colour}
          <Card span={6} label="While working"><Tiles label="While working" value={cfg.agent_motion || 'ring'} onChange={(v) => save({ ...cfg, agent_motion: v })} options={[
            ['ring', WORK_MARK.ring, 'Ring'], ['pulse', WORK_MARK.pulse, 'Pulse'], ['dots', WORK_MARK.dots, 'Dots']]} />
            {IS_MAC && <div class="rows"><div class="field"><label for="mba" title="Played by macOS itself, so it costs DeviceTally nothing. Off, or with Reduce Motion: a still mark.">Animate while working<span class="quiet">Played by macOS, at no cost to DeviceTally</span></label>
              <input id="mba" type="checkbox" checked={cfg.agent_animate} onChange={(e) => save({ ...cfg, agent_animate: e.currentTarget.checked })} /></div></div>}
          </Card>
          <Card span={6} label="When done, until you look"><Tiles label="When done" value={['check', 'badge', 'ring'].includes(cfg.agent_done) ? cfg.agent_done : 'check'} onChange={(v) => save({ ...cfg, agent_done: v })} options={[
            ['check', DONE_MARK.check, 'Check'], ['badge', DONE_MARK.badge, 'Badge'], ['ring', DONE_MARK.ring, 'Ring']]} /></Card>
        </>}
        <MbCard title="Size" span={7}>
          <div class="field"><SizeControl id={`sz-${k}`} value={Math.round((st.scale || 1) * 100)} live={(v) => live(with_({ scale: v / 100 }))} save={(v) => save(with_({ scale: v / 100 }))} /></div>
        </MbCard>
        {k !== 'agent' && colour}
        {k === 'clock' && st.label !== 'icon' && <MbCard title="Format">
          <div class="field"><span>Hours</span><Seg label="Hours" value={c.hour12 ? '12' : '24'} options={[['24', '24-hour'], ['12', '12-hour']] as const} onChange={(v) => clock({ hour12: v === '12' })} /></div>
          {c.hour12 && <div class="field"><label for="ck-ampm">Show AM/PM</label><input id="ck-ampm" type="checkbox" checked={c.ampm} onChange={(e) => clock({ ampm: e.currentTarget.checked })} /></div>}
          <div class="field"><label for="ck-wd">Day of the week<span class="quiet">Sat</span></label><input id="ck-wd" type="checkbox" checked={c.weekday} onChange={(e) => clock({ weekday: e.currentTarget.checked })} /></div>
          <div class="field"><label for="ck-d">Date<span class="quiet">4</span></label><input id="ck-d" type="checkbox" checked={c.day} onChange={(e) => clock({ day: e.currentTarget.checked })} /></div>
          <div class="field"><label for="ck-m">Month<span class="quiet">Oct</span></label><input id="ck-m" type="checkbox" checked={c.month} onChange={(e) => clock({ month: e.currentTarget.checked })} /></div>
          <Slider id="ck-sp" label="Space between parts" hint="Tightens a long date and time" min={0} max={3} step={1}
            value={CLOCK_SPACING.indexOf(c.spacing ?? '') < 0 ? 2 : CLOCK_SPACING.indexOf(c.spacing ?? '')} fmt={(v) => ['Tight', 'Thin', 'Normal', 'Wide'][v]}
            live={(v) => live({ ...cfg, clock: { ...c, spacing: CLOCK_SPACING[v] } })} save={(v) => clock({ spacing: CLOCK_SPACING[v] })} />
        </MbCard>}
      </> : (
        <div class="state frame s12"><span>{name} is not in your menu bar.</span><button class="btn primary" onClick={() => save({ ...cfg, items: [...cfg.items, k] })}>Add to menu bar</button></div>
      )}
      {k === 'agent' && <AgentAlerts span={on ? 5 : 12} />}
      {k === 'disk' && <DiskAlert cfg={cfg} save={save} />}
      {on && <span class="quiet s12">{k === 'agent' ? 'In the menu bar: a turning ring while an agent works, an exclamation mark when it needs you, a check when it is done. Click it to see each agent.'
        : <>The first colour follows the menu bar. Drag items in the list to reorder them.{(k === 'battery' || k === 'clock') && " Using DeviceTally's? Hide macOS's own in System Settings, Control Center."}</>}</span>}
    </div>
  )
}

/** Settings shared by every item: one item or several, size, spacing, typeface. */
function GeneralPane({ cfg, save, live }: { cfg: MenuBarCfg; save: (c: MenuBarCfg) => void; live: (c: MenuBarCfg) => void }) {
  return (
    <div class="grid">
      <PaneHead k="general" name="General" hint="For every item. Each item's own look is under its name.">
        <button class="btn" title="Keeps your items and their order" onClick={() => save({ ...cfg, font: 'system', weight: 'regular', label_color: '', value_color: '', ring_color: false, labels: true, layout: 'row', scale: 0, gap_pt: null, agent_motion: 'ring', agent_animate: true, agent_done: 'check', styles: {} })}>Reset to the default look</button>
      </PaneHead>
      <Card span={12} label="Items">
        <Tiles label="Items" value={cfg.combined ? 'one' : 'separate'} onChange={(v) => save({ ...cfg, combined: v === 'one' })} options={[
          ['separate', <span class="sep-sample"><i /><i /><i /></span>, 'Separate items · Each opens its own panel'],
          ['one', <span class="sep-sample one"><i /></span>, 'One combined item · Opens everything'],
        ]} />
        {cfg.combined && <div class="rows"><Slider id="mbw" label="Maximum width" hint="Items past it are left out, so the first ones stay visible next to the notch" min={80} max={1000} step={10} value={cfg.max_width > 0 ? cfg.max_width : 1000} fmt={(v) => (v >= 1000 ? 'No limit' : `${v} pt`)}
          live={(v) => live({ ...cfg, max_width: v >= 1000 ? 0 : v })} save={(v) => save({ ...cfg, max_width: v >= 1000 ? 0 : v })} /></div>}
      </Card>
      <MbCard title="Text size" span={7}>
        <div class="field"><SizeControl id="mbs" value={Math.round(presetScale(cfg) * 100)} live={(v) => live({ ...cfg, scale: v / 100 })} save={(v) => save({ ...cfg, scale: v / 100 })} /></div>
      </MbCard>
      <MbCard title="Spacing" span={5}>
        <Slider id="mbg" label="Between items" hint={cfg.combined ? undefined : '0 puts them right next to each other'} min={0} max={12} step={0.5} value={presetGap(cfg)} fmt={(v) => `${v} pt`} live={(v) => live({ ...cfg, gap_pt: v })} save={(v) => save({ ...cfg, gap_pt: v })} />
      </MbCard>
      <MbCard title="Typeface">
        <div class="field"><span>Weight</span><Seg label="Weight" value={cfg.weight} options={[['regular', 'Regular'], ['medium', 'Medium'], ['bold', 'Bold']] as const} onChange={(v) => save({ ...cfg, weight: v })} /></div>
        <div class="field"><label for="mbf">Font</label>
          <select id="mbf" value={cfg.font} onChange={(e) => save({ ...cfg, font: e.currentTarget.value })}>
            {FONTS.map(([k, l, css]) => <option key={k} value={k} style={{ fontFamily: css }}>{l}</option>)}
          </select></div>
        <div class="field"><label for="mbl">Labels when an item says "Default"<span class="quiet">T, CPU, MEM, arrows; spelled out with Label on top</span></label>
          <input id="mbl" type="checkbox" checked={cfg.labels} onChange={(e) => save({ ...cfg, labels: e.currentTarget.checked })} /></div>
      </MbCard>
    </div>
  )
}

/** Agent notifications and sounds (inside Agent status; they work whether or not the ring is shown). */
function AgentAlerts({ span }: { span: number }) {
  return (
    <MbCard title="Notifications and sounds" span={span}>
      <div class="field"><span>Alerts<span class="quiet">Per project and event, with sounds, quiet hours and your phone</span></span>
        <button class="btn" onClick={() => window.dispatchEvent(new CustomEvent('dt:tab', { detail: 'alerts' }))}>Open Alerts</button></div>
    </MbCard>
  )
}

/** Disk alert (inside Disk free). */
function DiskAlert({ cfg, save }: { cfg: MenuBarCfg; save: (c: MenuBarCfg) => void }) {
  return (
    <MbCard title="Alert">
      <div class="field"><label for="mbdk">Notify when the disk is filling up<span class="quiet">At 80% and 90% full</span></label>
        <input id="mbdk" type="checkbox" checked={cfg.alerts.disk_alert} onChange={(e) => save({ ...cfg, alerts: { ...cfg.alerts, disk_alert: e.currentTarget.checked } })} /></div>
    </MbCard>
  )
}

// Sidebar icons (simple line drawings, in the text colour).
const NAV_ICON: Record<string, ComponentChildren> = {
  general: <><path d="M3 5h10M3 11h10" /><circle cx="6" cy="5" r="1.6" fill="currentColor" /><circle cx="10" cy="11" r="1.6" fill="currentColor" /></>,
  alerts: <><path d="M4.5 11V7.5a3.5 3.5 0 0 1 7 0V11l1 1.2H3.5z" /><path d="M7 13.5a1.2 1.2 0 0 0 2 0" /></>,
  agent: <><circle cx="8" cy="8" r="5" /><path d="M5.8 8.2l1.5 1.5 3-3.2" /></>,
  tokens: <path d="M8 2.5l1.2 3.3 3.3 1.2-3.3 1.2L8 11.5 6.8 8.2 3.5 7l3.3-1.2z" />,
  limit: <><circle cx="8" cy="8" r="5.5" opacity=".35" /><path d="M8 2.5a5.5 5.5 0 0 1 4.8 8.2" /></>,
  net: <path d="M5.5 12.5v-9M3.5 5.5l2-2 2 2M10.5 3.5v9M8.5 10.5l2 2 2-2" />,
  cpu: <><rect x="4.5" y="4.5" width="7" height="7" rx="1" /><path d="M6.5 2.5v2M9.5 2.5v2M6.5 11.5v2M9.5 11.5v2M2.5 6.5h2M2.5 9.5h2M11.5 6.5h2M11.5 9.5h2" /></>,
  temp: <><path d="M7 3.5a1 1 0 0 1 2 0v5.3a2.5 2.5 0 1 1-2 0z" /></>,
  mem: <><rect x="2.5" y="5" width="11" height="5" rx="0.8" /><path d="M5 10v2M8 10v2M11 10v2M5 7v1M8 7v1M11 7v1" /></>,
  disk: <><rect x="2.5" y="5" width="11" height="6" rx="1.2" /><circle cx="11" cy="8" r="0.6" fill="currentColor" /></>,
  battery: <><rect x="2.5" y="5" width="10" height="6" rx="1.5" /><path d="M13.5 7v2" /><rect x="4" y="6.5" width="5" height="3" rx="0.6" fill="currentColor" stroke="none" /></>,
  clock: <><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3.2l2 1.3" /></>,
}
const NavIcon = ({ k }: { k: string }) => <svg class="nav-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{NAV_ICON[k]}</svg>

/** Menu bar tab, laid out like Stats: sections on the left, the selected one (with the live
 *  preview on top) on the right, at any window width. */
const IS_MAC = navigator.userAgent.includes('Mac')
const IS_LINUX = navigator.userAgent.includes('Linux')

/** Linux and Windows: trays show one icon with text (Linux) or a tooltip (Windows), not drawn
 *  items, and don't pass clicks to apps. What will show, and how to open DeviceTally. */
function OtherOsPane({ cfg }: { cfg: MenuBarCfg }) {
  const [text, setText] = useState('')
  useEffect(() => {
    const load = () => invoke<{ text: string }>('menubar_preview', { cfg: { ...cfg, combined: true } }).then((r) => setText(r.text), () => {})
    load()
    const t = setInterval(load, 2000)
    return () => clearInterval(t)
  }, [cfg])
  return (
    <div class="grid">
      <Card span={12} label={IS_LINUX ? 'In the top bar, next to the DeviceTally icon' : 'When you point at the DeviceTally icon'} take={cfg.items.length ? `${cfg.items.length} ${cfg.items.length === 1 ? 'item' : 'items'} shown as text` : 'Only the DeviceTally icon'}>
        <div class="os-preview num">{text || 'Only the DeviceTally icon'}</div>
        <span class="quiet">Turn items on or off and drag them into order in the list. Colours, fonts, sizes and separate items are macOS-only.</span>
      </Card>
      <Card span={12} label="Opening DeviceTally" take={IS_LINUX ? 'Click the icon, then Open DeviceTally' : 'Click the icon, or right-click it for its menu'}>
        {IS_LINUX && <span class="quiet">Linux trays open the menu on click. No icon on GNOME (Debian, Fedora)? Install and turn on the "AppIndicator and KStatusNotifierItem Support" extension; Ubuntu has it on already.</span>}
      </Card>
    </div>
  )
}

function MenuBarTab() {
  const [cfg, setCfg] = useState<MenuBarCfg | null>(null)
  const [sel, setSel] = useState('general')
  const liveBusy = useRef(false), liveWant = useRef<MenuBarCfg | null>(null)
  useEffect(() => {
    invoke<MenuBarCfg>('get_menubar').then((c) => {
      // Older versions had a layout and colours "for every item" that silently overrode each
      // item's Auto; move them into the items once, so every value on screen is the real one.
      // The old "status dot" switch becomes the Agent status item (first in the menu bar).
      if (c.status_dot) {
        c = { ...c, status_dot: false, items: c.items.includes('agent') ? c.items : ['agent', ...c.items] }
        invoke('set_menubar', { cfg: c })
      }
      if (c.value_color || c.label_color || (c.layout && c.layout !== 'row')) {
        const styles = { ...c.styles }
        for (const [k] of MB_ITEMS) {
          const st = { ...NO_STYLE, ...styles[k] }
          styles[k] = { ...st, color: st.color || c.value_color, label_color: st.label_color || c.label_color, layout: st.layout || (c.layout !== 'row' ? c.layout : '') }
        }
        c = { ...c, styles, value_color: '', label_color: '', layout: 'row' }
        invoke('set_menubar', { cfg: c })
      }
      setCfg(c)
    })
  }, [])
  // Drag the grip to reorder items in the menu bar (pointer events: the webview's own drag and
  // drop isn't reliable). The rows are rendered by a plain function, not a component defined here,
  // so a re-render while dragging keeps the same elements.
  const [drag, setDrag] = useState<{ k: string; over: string } | null>(null)
  const cfgRef = useRef(cfg)
  const saveRef = useRef<((c: MenuBarCfg) => void) | null>(null)
  cfgRef.current = cfg
  // Listeners are added right in pointerdown (not in an effect), so even a quick flick is caught.
  const startDrag = (k: string) => {
    let over = k
    setDrag({ k, over })
    const move = (e: PointerEvent) => {
      const o = (document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-reorder]') as HTMLElement | null)?.dataset.reorder
      if (o && o !== over) { over = o; setDrag({ k, over }) }
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setDrag(null)
      const c = cfgRef.current
      if (!c || over === k) return
      const items = c.items.filter((x) => x !== k)
      const at = c.items.indexOf(over) > c.items.indexOf(k) ? items.indexOf(over) + 1 : items.indexOf(over)
      items.splice(at, 0, k)
      saveRef.current?.({ ...c, items })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  const title = IS_MAC ? 'Menu bar' : 'Tray'
  if (!cfg) return <div class="page"><div class="page-head" data-tauri-drag-region><h1>{title}</h1></div></div>
  const save = (next: MenuBarCfg) => { setCfg(next); liveWant.current = null; invoke('set_menubar', { cfg: next }) }
  // While dragging: the real menu bar follows too (not saved until release), one update at a time.
  const live = (next: MenuBarCfg) => {
    setCfg(next)
    liveWant.current = next
    const pump = () => {
      if (liveBusy.current || !liveWant.current) return
      liveBusy.current = true
      const c = liveWant.current
      invoke('set_menubar_live', { cfg: c }).finally(() => { liveBusy.current = false; if (liveWant.current && liveWant.current !== c) pump() })
    }
    pump()
  }
  const shown = cfg.items.map((k) => MB_ITEMS.find((x) => x[0] === k)!).filter(Boolean)
  const hidden = MB_ITEMS.filter(([k]) => !cfg.items.includes(k))
  const toggle = (k: string) => save({ ...cfg, items: cfg.items.includes(k) ? cfg.items.filter((x) => x !== k) : [...cfg.items, k] })
  saveRef.current = save
  const navItem = (k: string, l: string, on?: boolean) => (
    <div key={k} data-reorder={on ? k : undefined} class={`mb-nav-item ${sel === k ? 'active' : ''} ${on === false ? 'off' : ''} ${drag?.k === k ? 'dragging' : ''} ${drag && drag.over === k && drag.k !== k ? 'drop-here' : ''}`}>
      {on === true && <span class="grip" title="Drag to reorder" onPointerDown={(e) => { e.preventDefault(); startDrag(k) }}><svg width="6" height="12" viewBox="0 0 6 12" fill="currentColor" aria-hidden="true"><circle cx="1.2" cy="2" r="1.1" /><circle cx="4.8" cy="2" r="1.1" /><circle cx="1.2" cy="6" r="1.1" /><circle cx="4.8" cy="6" r="1.1" /><circle cx="1.2" cy="10" r="1.1" /><circle cx="4.8" cy="10" r="1.1" /></svg></span>}
      <button class="mb-nav-btn" onClick={() => setSel(k)}><NavIcon k={k} /><span>{l}</span></button>
      {on !== undefined && <input type="checkbox" class="sw" aria-label={`Show ${l}`} title={on ? 'Shown in the menu bar' : 'Not shown'} checked={on} onChange={() => toggle(k)} />}
    </div>
  )
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>{title}</h1></div>
      {IS_MAC && <div class="mbx-top"><BarPreview cfg={cfg} sel={sel} select={setSel} /></div>}
      <div class={`mbx-cols${IS_MAC ? '' : ' plain'}`}>
        <nav class="card mbx-list" aria-label="Menu bar sections">
          {IS_MAC && navItem('general', 'General')}
          <div class="mbx-h">{IS_MAC ? 'In the menu bar' : 'Shown'}<span class="quiet">drag to reorder</span></div>
          {shown.map(([k, l]) => navItem(k, l, true))}
          {!shown.length && <div class="quiet mbx-none">Nothing yet</div>}
          {hidden.length > 0 && <div class="mbx-h">More</div>}
          {hidden.map(([k, l]) => navItem(k, l, false))}
        </nav>
        {!IS_MAC ? <OtherOsPane cfg={cfg} />
          : sel === 'general' ? <GeneralPane cfg={cfg} save={save} live={live} />
          : <ItemPane k={sel} cfg={cfg} save={save} live={live} />}
      </div>
    </div>
  )
}

function SettingsTab({ st, refresh, signIn }: { st: Status; refresh: () => void; signIn?: boolean }) {
  const [prompts, setPrompts] = useState(false)
  const [adminSignIn, setAdminSignIn] = useState(!!signIn)
  if (prompts && st.signed_in) return <PromptsView back={() => setPrompts(false)} />
  if (!st.signed_in) {
    return (
      <div class="page">
        <div class="page-head" data-tauri-drag-region><h1>Settings</h1></div>
        {adminSignIn && <div class="embedded-signin"><SignIn back={() => setAdminSignIn(false)} done={refresh} /></div>}
        <div class="grid">
          {!st.local && !adminSignIn && <Card span={6} label="Admin" take="This window shows this computer only" right={<button class="btn primary" onClick={() => setAdminSignIn(true)}>Sign in as admin</button>} />}
          {st.this_device_connected && <DeviceSettings st={st} refresh={refresh} />}
          {st.local && <LocalGroup refresh={refresh} />}
          <ModulesGroup />
          <AppGroup />
          <AccessGroup />
        </div>
      </div>
    )
  }
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>Settings</h1></div>
      <div class="grid">
        <ConnectionGroup st={st} refresh={refresh} />
        <ServerGroup />
        {st.this_device_connected && <LockGroup />}
        <AppGroup />
        <ModulesGroup />
        <AccessGroup />
        <AdminSettings openPrompts={() => setPrompts(true)} />
      </div>
    </div>
  )
}

export type Modules = { usage: boolean; system: boolean; storage: boolean; devices: boolean }
const MODULES: [keyof Modules, string, string][] = [
  ['usage', 'Usage and cost', 'Reads usage every 5 min'],
  ['system', 'System monitor', 'Network, CPU, memory, battery, clock'],
  ['storage', 'Storage', 'Free space once a day, disk alerts'],
  ['devices', 'Devices', 'Other computers\' health, for the admin'],
]
// What DeviceTally allows itself with everything on.
const SELF_BUDGET = { mb: 150, cpu: 1 }

/** DeviceTally's own footprint right now against its budget, so "light" is something you can check. */
function SelfUsage() {
  const [u, setU] = useState<[number, number] | null>(null)
  useEffect(() => {
    const load = () => document.visibilityState === 'visible' && invoke<[number, number]>('self_usage').then(setU, () => {})
    load()
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [])
  if (!u) return null
  const mb = Math.round(u[0] / 1e6)
  return (
    <div class="self" title="DeviceTally itself, right now. This window adds its own web view while it is open; with it closed, only the menu bar part runs.">
      <span class="stat-label">Memory</span><PaceBar used={mb / SELF_BUDGET.mb} /><span class="num">{mb} MB of {SELF_BUDGET.mb}</span>
      <span class="stat-label">CPU</span><PaceBar used={u[1] / SELF_BUDGET.cpu} /><span class="num">{u[1].toFixed(1)}% of {SELF_BUDGET.cpu}%</span>
    </div>
  )
}

/** What DeviceTally does on this computer. Agent alerts are always on; off means not loaded. */
function ModulesGroup() {
  const [m, setM] = useState<Modules | null>(null)
  useEffect(() => { invoke<Modules>('get_modules').then(setM, () => {}) }, [])
  if (!m) return null
  const set = (n: Modules) => { setM(n); invoke('set_modules', { modules: n }).then(() => window.dispatchEvent(new Event('dt:modules'))) }
  const count = MODULES.filter(([k]) => m[k]).length
  return (
    <Card span={6} label="What DeviceTally does" take={count ? `Agent alerts and ${count} of ${MODULES.length} modules` : 'Agent alerts only'}
      right={<span class="btn-row">
        <button class="btn" disabled={!count} onClick={() => set({ usage: false, system: false, storage: false, devices: false })} title="Only the agent ring and its alerts: no timers, no sampling">Alerts only</button>
        <button class="btn" disabled={count === MODULES.length} onClick={() => set({ usage: true, system: true, storage: true, devices: true })}>Everything</button></span>}>
      <SelfUsage />
      <div class="rows">
        <div class="field"><span>Agent alerts<span class="quiet">The mark in the menu bar and its alerts</span></span><Flag kind="ok">Always on</Flag></div>
        {MODULES.map(([k, label, hint]) => (
          <div class="field" key={k}><label for={`mod-${k}`}>{label}<span class="quiet">{hint}</span></label>
            <input id={`mod-${k}`} type="checkbox" checked={m[k]} onChange={(e) => set({ ...m, [k]: e.currentTarget.checked })} /></div>
        ))}
      </div>
    </Card>
  )
}

/** "Just this computer": what that means, and the way to a server later (history moves along). */
function LocalGroup({ refresh }: { refresh: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Card span={6} label="Just this computer" take="Nothing leaves this computer" right={!open ? <button class="btn" onClick={() => setOpen(true)}>Connect to a server</button> : undefined}>
        <span class="quiet">Usage is counted here, without a server. Cost estimates and other computers need one; connecting later uploads the history kept here.</span>
      </Card>
      {open && <div class="embedded-signin s12"><Onboarding again done={() => { setOpen(false); refresh() }} /></div>}
    </>
  )
}

// ---------- Window shell ----------
// Admin: the app carries a newer server than the one running? Say so plainly, with the fix.
function ServerBanner() {
  const [state, setState] = useState<{ server: string; bundled: string; host?: string } | null>(null)
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => {
    invoke<string>('bundled_server_version').then((b) =>
      api<{ version: string; host?: string }>('/meta').then((m) => setState({ server: m.version, bundled: b, host: m.host }), () => setState({ server: '', bundled: b })))
    // Updated from Settings → Server: the banner goes away.
    const hide = () => setState(null)
    window.addEventListener('dt:server-updated', hide)
    return () => window.removeEventListener('dt:server-updated', hide)
  }, [])
  if (done) return <div class="notice top good" role="status"><StateMark state="done" /><span><b>Server updated.</b> Reload to use it.</span><button class="btn" onClick={() => location.reload()}>Reload</button></div>
  if (!state || (state.server && !newer(state.bundled, state.server))) return null
  return (
    <div class={`notice top${open ? ' col' : ''}`} role="status">
      <i class="dot" style={{ background: 'var(--c-wait)' }} />
      <span><b>{state.server ? `Your server is on ${state.server}; this app needs ${state.bundled}.` : `Your server is older than this app (${state.bundled}).`}</b> Some screens can't load until it's updated.
        {state.host === 'node' && <span class="quiet"> {SELF_HOSTED_UPDATE}</span>}</span>
      {!open && state.host !== 'node' && <button class="btn primary" onClick={() => setOpen(true)}>Update server</button>}
      {open && <UpdateServerForm close={() => setOpen(false)} done={() => setDone(true)} />}
    </div>
  )
}

/** The sidebar's head: the name and version, and a clear mark on a build made on this computer. */
function SideBrand() {
  const [v, setV] = useState('')
  const [local, setLocal] = useState('')
  useEffect(() => {
    import('@tauri-apps/api/app').then((m) => m.getVersion()).then(setV, () => {})
    invoke<string>('local_build').then(setLocal, () => {})
  }, [])
  return (
    <>
      <div class="side-brand" data-tauri-drag-region><Logo />DeviceTally{v && <span class="side-ver num">{v}</span>}</div>
      {local && <div class="local-build" title="Built on this computer with ./try. Not a release, and it does not update itself."><b>Local build</b><span>{local}</span></div>}
    </>
  )
}

export function MainWindow() {
  const [st, setSt] = useState<Status | null>(null)
  const [tab, setTab] = useState(new URLSearchParams(location.search).get('tab') ?? 'agents')
  const [signIn, setSignIn] = useState(false)
  const refresh = () => invoke<Status>('status').then((s) => { setSt(s); if (s.signed_in) setSignIn(false) })
  useEffect(() => {
    refresh()
    const on = (e: Event) => setTab((e as CustomEvent<string>).detail)
    window.addEventListener('dt:tab', on)
    return () => window.removeEventListener('dt:tab', on)
  }, [])
  const [mods, setMods] = useState<Modules | null>(null)
  useEffect(() => {
    const load = () => invoke<Modules>('get_modules').then(setMods, () => {})
    load()
    window.addEventListener('dt:modules', load)
    return () => window.removeEventListener('dt:modules', load)
  }, [])
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    const load = () => invoke<Live[]>('activity').then((l) => setWaiting(l.filter((x) => x.state === 'waiting' && Date.now() - x.since < 86_400_000).length), () => {})
    load()
    const id = setInterval(() => document.visibilityState === 'visible' && load(), 5000)
    return () => clearInterval(id)
  }, [])
  // What a screen has to say before you open it: a dot beside its name (red: act now; amber: look).
  const notes = useSideNotes(mods, st?.signed_in ?? false)
  const [weekCost, setWeekCost] = useState<number | null>(null)
  useEffect(() => { if (st && !st.signed_in && mods?.usage) api<Overview>('/overview?days=7').then((o) => setWeekCost(o.totals.cost), () => {}) }, [st?.signed_in, mods?.usage])
  if (!st || !mods) return <div class="main" />
  const admin = st.signed_in
  const connected = admin || st.this_device_connected || !!st.local
  // Set up: straight to the agents, whichever tab the window was opened on.
  if (!connected) return <div class="main"><div class="top-drag" data-tauri-drag-region /><Onboarding done={() => { setTab('agents'); refresh() }} /></div>
  // Grouped as a macOS sidebar is: what your agents do and did, what is behind it, the computers;
  // the screens you set things up in at the foot.
  const groups: [string, [string, string][]][] = ([
    ['', [['agents', 'Agents'], ['week', 'Your week']]],
    ['Insights', [...(mods.usage ? [['overview', 'Usage']] : []), ...(mods.usage && !st.local ? [['sessions', 'Sessions']] : []), ['quality', 'Quality'], ['context', 'Context']]],
    [admin ? 'Computers' : 'This computer', [...(mods.system ? [['system', 'System']] : []), ...(mods.storage ? [['storage', 'Storage']] : []), ...(admin ? [['devices', 'Devices']] : [])]],
  ] as [string, [string, string][]][]).filter(([, t]) => t.length > 0)
  const tabs = groups.flatMap(([, t]) => t)
  const foot: [string, string][] = [['alerts', 'Alerts'], ['menubar', IS_MAC ? 'Menu bar' : 'Tray'], ['about', 'About me'], ['settings', 'Settings']]
  const current = [...tabs, ...foot].some(([k]) => k === tab) ? tab : 'agents'
  return (
    <div class="shell">
      <nav class="side" role="tablist" aria-orientation="vertical">
        {IS_MAC && <div class="side-drag" data-tauri-drag-region />}
        <SideBrand />
        {groups.map(([name, list]) => (
          <div class="side-group" key={name}>
            {name && <span class="side-head">{name}</span>}
            {list.map(([k, l]) => <SideTab key={k} k={k} l={l} current={current} set={setTab} badge={k === 'agents' ? waiting : 0} note={notes[k]} />)}
          </div>
        ))}
        <div class="side-foot">
          {!admin && !st.local && <button onClick={() => { setSignIn(true); setTab('settings') }}><SideIcon k="admin" />Sign in as admin</button>}
          {foot.map(([k, l]) => <SideTab key={k} k={k} l={l} current={current} set={setTab} />)}
        </div>
      </nav>
      <main key={`${current}-${admin}`}>
        <div class="top-drag" data-tauri-drag-region />
        {admin && <ServerBanner />}
        {current === 'agents' && <AgentsTab />}
        {current === 'week' && <WeekTab cost={admin ? null : weekCost} />}
        {current === 'overview' && <OverviewTab admin={admin} />}
        {current === 'context' && <ContextTab />}
        {current === 'quality' && <QualityTab />}
        {current === 'alerts' && <AlertsTab />}
        {current === 'system' && <SystemTab storage={mods.storage} />}
        {current === 'sessions' && <SessionsTab admin={admin} />}
        {current === 'devices' && <DevicesTab server={st.server} />}
        {current === 'storage' && <StorageTab />}
        {current === 'menubar' && <MenuBarTab />}
        {current === 'about' && <AboutMe connected={st.this_device_connected} admin={admin} />}
        {current === 'settings' && <SettingsTab key={String(signIn)} st={st} refresh={refresh} signIn={signIn} />}
      </main>
    </div>
  )
}

const SIDE_ICON: Record<string, ComponentChildren> = {
  agents: <><circle cx="8" cy="8" r="5.5" opacity=".4" /><path d="M8 2.5a5.5 5.5 0 0 1 5.5 5.5" /></>,
  week: <><rect x="2.5" y="3.5" width="11" height="10" rx="2" /><path d="M2.5 6.8h11M5.5 2v2.5M10.5 2v2.5" /></>,
  overview: <path d="M2 12c2.2 0 2.6-6 5-6s2.4 3.5 4.3 3.5S13 4 14 4" />,
  quality: <><path d="M2 9.5h2.5L6 5l2.5 7L10 8h4" /></>,
  context: <><path d="M4 2.5h5.5L12.5 5.5v8H4z" /><path d="M9.5 2.5v3h3M6 8.5h4.5M6 11h3" /></>,
  alerts: <><path d="M4.5 11V7.5a3.5 3.5 0 0 1 7 0V11l1 1.2H3.5z" /><path d="M7 13.7a1.2 1.2 0 0 0 2 0" /></>,
  system: <><rect x="4.5" y="4.5" width="7" height="7" rx="1.5" /><path d="M6.5 2.5v2M9.5 2.5v2M6.5 11.5v2M9.5 11.5v2M2.5 6.5h2M2.5 9.5h2M11.5 6.5h2M11.5 9.5h2" /></>,
  sessions: <path d="M3 4.5h10M3 8h10M3 11.5h6" />,
  devices: <><rect x="2" y="3" width="12" height="8" rx="1.5" /><path d="M5.5 13.5h5" /></>,
  storage: <><ellipse cx="8" cy="4.5" rx="5" ry="2" /><path d="M3 4.5v7c0 1.1 2.2 2 5 2s5-.9 5-2v-7M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" /></>,
  menubar: <><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M2 6h12" /></>,
  about: <><circle cx="8" cy="5.5" r="2.5" /><path d="M3.5 13.5a4.5 4.5 0 0 1 9 0" /></>,
  settings: <><circle cx="8" cy="8" r="2" /><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4L5 11M11 5l1.4-1.4" /></>,
  admin: <><rect x="3.5" y="7" width="9" height="6.5" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></>,
}
const SideIcon = ({ k }: { k: string }) => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{SIDE_ICON[k]}</svg>
type SideNote = { tone: 'bad' | 'warn'; text: string }
function SideTab({ k, l, current, set, badge, note }: { k: string; l: string; current: string; set: (k: string) => void; badge?: number; note?: SideNote }) {
  return (
    <button role="tab" aria-selected={current === k} onClick={() => set(k)} title={note?.text}>
      <SideIcon k={k} />{l}
      {badge ? <span class="badge num" aria-label={`${badge} need you`}>{badge}</span> : note && <i class={`side-note ${note.tone}`} role="img" aria-label={note.text} />}
    </button>
  )
}

/** Notes for the sidebar, read in the background: a disk almost full (Storage), a plan limit that
 *  runs out before it resets (Usage), computers on an older version or silent (Devices). */
function useSideNotes(mods: Modules | null, admin: boolean): Record<string, SideNote | undefined> {
  const [n, setN] = useState<Record<string, SideNote | undefined>>({})
  const limits = useLimits()
  useEffect(() => {
    if (!mods) return
    let live = true
    const load = async () => {
      if (document.visibilityState !== 'visible') return
      const out: Record<string, SideNote | undefined> = {}
      if (mods.storage || mods.system) {
        const s = await invoke<{ disk_free: number; disk_total: number }>('system_stats').catch(() => null)
        const used = s && s.disk_total ? 1 - s.disk_free / s.disk_total : 0
        const note: SideNote | undefined = used >= 0.95 ? { tone: 'bad', text: `Disk ${Math.round(used * 100)}% full` } : used >= 0.9 ? { tone: 'warn', text: `Disk ${Math.round(used * 100)}% full` } : undefined
        out[mods.storage ? 'storage' : 'system'] = note
      }
      if (admin) {
        const [devs, mine] = await Promise.all([api<Device[]>('/devices').catch(() => [] as Device[]), import('@tauri-apps/api/app').then((m) => m.getVersion()).catch(() => '')])
        const recent = devs.filter((d) => !d.revoked_at && d.last_seen && Date.now() - d.last_seen < 30 * 86400_000)
        const behind = recent.filter((d) => d.health?.app && mine && newer(mine, d.health.app)).length
        if (behind) out.devices = { tone: 'warn', text: `${behind} ${behind === 1 ? 'computer is' : 'computers are'} on an older version` }
      }
      if (live) setN((was) => ({ ...was, ...out }))
    }
    load()
    const t = setInterval(load, 60_000)
    return () => { live = false; clearInterval(t) }
  }, [mods?.storage, mods?.system, admin])
  const v = limits ? verdict(limits) : null
  return { ...n, overview: v?.tone ? { tone: v.tone === 'bad' ? 'bad' : 'warn', text: v.text } : undefined }
}
