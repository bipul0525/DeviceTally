// Chart kit (docs/dev/DESIGN.md, "DeviceTally 2.2"): the same few graphics on every panel and
// screen. Smooth lines over a flat light fill, a read-out where the pointer is, rings that draw in
// once, bars with round tops. Plain SVG and HTML; no chart library.
import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'

/** A smooth path through the points that never overshoots them (monotone cubic). */
export function smooth(p: [number, number][]): string {
  const n = p.length
  if (n < 2) return ''
  const f = (v: number) => v.toFixed(1)
  if (n === 2) return `M${f(p[0][0])},${f(p[0][1])}L${f(p[1][0])},${f(p[1][1])}`
  const dx: number[] = [], m: number[] = [], t: number[] = Array(n).fill(0)
  for (let i = 0; i < n - 1; i++) { dx.push(p[i + 1][0] - p[i][0] || 1e-6); m.push((p[i + 1][1] - p[i][1]) / dx[i]) }
  t[0] = m[0]; t[n - 1] = m[n - 2]
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i] }
  }
  let d = `M${f(p[0][0])},${f(p[0][1])}`
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3
    d += `C${f(p[i][0] + h)},${f(p[i][1] + t[i] * h)} ${f(p[i + 1][0] - h)},${f(p[i + 1][1] - t[i + 1] * h)} ${f(p[i + 1][0])},${f(p[i + 1][1])}`
  }
  return d
}

/** True once mounted, so graphics can draw in (CSS transitions; none with Reduce Motion). */
function useDrawn() {
  const [on, set] = useState(false)
  useEffect(() => { const t = requestAnimationFrame(() => set(true)); return () => cancelAnimationFrame(t) }, [])
  return on
}

type TrendProps = {
  values: number[]; max?: number; color?: string; height?: number; label: string
  /** Text for a value under the pointer; with it the chart can be scrubbed. */
  format?: (v: number, i: number) => string
  /** Drawn downwards from the top edge (the lower half of a mirrored pair). */
  flip?: boolean
  /** A dot on the newest value. */
  dot?: boolean
  /** Hairlines at these points (say, the day a version changed). */
  marks?: { i: number; title: string }[]
  /** A dashed line across at this value (say, what a day usually comes to), named at its left end. */
  level?: { value: number; label: string }
}

/** A smooth line over a flat, light fill, newest on the right. Hover reads out a value. */
export function Trend({ values, max, color = 'var(--c-work)', height = 56, label, format, flip, dot = true, marks, level }: TrendProps) {
  const [at, setAt] = useState<number | null>(null)
  const W = 300, pad = 3
  const top = Math.max(max ?? 0, ...values, 1e-9)
  const n = values.length
  const x = (i: number) => (n < 2 ? W : (i / (n - 1)) * W)
  const yv = (v: number) => { const k = (Math.max(0, v) / top) * (height - pad * 2); return flip ? pad + k : height - pad - k }
  const pts = values.map((v, i) => [x(i), yv(v)] as [number, number])
  const line = smooth(pts)
  const base = flip ? 0 : height
  const last = n ? values[n - 1] : 0
  const move = (e: PointerEvent) => {
    if (!format || n < 2) return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setAt(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))))
  }
  return (
    <div class="trend" style={{ height }} onPointerMove={move} onPointerLeave={() => setAt(null)} role="img" aria-label={label}>
      <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        {n > 1 && <>
          <path d={`${line}L${W},${base}L0,${base}Z`} fill={color} fill-opacity="0.1" />
          <path d={line} fill="none" stroke={color} stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
        </>}
      </svg>
      {n > 1 && marks?.map((m) => <i key={m.i + m.title} class="trend-mark" style={{ left: `${(x(m.i) / W) * 100}%` }} title={m.title} />)}
      {n > 1 && level && level.value > 0 && level.value <= top && <div class="trend-level" style={{ top: `${(yv(level.value) / height) * 100}%` }}><span>{level.label}</span></div>}
      {dot && n > 1 && at === null && <i class="trend-dot" style={{ left: '100%', top: `${(yv(last) / height) * 100}%`, background: color }} />}
      {at !== null && <>
        <i class="trend-rule" style={{ left: `${(x(at) / W) * 100}%` }} />
        <i class="trend-dot" style={{ left: `${(x(at) / W) * 100}%`, top: `${(yv(values[at]) / height) * 100}%`, background: color }} />
        <span class="trend-tip num" style={{ left: `${Math.max(12, Math.min(88, (x(at) / W) * 100))}%`, ...(flip ? { bottom: 2 } : { top: 2 }) }}>{format!(values[at], at)}</span>
      </>}
    </div>
  )
}

