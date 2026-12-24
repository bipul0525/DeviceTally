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

/** The DeviceTally mark: Tally the sheep (white wool, dark face, amber ear tag) on its blue tile. */
export const Logo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="100 100 824 824" aria-hidden="true" class="logo">
    <defs><linearGradient id="dt-plate" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A7CD2" /><stop offset="1" stop-color="#2C4F98" /></linearGradient></defs>
    <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#dt-plate)" />
    <g transform="translate(20.5 32) scale(.96)">
      <g fill="#fff"><circle cx="512" cy="338" r="104" /><circle cx="624" cy="376" r="94" /><circle cx="696" cy="470" r="90" /><circle cx="668" cy="584" r="96" /><circle cx="566" cy="656" r="98" /><circle cx="458" cy="656" r="98" /><circle cx="356" cy="584" r="96" /><circle cx="328" cy="470" r="90" /><circle cx="400" cy="376" r="94" /><circle cx="512" cy="506" r="196" /></g>
      <g fill="#1D1D1F" stroke="#1D1D1F" stroke-width="10" stroke-linejoin="round"><path d="M424 458C370 440 304 478 285 548Q281 566 299 566C348 564 394 544 424 508z" /><path d="M600 458C654 440 720 478 739 548Q743 566 725 566C676 564 630 544 600 508z" /></g>
      <path d="M388 506C388 428 442 380 512 380S636 428 636 506C636 610 584 692 512 692S388 610 388 506z" fill="#1D1D1F" />
      <g fill="#fff"><circle cx="452" cy="400" r="60" /><circle cx="512" cy="378" r="66" /><circle cx="572" cy="400" r="60" /><ellipse cx="465" cy="520" rx="21" ry="27" /><ellipse cx="559" cy="520" rx="21" ry="27" /></g>
      <rect x="672" y="532" width="50" height="66" rx="17" fill="#E9A531" transform="rotate(14 697 565)" />
    </g>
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
  const col = tone ?? (v >= 0.9 ? 'var(--c-bad)' : v >= 0.75 ? 'var(--c-wait)' : INK_BAR)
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

/** The shape of an agent's state, never colour alone: ring (working), ! (needs you), check (done), the sheep (idle). */
export function StateMark({ state, size = 13 }: { state: string; size?: number }) {
  const col = STATE_COLOR[state] ?? 'var(--faint)'
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-label={state === 'waiting' ? 'Needs you' : state === 'working' ? 'Working' : state === 'done' ? 'Done' : 'Idle'} role="img" class="state-mark">
      {state === 'waiting' ? <><circle cx="6" cy="6" r="6" fill={col} /><path d="M6 2.8v4M6 8.7v.4" stroke="var(--card)" stroke-width="1.7" stroke-linecap="round" /></>
        : state === 'done' ? <path d="M1.6 6.6l3 3L10.6 3" fill="none" stroke={col} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        : state === 'working' ? <><circle cx="6" cy="6" r="4.6" fill="none" stroke={col} stroke-opacity=".28" stroke-width="2" /><path d="M6 1.4a4.6 4.6 0 0 1 4.6 4.6" fill="none" stroke={col} stroke-width="2" stroke-linecap="round" /></>
        : <g transform="translate(-.3 -.1) scale(.2818)" fill={col}><rect x="18.5" y="27" width="4.6" height="11.5" rx="2.3" /><rect x="30.5" y="27" width="4.6" height="11.5" rx="2.3" /><path d="M17.5 26.5a6.2 6.2 0 0 1-2.5-10.5 6.8 6.8 0 0 1 9.5-6.5 7.2 7.2 0 0 1 11.5 2 6.3 6.3 0 0 1 3 10.5 6 6 0 0 1-5.5 5z" fill="none" stroke={col} stroke-width="3.4" stroke-linejoin="round" /><path d="M4.5 20.5C4.5 16 7.2 13.5 10.5 13.5S16.5 16 16.5 20.5C16.5 26 14 30 10.5 30S4.5 26 4.5 20.5z" /><path d="M6.5 16C4.5 14.5 2 15 .8 17C2.5 18.5 5 18.5 6.5 17.5zM14.5 16C16.5 14.5 19 15 20.2 17C18.5 18.5 16 18.5 14.5 17.5z" /></g>}
    </svg>
  )
}

