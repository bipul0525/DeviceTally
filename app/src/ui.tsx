// 2.0 design system (docs/dev/DESIGN.md, "DeviceTally 2.0"): numbers and shapes, not sentences.
// Text stays in ink; a coloured dot or shape beside it carries the state.
// One set of chart pieces used by the popover and the main window, so they can't drift apart.
import type { ComponentChildren } from 'preact'

export const STATE_COLOR: Record<string, string> = { working: 'var(--c-work)', waiting: 'var(--c-wait)', done: 'var(--c-done)' }

/** A percentage ring with the number in its centre: neutral ink, amber over 75%, red over 90%. */
export function Ring({ value, size = 64, label, sub }: { value: number | null; size?: number; label?: string; sub?: string }) {
  const r = size / 2 - 5, c = 2 * Math.PI * r
  const v = value == null ? 0 : Math.max(0, Math.min(1, value))
  const tone = v >= 0.9 ? 'var(--danger)' : v >= 0.75 ? 'var(--warn)' : 'var(--fg)'
  return (
    <div class="dt-ring" style={{ width: size }} title={sub} role="img" aria-label={`${label ?? ''} ${value == null ? 'no data' : `${Math.round(v * 100)}%`}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" stroke-width="6" />
        {value != null && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone} stroke-width="6" stroke-linecap="round"
          stroke-dasharray={`${c * v} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
        <text x={size / 2} y={size / 2} text-anchor="middle" dominant-baseline="central" class="ring-num num" font-size={size / 4.4} fill="currentColor">{value == null ? '–' : `${Math.round(v * 100)}%`}</text>
      </svg>
      {label && <span class="ring-label">{label}</span>}
    </div>
  )
}

/** One number with a short label under it. */
export function Stat({ value, label, tone, title }: { value: ComponentChildren; label: string; tone?: string; title?: string }) {
  return (
    <div class="stat" title={title}>
      <span class="stat-num num">{value}</span>
      <span class="stat-label">{tone && <i class="dot" style={{ background: tone }} />}{label}</span>
    </div>
  )
}

/** The shape of an agent's state, never colour alone: ring (working), ! (needs you), check (done). */
export function StateMark({ state, size = 12 }: { state: string; size?: number }) {
  const col = STATE_COLOR[state] ?? 'var(--muted)'
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-label={state === 'waiting' ? 'Needs you' : state === 'working' ? 'Working' : state === 'done' ? 'Done' : state} role="img" class="state-mark">
      {state === 'waiting' ? <><circle cx="6" cy="6" r="6" fill={col} /><path d="M6 2.8v4M6 8.7v.4" stroke="#fff" stroke-width="1.7" stroke-linecap="round" /></>
        : state === 'done' ? <><circle cx="6" cy="6" r="6" fill={col} /><path d="M3.4 6.2l1.8 1.8 3.4-3.7" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></>
        : state === 'working' ? <><circle cx="6" cy="6" r="4.6" fill="none" stroke={col} stroke-opacity=".3" stroke-width="2" /><path d="M6 1.4a4.6 4.6 0 0 1 4.6 4.6" fill="none" stroke={col} stroke-width="2" stroke-linecap="round" /></>
        : <circle cx="6" cy="6" r="4.6" fill="none" stroke={col} stroke-width="1.5" />}
    </svg>
  )
}

export type Seg = { from: number; to: number; state: 'working' | 'waiting' }
export type Lane = { name: string; segs: Seg[]; done: number[] }

const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const mins = (ms: number) => (ms >= 3600_000 ? `${Math.floor(ms / 3600_000)} h ${Math.round((ms % 3600_000) / 60_000)} min` : `${Math.max(1, Math.round(ms / 60_000))} min`)
export { mins as span }