/** Two trends sharing a centre line: one up, one down (upload over download). */
export function Mirror({ up, down, upColor = 'var(--c-alt)', downColor = 'var(--c-work)', format, height = 84 }: { up: number[]; down: number[]; upColor?: string; downColor?: string; format: (v: number) => string; height?: number }) {
  const peak = Math.max(1, ...up, ...down)
  return (
    <div class="mirror2">
      <Trend values={up} max={peak} color={upColor} height={height / 2} label="Upload history" format={(v) => `↑ ${format(v)}`} dot={false} />
      <Trend values={down} max={peak} color={downColor} height={height / 2} label="Download history" format={(v) => `↓ ${format(v)}`} flip dot={false} />
    </div>
  )
}

/** One or more concentric rings that draw in once; the outermost first. */
export function Rings({ rings, size = 72, children, label }: { rings: { value: number | null; color?: string; title?: string }[]; size?: number; children?: ComponentChildren; label: string }) {
  const drawn = useDrawn()
  const sw = Math.max(5, size / (rings.length > 1 ? 9.5 : 10.5))
  return (
    <div class="rings" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {rings.map((r, i) => {
          const rad = size / 2 - sw / 2 - 1 - i * (sw + 2.5)
          const c = 2 * Math.PI * rad
          const v = r.value == null ? 0 : Math.max(0, Math.min(1, r.value))
          const col = r.color ?? (v >= 0.9 ? 'var(--c-bad)' : v >= 0.75 ? 'var(--c-wait)' : 'var(--fg)')
          return (
            <g key={i}>
              <circle cx={size / 2} cy={size / 2} r={rad} fill="none" stroke="var(--track)" stroke-width={sw} />
              {v > 0 && <circle class="ring-arc" cx={size / 2} cy={size / 2} r={rad} fill="none" stroke={col} stroke-width={sw} stroke-linecap="round"
                stroke-dasharray={`${c} ${c}`} stroke-dashoffset={drawn ? c * (1 - v) : c} transform={`rotate(-90 ${size / 2} ${size / 2})`}>{r.title && <title>{r.title}</title>}</circle>}
            </g>
          )
        })}
      </svg>
      {children && <div class="rings-mid num">{children}</div>}
    </div>
  )
}

/** A value against a limit, with a marker for where an even pace would be now. */
export function PaceBar({ used, pace, color, mark = 'Where an even pace would be now' }: { used: number; pace?: number | null; color?: string; mark?: string }) {
  const drawn = useDrawn()
  const v = Math.max(0, Math.min(1, used))
  // Neutral ink until it matters (docs/dev/DESIGN.md: amber over 75%, red over 90%).
  const col = color ?? (v >= 0.9 ? 'var(--c-bad)' : v >= 0.75 ? 'var(--c-wait)' : 'color-mix(in srgb, var(--fg) 55%, transparent)')
  return (
    <div class="pace" aria-hidden="true">
      <i class="pace-fill" style={{ width: `${(drawn ? v : 0) * 100}%`, background: col }} />
      {pace != null && pace > 0 && pace < 1 && <i class="pace-mark" style={{ left: `${pace * 100}%` }} title={mark} />}
    </div>
  )
}

/** One cell per day, weeks as columns (Monday on top), stronger with more. Sparse data stays
 *  readable: a quiet grid with the busy days standing out. The read-out follows the pointer. */
