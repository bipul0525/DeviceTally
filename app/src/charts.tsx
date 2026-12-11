// Chart kit (docs/dev/DESIGN.md, "DeviceTally 2.2"): the same few graphics on every panel and
// screen. Smooth lines with a fading fill, a read-out where the pointer is, rings that draw in
// once, bars with round tops. Plain SVG and HTML; no chart library.
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

let uid = 0
const useId = () => useRef(`c${++uid}`).current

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
}

/** A smooth line with a fill that fades out, newest on the right. Hover reads out a value. */
export function Trend({ values, max, color = 'var(--c-work)', height = 56, label, format, flip, dot = true }: TrendProps) {
  const id = useId()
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
        <defs><linearGradient id={id} x1="0" y1={flip ? '1' : '0'} x2="0" y2={flip ? '0' : '1'}>
          <stop offset="0" stop-color={color} stop-opacity="0.32" /><stop offset="1" stop-color={color} stop-opacity="0" />
        </linearGradient></defs>
        {n > 1 && <>
          <path d={`${line}L${W},${base}L0,${base}Z`} fill={`url(#${id})`} />
          <path d={line} fill="none" stroke={color} stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
        </>}
      </svg>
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
export function PaceBar({ used, pace, color }: { used: number; pace?: number | null; color?: string }) {
  const drawn = useDrawn()
  const v = Math.max(0, Math.min(1, used))
  const col = color ?? (v >= 0.9 ? 'var(--c-bad)' : v >= 0.75 ? 'var(--c-wait)' : 'var(--c-work)')
  return (
    <div class="pace" aria-hidden="true">
      <i class="pace-fill" style={{ width: `${(drawn ? v : 0) * 100}%`, background: col }} />
      {pace != null && pace > 0 && pace < 1 && <i class="pace-mark" style={{ left: `${pace * 100}%` }} title="Where an even pace would be now" />}
    </div>
  )
}

export type Column = { key: string; label?: string; title: string; parts: { value: number; color?: string }[]; strong?: boolean }

/** Columns with round tops; hovering one dims the rest and shows its read-out. */
export function Columns({ items, height = 150, format, avg }: { items: Column[]; height?: number; format: (v: number) => string; avg?: boolean }) {
  const drawn = useDrawn()
  const [at, setAt] = useState<number | null>(null)
  const totals = items.map((c) => c.parts.reduce((n, p) => n + p.value, 0))
  const max = Math.max(1e-9, ...totals)
  const mean = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : 0
  const every = Math.max(1, Math.ceil(items.length / 8))
  return (
    <div class="cols2" onPointerLeave={() => setAt(null)}>
      <div class="cols2-plot" style={{ height }}>
        <span class="cols2-max num">{format(max)}</span>
        {avg && mean > 0 && <i class="cols2-avg" style={{ bottom: `${(mean / max) * 100}%` }} title={`Average ${format(mean)}`} />}
        {items.map((c, i) => (
          <div key={c.key} class={`col2${at !== null && at !== i ? ' dim' : ''}${c.strong ? ' strong' : ''}`} onPointerEnter={() => setAt(i)} title={c.title}>
            <div class="col2-stack" style={{ height: `${(drawn ? totals[i] / max : 0) * 100}%` }}>
              {[...c.parts].reverse().filter((p) => p.value > 0).map((p, k) => <i key={k} style={{ flex: p.value, background: p.color ?? 'var(--c-work)' }} />)}
            </div>
          </div>
        ))}
        {at !== null && <span class="cols2-tip num" style={{ left: `${Math.max(10, Math.min(90, ((at + 0.5) / items.length) * 100))}%` }}>{items[at].title}</span>}
      </div>
      <div class="cols2-x">{items.map((c, i) => <span key={c.key}>{i % every === 0 ? c.label : ''}</span>)}</div>
    </div>
  )
}

/** A row of dots, one per check: fine, slow, failed, or not yet. */
export function DotStrip({ cells, label }: { cells: ('ok' | 'slow' | 'bad' | null)[]; label: string }) {
  return <div class="dots" role="img" aria-label={label}>{cells.map((c, i) => <i key={i} class={c ?? ''} />)}</div>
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