/** Today as lanes, one per project: working (blue), waiting for you (orange), done (check). */
export function Lanes({ lanes, from, to }: { lanes: Lane[]; from: number; to: number }) {
  const W = 1000, rowH = 26, left = 0
  const x = (t: number) => left + ((Math.max(from, Math.min(to, t)) - from) / (to - from)) * W
  const ticks: number[] = []
  for (let t = Math.ceil(from / 3600_000) * 3600_000; t <= to; t += 3600_000 * Math.max(1, Math.ceil((to - from) / 3600_000 / 8))) ticks.push(t)
  return (
    <div class="lanes">
      {lanes.map((l) => (
        <div class="lane" key={l.name}>
          <span class="lane-name" title={l.name}>{l.name}</span>
          <svg viewBox={`0 0 ${W} ${rowH}`} preserveAspectRatio="none" class="lane-svg" role="img" aria-label={`${l.name}: ${l.segs.length} stretches, ${l.done.length} done`}>
            <rect x="0" y={rowH / 2 - 1} width={W} height="2" fill="var(--track)" />
            {l.segs.map((s, i) => (
              <rect key={i} x={x(s.from)} y={s.state === 'waiting' ? 5 : 7} width={Math.max(3, x(s.to) - x(s.from) - 2)} height={s.state === 'waiting' ? rowH - 10 : rowH - 14} rx="3" fill={STATE_COLOR[s.state]}>
                <title>{`${s.state === 'waiting' ? 'Waiting for you' : 'Working'} ${hm(s.from)}–${hm(s.to)} · ${mins(s.to - s.from)}`}</title>
              </rect>
            ))}
          </svg>
          <span class="lane-done">{l.done.map((t, i) => <i key={i} style={{ left: `${((x(t) - left) / W) * 100}%` }} title={`Done ${hm(t)}`}><StateMark state="done" size={11} /></i>)}</span>
        </div>
      ))}
      <div class="lane lane-axis"><span class="lane-name" /><div class="axis">{ticks.map((t) => <span key={t} style={{ left: `${(x(t) / W) * 100}%` }}>{hm(t)}</span>)}</div></div>
    </div>
  )
}

/** Weekday × hour grid (0 = Monday), one blue that gets darker with more activity. */
export function Heat({ grid }: { grid: number[][] }) {
  const max = Math.max(1, ...grid.flat())
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  return (
    <div class="heat" role="img" aria-label="Activity by weekday and hour">
      {grid.map((row, d) => (
        <div class="heat-row" key={d}><span>{days[d]}</span>
          {row.map((v, h) => <i key={h} style={{ opacity: v ? 0.18 + 0.82 * (v / max) : 1, background: v ? 'var(--c-work)' : 'var(--track)' }} title={`${days[d]} ${String(h).padStart(2, '0')}:00 · ${v}`} />)}
        </div>
      ))}
      <div class="heat-row heat-axis"><span />{[0, 6, 12, 18].map((h) => <b key={h} style={{ gridColumn: `${h + 2} / span 6` }}>{String(h).padStart(2, '0')}</b>)}</div>
    </div>
  )
}

/** Shares of a whole as one bar with 2px gaps, and a legend with the share of each. */
export function Share({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1
  return (
    <div class="share">
      <div class="share-bar">{parts.map((p) => <i key={p.label} style={{ flex: p.value / total, background: p.color }} title={`${p.label} ${Math.round((p.value / total) * 100)}%`} />)}</div>
      <div class="legend">{parts.map((p) => <span key={p.label}><i class="dot" style={{ background: p.color }} />{p.label} <b class="num">{Math.round((p.value / total) * 100)}%</b></span>)}</div>
    </div>
  )
}

/** 24 hours of check-ins, oldest first: a filled cell per hour the computer reported. */
export function Strip({ cells }: { cells: boolean[] }) {
  return <span class="strip" role="img" aria-label={`${cells.filter(Boolean).length} of ${cells.length} hours reported`}>{cells.map((c, i) => <i key={i} class={c ? 'on' : ''} />)}</span>
}

/** Per day, two values stacked (e.g. agents working, waiting for you), on one scale. */
export function DayBars({ days, a, b }: { days: { label: string; a: number; b: number }[]; a: [string, string]; b: [string, string] }) {
  const max = Math.max(1, ...days.map((d) => d.a + d.b))
  return (
    <div class="daybars">
      <div class="daybars-plot">
        {days.map((d) => (
          <div class="daybar" key={d.label} title={`${d.label}: ${a[0]} ${mins(d.a)}, ${b[0]} ${mins(d.b)}`}>
            <div class="daybar-stack">
              <i style={{ height: `${(d.b / max) * 100}%`, background: b[1] }} />
              <i style={{ height: `${(d.a / max) * 100}%`, background: a[1] }} />
            </div>
            <span>{d.label}</span>
          </div>
        ))}
      </div>
      <div class="legend"><span><i class="dot" style={{ background: a[1] }} />{a[0]}</span><span><i class="dot" style={{ background: b[1] }} />{b[0]}</span></div>
    </div>
  )
}

/** An empty screen: one shape and one line. */
export const Empty = ({ children }: { children: ComponentChildren }) => <div class="empty">{children}</div>