export function DayGrid({ days, format, color = 'var(--c-work)' }: { days: { day: string; value: number }[]; format: (v: number) => string; color?: string }) {
  const [at, setAt] = useState<number | null>(null)
  if (!days.length) return null
  const date = (d: string) => new Date(`${d}T00:00:00`)
  const lead = (date(days[0].day).getDay() + 6) % 7
  const max = Math.max(1e-9, ...days.map((d) => d.value))
  const weeks = Math.ceil((lead + days.length) / 7)
  const level = (v: number) => (v <= 0 ? 0 : Math.max(1, Math.ceil((v / max) * 4)))
  const months: { col: number; name: string }[] = []
  days.forEach((d, i) => { const dt = date(d.day); if (i === 0 || dt.getDate() === 1) months.push({ col: Math.floor((lead + i) / 7), name: dt.toLocaleDateString([], { month: 'short' }) }) })
  const read = at === null ? null : `${date(days[at].day).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} · ${format(days[at].value)}`
  return (
    <div class="daygrid" style={{ '--weeks': weeks, '--cell': weeks > 30 ? '12px' : weeks > 14 ? '16px' : '22px' } as never} onPointerLeave={() => setAt(null)}>
      <div class="daygrid-months">{months.filter((m, i) => i === 0 || m.col - months[i - 1].col >= 3).map((m) => <span key={m.col + m.name} style={{ gridColumn: m.col + 1 }}>{m.name}</span>)}</div>
      <div class="daygrid-cells" role="img" aria-label="Activity per day">
        {Array.from({ length: lead }, (_, i) => <i key={`l${i}`} class="none" />)}
        {days.map((d, i) => <i key={d.day} class={`l${level(d.value)}${at === i ? ' at' : ''}`} style={{ '--c': color } as never} onPointerEnter={() => setAt(i)} />)}
      </div>
      <div class="daygrid-read num">{read ?? <span class="daygrid-key">Less<i class="l1" style={{ '--c': color } as never} /><i class="l2" style={{ '--c': color } as never} /><i class="l3" style={{ '--c': color } as never} /><i class="l4" style={{ '--c': color } as never} />More</span>}</div>
    </div>
  )
}

/** One cell per day in a single row, under a trend with the same days: the row is the time axis,
 *  and a busy day stands out even when the rest are empty. */
export function DayStrip({ days, format, color = 'var(--c-work)' }: { days: { day: string; value: number }[]; format: (v: number) => string; color?: string }) {
  if (!days.length) return null
  const date = (d: string) => new Date(`${d}T00:00:00`)
  const max = Math.max(1e-9, ...days.map((d) => d.value))
  const level = (v: number) => (v <= 0 ? 0 : Math.max(1, Math.ceil((v / max) * 4)))
  const short = (d: string) => date(d).toLocaleDateString([], { day: 'numeric', month: 'short' })
  return (
    <div class="daystrip daygrid">
      <div class="daystrip-cells" role="img" aria-label="Activity per day">
        {days.map((d) => <i key={d.day} class={`l${level(d.value)}`} style={{ '--c': color } as never} title={`${date(d.day).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} · ${format(d.value)}`} />)}
      </div>
      <div class="daystrip-x"><span>{short(days[0].day)}</span>{days.length > 20 && <span>{short(days[Math.floor(days.length / 2)].day)}</span>}<span>Today</span></div>
    </div>
  )
}

/** A ranked list where each row carries its own soft fill: no separate bars to read across. */
export function RankRows({ items, color = 'var(--c-work)', max }: { items: { key: string; label: ComponentChildren; value: number; text: string; title?: string; note?: string }[]; color?: string; max?: number }) {
  const drawn = useDrawn()
  const m = max ?? Math.max(1e-9, ...items.map((i) => i.value))
  return (
    <div class="rank">
      {items.map((it) => (
        <div class="rank-row" key={it.key} title={it.title}>
          <i class="rank-fill" style={{ width: `${(drawn ? Math.min(1, Math.max(0, it.value) / m) : 0) * 100}%`, background: color }} />
          <span class="clip">{it.label}{it.note && <small class="rank-note clip">{it.note}</small>}</span><b class="num">{it.text}</b>
        </div>
      ))}
    </div>
  )
}

export type Stretch = { from: number; to: number; kind: 'working' | 'waiting' }

/** A week as seven day-long ribbons: when agents worked (blue) and when they waited for you
 *  (amber), hour by hour, with each day's total at the end. */