export type Seg = { from: number; to: number; state: 'working' | 'waiting' }
export type Lane = { name: string; segs: Seg[]; done: number[] }

/** Today as lanes, one per project: working (blue), waiting for you (amber, taller), done (check). */
/** Stretches of one state joined into the spans a person sees: overlapping ones (agents in
 *  parallel) and ones less than `gap` apart (a pause to read, a quick reply) become one. */
export function merge<T extends { from: number; to: number }>(segs: T[], gap = 0): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  for (const x of [...segs].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1]
    if (last && x.from <= last.to + gap) last.to = Math.max(last.to, x.to); else out.push({ from: x.from, to: x.to })
  }
  return out
}
/** Pauses shorter than this don't split a stretch of work on a chart. */
export const PAUSE = 10 * 60_000
const hour = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric' })

/** One row per project for a day: when its agents worked (pauses under 10 minutes joined), the
 *  waits for you of a minute or more in amber, and at the end of the row what it comes to. The
 *  rows come busiest first. Replaces a lane of every short stretch and a check per finished task,
 *  which read as noise (owner, 24 Dec 2026). */
export function Lanes({ lanes, from, to }: { lanes: Lane[]; from: number; to: number }) {
  const W = 1000, rowH = 22
  const x = (t: number) => ((Math.max(from, Math.min(to, t)) - from) / (to - from)) * W
  const step = 3600_000 * Math.max(1, Math.ceil((to - from) / 3600_000 / 7))
  // On local clock hours (time zones like +05:30 are not on epoch hours).
  const ticks: number[] = []
  const first = new Date(from); first.setMinutes(0, 0, 0)
  for (let t = first.getTime() + 3600_000; t <= to - step / 2; t += step) if (t >= from) ticks.push(t)
  const rows = lanes.map((l) => {
    const work = l.segs.filter((s) => s.state === 'working'), wait = l.segs.filter((s) => s.state === 'waiting')
    const worked = work.reduce((n, s) => n + s.to - s.from, 0), waited = wait.reduce((n, s) => n + s.to - s.from, 0)
    const blocks = merge(work, PAUSE).map((b) => ({ ...b, done: l.done.filter((t) => t >= b.from - 60_000 && t <= b.to + 2 * 60_000).length, worked: work.reduce((n, s) => n + Math.max(0, Math.min(b.to, s.to) - Math.max(b.from, s.from)), 0) }))
    return { ...l, worked, waited, blocks, waits: merge(wait).filter((w) => w.to - w.from >= 60_000) }
  }).sort((a, b) => b.worked - a.worked)
  return (
    <div class="lanes">
      {rows.map((l) => (
        <div class="lane" key={l.name}>
          <span class="lane-name" title={l.name}>{l.name}</span>
          <svg viewBox={`0 0 ${W} ${rowH}`} preserveAspectRatio="none" class="lane-svg" role="img" aria-label={`${l.name}: worked ${span(l.worked)}, ${l.done.length} done`}>
            <rect x="0" y={rowH / 2 - 0.5} width={W} height="1" fill="var(--track)" />
            {l.blocks.map((b, i) => (
              <rect key={i} x={x(b.from)} y={5} width={Math.max(4, x(b.to) - x(b.from))} height={rowH - 10} rx="4" fill={STATE_COLOR.working}>
                <title>{`${hm(b.from)}–${hm(b.to)} · worked ${span(b.worked)}${b.done ? ` · ${b.done} done` : ''}`}</title>
              </rect>
            ))}
            {l.waits.map((w, i) => (
              <rect key={`w${i}`} x={x(w.from)} y={3} width={Math.max(4, x(w.to) - x(w.from))} height={rowH - 6} rx="4" fill={STATE_COLOR.waiting}>
                <title>{`Waited for you ${hm(w.from)}–${hm(w.to)} · ${span(w.to - w.from)}`}</title>
              </rect>
            ))}
          </svg>
          <span class="lane-sum num" title={l.waited ? `Waited for you ${span(l.waited)}` : undefined}>{span(l.worked)}{l.done.length > 0 && <><StateMark state="done" size={10} />{l.done.length}</>}</span>
        </div>
      ))}
      <div class="lane lane-axis"><span class="lane-name" /><div class="axis">{ticks.map((t) => <span key={t} style={{ left: `${(x(t) / W) * 100}%` }}>{hour(t)}</span>)}<span class="now">now</span></div><span /></div>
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
      <div class="legend">{shown.map((p) => <span key={p.label}><i class="dot" style={{ background: p.color }} />{p.label}&nbsp;<b class="num">{value ? value(p.value) : p.value / total < 0.005 ? '<1%' : `${Math.round((p.value / total) * 100)}%`}</b></span>)}</div>
    </div>
  )
}

