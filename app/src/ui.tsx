// 2.1 design system (docs/dev/DESIGN.md, "DeviceTally 2.1"): one set of pieces for every screen.
// Text stays in ink; a dot or a shape beside it carries the colour. Every card opens with its
// takeaway (a number and a few words), then the chart.
import type { ComponentChildren } from 'preact'

export const STATE_COLOR: Record<string, string> = { working: 'var(--c-work)', waiting: 'var(--c-wait)', done: 'var(--c-done)' }
/** Series colours in fixed order (validated together): blue, violet, amber, green, red, then grey. */
export const SERIES = ['var(--c-work)', 'var(--c-alt)', 'var(--c-wait)', 'var(--c-done)', 'var(--c-bad)', 'var(--c-other)']

/** Shares of one thing, biggest first: one hue getting lighter (blue), or ink for neutral mixes. */
export const ramp = (i: number, base = 'var(--c-work)') => `color-mix(in srgb, ${base} ${[100, 64, 40, 24, 14][Math.min(i, 4)]}%, transparent)`
export const inkRamp = (i: number) => `color-mix(in srgb, var(--fg) ${[72, 48, 31, 19, 11][Math.min(i, 4)]}%, transparent)`
export const INK_BAR = 'color-mix(in srgb, var(--fg) 55%, transparent)'

/** The DeviceTally mark (a tally gate) on its light tile. */
export const Logo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" class="logo">
    <rect x="0.5" y="0.5" width="23" height="23" rx="6" fill="#fbfbfc" stroke="rgb(0 0 0 / 0.14)" />
    <g stroke="#26282d" stroke-width="1.8" stroke-linecap="round"><path d="M7.4 6.8v10.4M10.5 6.8v10.4M13.6 6.8v10.4M16.7 6.8v10.4" /></g>
    <path d="M5 15.7L19 8.3" stroke="#fbfbfc" stroke-width="3.6" stroke-linecap="round" />
    <path d="M5 15.7L19 8.3" stroke="#4072c5" stroke-width="1.8" stroke-linecap="round" />
  </svg>
)