export function WeekRibbons({ days }: { days: { label: string; start: number; stretches: Stretch[]; text: string }[] }) {
  const DAY = 86_400_000
  return (
    <div class="ribbons">
      {days.map((d) => (
        <div class="ribbon-row" key={d.start}>
          <span class="ribbon-day">{d.label}</span>
          <div class="ribbon" role="img" aria-label={`${d.label}: ${d.text}`}>
            {d.stretches.map((s, i) => {
              const a = Math.max(0, (s.from - d.start) / DAY), b = Math.min(1, (s.to - d.start) / DAY)
              return b > a ? <i key={i} class={s.kind} style={{ left: `${a * 100}%`, width: `max(2px, ${(b - a) * 100}%)` }} title={`${s.kind === 'waiting' ? 'Waiting for you' : 'Working'} ${new Date(s.from).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–${new Date(s.to).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`} /> : null
            })}
          </div>
          <span class="ribbon-total num">{d.text}</span>
        </div>
      ))}
      <div class="ribbon-row ribbon-axis"><span class="ribbon-day" /><div class="ribbon-hours">{[0, 6, 12, 18, 24].map((h) => <span key={h}>{String(h % 24).padStart(2, '0')}</span>)}</div><span class="ribbon-total" /></div>
    </div>
  )
}

/** A row of dots, one per check: fine, slow, failed, or not yet. */
export function DotStrip({ cells, label }: { cells: ('ok' | 'slow' | 'bad' | null)[]; label: string }) {
  return <div class="dots" role="img" aria-label={label}>{cells.map((c, i) => <i key={i} class={c ?? ''} />)}</div>
}

/** A grid of dots standing for a whole (say, a 200k-token window at 1k a dot), the first ones
 *  coloured by part, the rest empty: how much is taken, countably. */
export function Waffle({ parts, total, dots = 200, label }: { parts: { label: string; value: number; color: string }[]; total: number; dots?: number; label: string }) {
  const per = total / dots
  const cells: (string | null)[] = []
  for (const p of parts) for (let i = 0, n = p.value > 0 ? Math.max(1, Math.round(p.value / per)) : 0; i < n && cells.length < dots; i++) cells.push(p.color)
  while (cells.length < dots) cells.push(null)
  return <div class="waffle" role="img" aria-label={label}>{cells.map((c, i) => <i key={i} style={c ? { background: c } : undefined} />)}</div>
}

/** A battery that fills to its charge, with a bolt while charging. */
export function BatteryGlyph({ level, charging, width = 132 }: { level: number; charging: boolean; width?: number }) {
  const drawn = useDrawn()
  const v = Math.max(0, Math.min(1, level))
  const col = v <= 0.2 && !charging ? 'var(--c-bad)' : charging ? 'var(--c-done)' : 'var(--fg)'
  const W = 132, H = 60
  return (
    <svg class="battery" width={width} height={(width / W) * H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Battery ${Math.round(v * 100)}%${charging ? ', charging' : ''}`}>
      <rect x="1.5" y="1.5" width="117" height="57" rx="15" fill="none" stroke="var(--fg)" stroke-opacity="0.28" stroke-width="3" />
      <path d="M124 21a9 9 0 0 1 0 18z" fill="var(--fg)" opacity="0.28" />
      <rect class="battery-fill" x="7" y="7" width={drawn ? Math.max(8, 106 * v) : 8} height="46" rx="10" fill={col} />
      {charging && <path d="M64 12L48 33h12l-4 15 16-21H60z" fill="var(--card)" stroke={col} stroke-width="1.5" stroke-linejoin="round" />}
    </svg>
  )
}

/** A small filled tile: one number, its label, and room for a tiny graphic. */
export function Tile({ label, value, unit, tone, children, title, wide }: { label: string; value?: ComponentChildren; unit?: string; tone?: string; children?: ComponentChildren; title?: string; wide?: boolean }) {
  return (
    <div class={`tile${wide ? ' wide' : ''}`} title={title}>
      <span class="tile-label">{tone && <i class="dot" style={{ background: tone }} />}{label}</span>
      {value !== undefined && <span class="tile-num num">{value}{unit && <small>{unit}</small>}</span>}
      {children}
    </div>
  )
}
