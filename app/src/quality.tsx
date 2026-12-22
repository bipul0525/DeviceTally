// Quality: signals of how the models have been doing in your own sessions, day by day, with the
// days the Claude Code version changed (docs/dev/DESIGN.md, 2.2). Counted on this computer from
// its transcripts by the tracker; signals, not proof.
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import { Card, Chip, Empty, INK_BAR, StateMark, short } from './ui'
import { Trend } from './charts'
import { modelName } from './brands'

type Row = { day: string; model: string; sessions: number; turns: number; prompts: number; tool_calls: number; tool_errors: number; reads: number; edits: number; interrupts: number; compactions: number; out_tokens: number }
type Drift = { days: number; partial: boolean; models: string[]; series: Row[]; versions: { version: string; first_day: string }[] }

const METRICS: { key: string; label: string; hint: string; of: (r: Row) => [number, number]; show: (v: number) => string }[] = [
  { key: 'err', label: 'Tool errors', hint: 'Share of tool calls that failed', of: (r) => [r.tool_errors * 100, r.tool_calls], show: (v) => `${v.toFixed(1)}%` },
  { key: 'rpe', label: 'Reads per edit', hint: 'How much it reads before it changes a file', of: (r) => [r.reads, r.edits], show: (v) => v.toFixed(1) },
  { key: 'int', label: 'Interrupts per 100 prompts', hint: 'How often you stopped it', of: (r) => [r.interrupts * 100, r.prompts], show: (v) => v.toFixed(0) },
  { key: 'tpp', label: 'Tool calls per prompt', hint: 'How much work one prompt sets off', of: (r) => [r.tool_calls, r.prompts], show: (v) => v.toFixed(1) },
  { key: 'out', label: 'Output per reply', hint: 'Output tokens per reply', of: (r) => [r.out_tokens, r.turns], show: (v) => `${short(v)} tokens` },
  { key: 'cmp', label: 'Compactions per 100 replies', hint: 'How often the conversation had to be squeezed to fit', of: (r) => [r.compactions * 100, r.turns], show: (v) => v.toFixed(1) },
]
const dayText = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })

export function QualityTab() {
  const [d, setD] = useState<Drift | null>(null)
  const [err, setErr] = useState('')
  const [days, setDays] = useState(30)
  const [model, setModel] = useState('')
  useEffect(() => { setD(null); setErr(''); invoke<Drift>('quality_drift', { days }).then(setD, (e) => setErr(String(e))) }, [days])
  const head = (
    <div class="page-head" data-tauri-drag-region><h1>Quality</h1>
      {d && d.models.length > 1 && <select aria-label="Model" value={model} onChange={(e) => setModel(e.currentTarget.value)}><option value="">All models</option>{d.models.map((m) => <option key={m} value={m}>{modelName(m)}</option>)}</select>}
      <select aria-label="Days" value={days} onChange={(e) => setDays(Number(e.currentTarget.value))}>{[30, 60, 90].map((n) => <option key={n} value={n}>{n} days</option>)}</select>
    </div>
  )
  if (err) return <div class="page">{head}<Card><Empty>{err}</Empty></Card></div>
  if (!d) return <div class="page">{head}<div class="skel" style={{ height: 120, borderRadius: 12 }} /><span class="stat-label">Reading your sessions…</span></div>
  const rows = d.series.filter((r) => !model || r.model === model)
  const dayList = [...new Set(rows.map((r) => r.day))].sort()
  if (dayList.length < 3) return <div class="page">{head}<Card><Empty><StateMark state="idle" size={24} />This fills in after a few days of sessions.</Empty></Card></div>
  // Per day, each metric as a ratio of sums; a day without the denominator has no point.
  const series = METRICS.map((m) => {
    const pts: { day: string; v: number }[] = []
    for (const day of dayList) {
      let a = 0, b = 0
      for (const r of rows) if (r.day === day) { const [x, y] = m.of(r); a += x; b += y }
      if (b > 0) pts.push({ day, v: a / b })
    }
    const total = (from: number, to: number) => { let a = 0, b = 0; for (const r of rows) { const i = dayList.indexOf(r.day); if (i >= from && i < to) { const [x, y] = m.of(r); a += x; b += y } } return b > 0 ? a / b : null }
    const n = dayList.length
    return { m, pts, recent: total(Math.max(0, n - 7), n), before: total(Math.max(0, n - 21), Math.max(0, n - 7)) } // the 14 days before, as `devicetally drift` says
  })
  const moved = series.filter((s) => s.recent != null && s.before != null && s.before > 0).map((s) => ({ s, change: (s.recent! - s.before!) / s.before! })).sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0]
  const versionDays = d.versions.slice(1) // the first one is just where the window starts
  return (
    <div class="page">
      {head}
      <Card label="Signals from your own sessions, not proof" take={moved && Math.abs(moved.change) >= 0.15 ? `${moved.s.m.label} moved most: ${moved.s.m.show(moved.s.recent!)} this week, ${moved.s.m.show(moved.s.before!)} the two weeks before` : 'Nothing moved much this week'}
        right={<span class="stat-label" title="Counted on this computer from Claude Code's transcripts. Nothing on this screen is uploaded.">On this computer only</span>}>
        {versionDays.length > 0 && <div class="legend"><span>Claude Code changed version:</span>{versionDays.slice(-6).map((v) => <Chip key={v.version} title={`First seen ${dayText(v.first_day)}`}>{v.version} · {new Date(`${v.first_day}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' })}</Chip>)}</div>}
        {d.partial && <span class="stat-label">Only the newest sessions were read this time; the rest follow.</span>}
      </Card>
      <div class="grid">
        {series.map(({ m, pts, recent, before }) => {
          const change = recent != null && before != null && before > 0 ? Math.round(((recent - before) / before) * 100) : null
          return (
            <Card key={m.key} span={4} label={<span title={m.hint}>{m.label}</span>} take={recent != null ? m.show(recent) : '–'}
              right={change !== null && change !== 0 ? <span class="stat-label num" title={`${m.show(before!)} in the two weeks before`}>{change > 0 ? '↑' : '↓'} {Math.abs(change)}%</span> : undefined}>
              {pts.length > 1
                ? <Trend values={pts.map((p) => p.v)} height={64} color={INK_BAR} label={`${m.label} per day`} format={(v, i) => `${dayText(pts[i].day)} · ${m.show(v)}`}
                    marks={versionDays.map((v) => ({ i: pts.findIndex((p) => p.day >= v.first_day), title: `Claude Code ${v.version}` })).filter((x) => x.i > 0)} />
                : <span class="stat-label">Not enough days yet</span>}
            </Card>
          )
        })}
      </div>
    </div>
  )
}