const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
/** "14 min", "2 h 5 min". */
export const span = (ms: number) => { const m = Math.max(1, Math.round(ms / 60_000)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min` }
/** A count for people: 1,234 · 12.4K · 1.62M. */
export const short = (n: number) => (n < 10_000 ? Math.round(n).toLocaleString('en') : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: n < 1e6 ? 1 : 2 }).format(n))

/** A card: a small label for what it is, the takeaway as its headline, then the content. */
export function Card({ label, take, right, children, class: cls, span: sp }: { label?: ComponentChildren; take?: ComponentChildren; right?: ComponentChildren; children?: ComponentChildren; class?: string; span?: number }) {
  return (
    <section class={`card${sp ? ` s${sp}` : ''}${cls ? ` ${cls}` : ''}`}>
      {(label || take || right) && (
        <div class="card-head">
          <div>{label && <span class="card-label">{label}</span>}{take && <span class="card-take num">{take}</span>}</div>
          {right}
        </div>
      )}
      {children}
    </section>
  )
}

/** A percentage ring with the number in its centre: ink, amber over 75%, red over 90%. */
export function Ring({ value, size = 64, label, sub, tone, text }: { value: number | null; size?: number; label?: string; sub?: string; tone?: string; text?: string }) {
  const sw = Math.max(5, size / 11), r = size / 2 - sw / 2 - 1, c = 2 * Math.PI * r
  const v = value == null ? 0 : Math.max(0, Math.min(1, value))
  const col = tone ?? (v >= 0.9 ? 'var(--c-bad)' : v >= 0.75 ? 'var(--c-wait)' : 'var(--fg)')
  const shown = text ?? (value == null ? '–' : `${Math.round(v * 100)}%`)
  return (
    <div class="dt-ring" style={{ width: size }} title={sub} role="img" aria-label={`${label ?? ''} ${shown}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" stroke-width={sw} />
        {value != null && v > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} stroke-width={sw} stroke-linecap="round"
          stroke-dasharray={`${Math.max(0.01, c * v)} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
        <text x={size / 2} y={size / 2} text-anchor="middle" dominant-baseline="central" class="ring-num num" font-size={size / 4.4} fill="currentColor">{shown}</text>
      </svg>
      {label && <span class="ring-label">{label}</span>}
    </div>
  )
}

/** One number with a short label under it; a dot carries the colour when it has one. */
export function Stat({ value, unit, label, tone, title }: { value: ComponentChildren; unit?: string; label: string; tone?: string; title?: string }) {
  return (
    <div class="stat" title={title}>
      <span class="stat-num num">{value}{unit && <small>{unit}</small>}</span>
      <span class="stat-label">{tone && <i class="dot" style={{ background: tone }} />}{label}</span>
    </div>
  )
}

/** A status chip: the role colour as a tint, ink text. */
export const Chip = ({ color, children, title }: { color?: string; children: ComponentChildren; title?: string }) => <span class="chip" style={color ? { '--c': color } as never : undefined} title={title}>{children}</span>

/** The shape of an agent's state, never colour alone: ring (working), ! (needs you), check (done). */
export function StateMark({ state, size = 13 }: { state: string; size?: number }) {
  const col = STATE_COLOR[state] ?? 'var(--faint)'
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-label={state === 'waiting' ? 'Needs you' : state === 'working' ? 'Working' : state === 'done' ? 'Done' : 'Idle'} role="img" class="state-mark">
      {state === 'waiting' ? <><circle cx="6" cy="6" r="6" fill={col} /><path d="M6 2.8v4M6 8.7v.4" stroke="var(--card)" stroke-width="1.7" stroke-linecap="round" /></>
        : state === 'done' ? <path d="M1.6 6.6l3 3L10.6 3" fill="none" stroke={col} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        : state === 'working' ? <><circle cx="6" cy="6" r="4.6" fill="none" stroke={col} stroke-opacity=".28" stroke-width="2" /><path d="M6 1.4a4.6 4.6 0 0 1 4.6 4.6" fill="none" stroke={col} stroke-width="2" stroke-linecap="round" /></>
        : <g stroke={col} stroke-width="1.3" stroke-linecap="round"><path d="M2.6 2.5v7M5 2.5v7M7.4 2.5v7M9.8 2.5v7M1 8.2l10-4.4" /></g>}
    </svg>
  )
}

export type Seg = { from: number; to: number; state: 'working' | 'waiting' }
export type Lane = { name: string; segs: Seg[]; done: number[] }

/** Today as lanes, one per project: working (blue), waiting for you (amber, taller), done (check). */
export function Lanes({ lanes, from, to }: { lanes: Lane[]; from: number; to: number }) {
  const W = 1000, rowH = 26
  const x = (t: number) => ((Math.max(from, Math.min(to, t)) - from) / (to - from)) * W
  const step = 3600_000 * Math.max(1, Math.ceil((to - from) / 3600_000 / 8))
  // On local clock hours (time zones like +05:30 are not on epoch hours).
  const ticks: number[] = []
  const first = new Date(from); first.setMinutes(0, 0, 0)
  for (let t = first.getTime(); t <= to - step / 4; t += step) if (t >= from) ticks.push(t)
  return (
    <div class="lanes">
      {lanes.map((l) => (
        <div class="lane" key={l.name}>
          <span class="lane-name" title={l.name}>{l.name}</span>
          <svg viewBox={`0 0 ${W} ${rowH}`} preserveAspectRatio="none" class="lane-svg" role="img" aria-label={`${l.name}: ${l.segs.length} stretches, ${l.done.length} done`}>
            <rect x="0" y={rowH / 2 - 0.5} width={W} height="1" fill="var(--track)" />
            {l.segs.map((s, i) => (
              <rect key={i} x={x(s.from)} y={s.state === 'waiting' ? 5 : 8} width={Math.max(3, x(s.to) - x(s.from) - 2)} height={s.state === 'waiting' ? rowH - 10 : rowH - 16} rx="3" fill={STATE_COLOR[s.state]}>
                <title>{`${s.state === 'waiting' ? 'Waiting for you' : 'Working'} ${hm(s.from)}–${hm(s.to)} · ${span(s.to - s.from)}`}</title>
              </rect>
            ))}
          </svg>
          <span class="lane-done">{l.done.map((t, i) => <i key={i} style={{ left: `${(x(t) / W) * 100}%` }} title={`Done ${hm(t)}`}><StateMark state="done" size={11} /></i>)}</span>
        </div>
      ))}
      <div class="lane lane-axis"><span class="lane-name" /><div class="axis">{ticks.map((t) => <span key={t} style={{ left: `${(x(t) / W) * 100}%` }}>{hm(t)}</span>)}</div></div>
    </div>
  )
}

/** Weekday × hour grid (0 = Monday), one blue that gets stronger with more activity. */
export function Heat({ grid }: { grid: number[][] }) {
  const max = Math.max(1, ...grid.flat())
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  return (
    <div class="heat" role="img" aria-label="Activity by weekday and hour">
      {grid.map((row, d) => (
        <div class="heat-row" key={d}><span>{days[d]}</span>
          {row.map((v, h) => <i key={h} style={{ opacity: v ? 0.2 + 0.8 * (v / max) : 1, background: v ? 'var(--c-work)' : 'var(--track)' }} title={`${days[d]} ${String(h).padStart(2, '0')}:00 · ${v}`} />)}
        </div>
      ))}
      <div class="heat-row heat-axis"><span />{[0, 6, 12, 18].map((h) => <b key={h} style={{ gridColumn: `${h + 2} / span 6` }}>{String(h).padStart(2, '0')}</b>)}</div>
    </div>
  )
}

/** Shares of a whole as one bar with 2 px gaps, and a legend with each share. */
export function Share({ parts, value }: { parts: { label: string; value: number; color: string }[]; value?: (n: number) => string }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1
  const shown = parts.filter((p) => p.value > 0)
  return (
    <div class="share">
      <div class="share-bar">{shown.map((p) => <i key={p.label} style={{ flex: p.value / total, background: p.color }} title={`${p.label} ${Math.round((p.value / total) * 100)}%`} />)}</div>
      <div class="legend">{shown.map((p) => <span key={p.label}><i class="dot" style={{ background: p.color }} />{p.label}&nbsp;<b class="num">{value ? value(p.value) : `${Math.round((p.value / total) * 100)}%`}</b></span>)}</div>
    </div>
  )
}

/** A thin bar: one value of a whole, or several segments with gaps. */
export function Meter({ parts, max, title }: { parts: { value: number; color?: string }[]; max: number; title?: string }) {
  return <div class="meter" title={title} aria-hidden="true">{parts.filter((p) => p.value > 0).map((p, i) => <i key={i} style={{ width: `${Math.min(100, (p.value / (max || 1)) * 100)}%`, background: p.color ?? 'var(--c-work)' }} />)}</div>
}

/** Named values as horizontal bars on one scale, biggest first as given. */
export function HBars({ items, color, max }: { items: { key: string; label: ComponentChildren; value: number; text: string; title?: string; color?: string }[]; color?: string; max?: number }) {
  const m = max ?? Math.max(1, ...items.map((i) => i.value))
  return (
    <div class="hbars">
      {items.map((it) => (
        <div class="hbar-row" key={it.key} title={it.title}>
          <span class="clip">{it.label}</span><span class="v num">{it.text}</span>
          <Meter parts={[{ value: it.value, color: it.color ?? color }]} max={m} />
        </div>
      ))}
    </div>
  )
}

/** A bare area chart of recent values (newest on the right), for small tiles. */
export function Area({ values, max, color = 'var(--c-work)', height = 44, label }: { values: number[]; max?: number; color?: string; height?: number; label: string }) {
  const W = 300, m = Math.max(max ?? 0, ...values, 1e-9)
  const n = Math.max(2, values.length)
  const pts = values.map((v, i) => `${(i / (n - 1)) * W},${height - 1 - (v / m) * (height - 3)}`)
  return (
    <svg class="area" viewBox={`0 0 ${W} ${height}`} height={height} preserveAspectRatio="none" role="img" aria-label={label}>
      {values.length > 1 && <>
        <polygon points={`0,${height} ${pts.join(' ')} ${W},${height}`} fill={color} opacity="0.14" />
        <polyline points={pts.join(' ')} fill="none" stroke={color} stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      </>}
    </svg>
  )
}

/** Small vertical bars (per-day counts), bare. */
export function VBars({ values, height = 56, color, title }: { values: number[]; height?: number; color?: string; title?: (i: number) => string }) {
  const m = Math.max(1, ...values)
  return <div class="vbars" style={{ height }} aria-hidden="true">{values.map((v, i) => <i key={i} style={{ height: `${(v / m) * 100}%`, background: color }} title={title?.(i)} />)}</div>
}

/** 24 hours of check-ins, oldest first: a filled cell per hour the computer reported. */
export function Strip({ cells }: { cells: boolean[] }) {
  return <span class="strip" role="img" aria-label={`${cells.filter(Boolean).length} of ${cells.length} hours reported`}>{cells.map((c, i) => <i key={i} class={c ? 'on' : ''} />)}</span>
}

/** Per day, two values stacked (agents working, waiting for you), on one scale. */
export function DayBars({ days, a, b }: { days: { label: string; a: number; b: number }[]; a: [string, string]; b: [string, string] }) {
  const max = Math.max(1, ...days.map((d) => d.a + d.b))
  return (
    <div class="daybars">
      <div class="daybars-plot">
        {days.map((d) => (
          <div class="daybar" key={d.label} title={`${d.label}: ${a[0]} ${span(d.a)}, ${b[0]} ${span(d.b)}`}>
            <div class="daybar-stack">
              {d.b > 0 && <i style={{ height: `${(d.b / max) * 100}%`, background: b[1] }} />}
              {d.a > 0 && <i style={{ height: `${(d.a / max) * 100}%`, background: a[1] }} />}
            </div>
          </div>
        ))}
      </div>
      <div class="daybars-x">{days.map((d) => <span key={d.label}>{d.label}</span>)}</div>
      <div class="legend"><span><i class="dot" style={{ background: a[1] }} />{a[0]}</span><span><i class="dot" style={{ background: b[1] }} />{b[0]}</span></div>
    </div>
  )
}

/** An empty screen: one shape and one line. */
export const Empty = ({ children }: { children: ComponentChildren }) => <div class="empty">{children}</div>