/** A thin bar: one value of a whole, or several segments with gaps. */
export function Meter({ parts, max, title }: { parts: { value: number; color?: string }[]; max: number; title?: string }) {
  return <div class="meter" title={title} aria-hidden="true">{parts.filter((p) => p.value > 0).map((p, i) => <i key={i} style={{ width: `${Math.min(100, (p.value / (max || 1)) * 100)}%`, background: p.color ?? 'var(--c-work)' }} />)}</div>
}

/** 24 hours of check-ins, oldest first: a filled cell per hour the computer reported. */
export function Strip({ cells }: { cells: boolean[] }) {
  return <span class="strip" role="img" aria-label={`${cells.filter(Boolean).length} of ${cells.length} hours reported`}>{cells.map((c, i) => <i key={i} class={c ? 'on' : ''} />)}</span>
}

/** An empty screen: one shape and one line. */
export const Empty = ({ children }: { children: ComponentChildren }) => <div class="empty">{children}</div>

/** When "today" began for someone at work now: at midnight, or, before five in the morning, at five
 *  the day before (a late evening isn't over at midnight). */
export const late = (now: number) => new Date(now).getHours() < 5
export const dayStart = (now: number) => { const d = new Date(now); if (late(now)) { d.setDate(d.getDate() - 1); d.setHours(5, 0, 0, 0) } else d.setHours(0, 0, 0, 0); return d.getTime() }

export const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0 }
/** What a day usually comes to: the middle one of the days with any usage in the last 30 (`daily`,
 *  oldest first, ending today), today left out (it isn't over). Nothing is said on fewer than three
 *  such days. The same number in the window and in the menu-bar panel. */
export const usualOf = (daily: { tokens: number }[]) => { const on = daily.slice(-30, -1).map((d) => d.tokens).filter((t) => t > 0); return on.length >= 3 ? median(on) : 0 }
/** Today against a usual day, in words. */
export const againstUsual = (today: number, usual: number) => {
  const ratio = usual ? today / usual : 0
  return ratio >= 1.15 ? `${ratio >= 9.5 ? Math.round(ratio) : ratio.toFixed(1).replace(/\.0$/, '')}× a usual day` : ratio >= 0.85 ? 'About a usual day' : `${Math.round(ratio * 100)}% of a usual day so far`
}
/** The change against the period before, when that says something: with next to nothing before
 *  (the first weeks of use) it came out as "↑ 33221%". Null then. */
export const changeFrom = (now: number, before: number) => (before > 0 && now / before <= 10 ? Math.round(((now - before) / before) * 100) : null)
