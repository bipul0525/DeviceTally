// Agents (today as lanes) and Your week (agent time vs waiting for you), from the agents' own
// changes of state on this computer (docs/dev/DESIGN.md, 2.0 → Screens). Personal, never ranked.
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import { DayBars, Empty, Lanes, Stat, StateMark, span, STATE_COLOR, type Lane, type Seg } from './ui'

export type Live = { id: string; state: 'working' | 'waiting' | 'done'; since: number; started: number; project: string; tool: string; prompt: string }
type Change = { at: number; id: string; project: string; tool: string; state: string }
type Finished = { at: number; took: number; project: string; tool: string; prompt: string }

const DAY = 86_400_000
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const toolName = (t: string) => (t === 'codex' ? 'Codex' : 'Claude Code')
const place = (project: string, tool: string) => project || toolName(tool)
const median = (v: number[]) => { if (!v.length) return 0; const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] }

/** Stretches of working and waiting per session, between `from` and `to`, from the changes. */
export function stretches(changes: Change[], live: Live[], from: number, to: number): (Seg & { id: string; project: string })[] {
  const byId = new Map<string, Change[]>()
  for (const c of changes) byId.set(c.id, [...(byId.get(c.id) ?? []), c])
  const out: (Seg & { id: string; project: string })[] = []
  for (const [id, cs] of byId) {
    cs.sort((a, b) => a.at - b.at)
    const project = place(cs.find((c) => c.project)?.project ?? '', cs.find((c) => c.tool)?.tool ?? '')
    const now = live.find((l) => l.id === id)
    cs.forEach((c, i) => {
      if (c.state !== 'working' && c.state !== 'waiting') return
      const next = cs[i + 1]
      // The last change: still in it only if the session still says so, and working for at most
      // 3 hours (a session killed without a goodbye stays "working" in its file).
      const end = next ? next.at : now && now.state === c.state ? (c.state === 'working' ? Math.min(to, c.at + 3 * 3600_000) : to) : c.at
      const a = Math.max(from, c.at), b = Math.min(to, end)
      if (b > a) out.push({ id, project, from: a, to: b, state: c.state as Seg['state'] })
    })
  }
  return out
}

function useAgents(days: number) {
  const [live, setLive] = useState<Live[]>([])
  const [changes, setChanges] = useState<Change[]>([])
  const [done, setDone] = useState<Finished[]>([])
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const load = () => {
      const t = Date.now()
      setNow(t)
      invoke<Live[]>('activity').then(setLive, () => {})
      invoke<Change[]>('agent_timeline', { since: startOfDay(t) - days * DAY }) // a day more: stretches still open at the start.then(setChanges, () => {})
      invoke<Finished[]>('agent_history').then(setDone, () => {})
    }
    load()
    const id = setInterval(() => document.visibilityState === 'visible' && load(), 5000)
    return () => clearInterval(id)
  }, [days])
  return { live, changes, done, now }
}

export function AgentsTab() {
  const { live, changes, done, now } = useAgents(1)
  const today = startOfDay(now)
  const segs = stretches(changes, live, today, now)
  const first = Math.min(...segs.map((s) => s.from), now - 3600_000)
  const from = Math.max(today, first - 15 * 60_000)
  const finished = done.filter((d) => d.at >= today)
  const names = [...new Set([...segs.map((s) => s.project), ...finished.map((f) => place(f.project, f.tool))])]
  const lanes: Lane[] = names.map((name) => ({ name, segs: segs.filter((s) => s.project === name), done: finished.filter((f) => place(f.project, f.tool) === name).map((f) => f.at) }))
  const waited = segs.filter((s) => s.state === 'waiting').reduce((n, s) => n + s.to - s.from, 0)
  const working = live.filter((l) => l.state === 'working' && now - l.since < 3 * 3600_000)
  const waiting = live.filter((l) => l.state === 'waiting' && now - l.since < DAY)
  const longest = finished.reduce<Finished | null>((m, f) => (!m || f.took > m.took ? f : m), null)
  const waitsBy = new Map<string, number>()
  for (const s of segs) if (s.state === 'waiting') waitsBy.set(s.project, (waitsBy.get(s.project) ?? 0) + 1)
  const mostWaits = [...waitsBy].sort((a, b) => b[1] - a[1])[0]
  return (
    <div class="page">
      <div class="page-head"><h1>Agents</h1></div>
      <div class="stat-row">
        <Stat value={working.length} label="Working" tone={STATE_COLOR.working} />
        <Stat value={waiting.length} label="Needs you" tone={STATE_COLOR.waiting} />
        <Stat value={finished.length} label="Done today" tone={STATE_COLOR.done} />
        <Stat value={waited ? span(waited) : '0'} label="You waited" title="Time agents spent waiting for your answer today" />
      </div>
      {(waiting.length > 0 || working.length > 0) && (
        <section class="card2"><h2>Now</h2>
          {[...waiting, ...working].map((l) => (
            <div class="agent-row" key={l.id}><StateMark state={l.state} />
              <span class="what"><b>{place(l.project, l.tool)}</b>{l.prompt && <small>“{l.prompt}”</small>}</span>
              <span class="t num">{span(now - (l.state === 'working' && l.started ? l.started : l.since))}</span></div>
          ))}
        </section>
      )}
      <section class="card2"><h2>Today<span class="spacer" /><span class="legend"><span><i class="dot" style={{ background: STATE_COLOR.working }} />Working</span><span><i class="dot" style={{ background: STATE_COLOR.waiting }} />Waiting for you</span><span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><StateMark state="done" size={9} />Done</span></span></h2>
        {lanes.length ? <Lanes lanes={lanes} from={from} to={now} /> : <Empty><StateMark state="idle" size={22} />No agent ran today yet.</Empty>}
      </section>
      {(longest || mostWaits) && (
        <div class="grid2">
          {longest && longest.took > 0 && <section class="card2"><h2>Longest task</h2><Stat value={span(longest.took)} label={place(longest.project, longest.tool)} title={longest.prompt} /></section>}
          {mostWaits && <section class="card2"><h2>Most waits</h2><Stat value={mostWaits[1]} label={mostWaits[0]} title="Times an agent stopped to ask you, today" /></section>}
        </div>
      )}
      {finished.length > 0 && (
        <details class="card2"><summary>Finished today · {finished.length}</summary>
          {finished.map((f, i) => (
            <div class="agent-row" key={i}><StateMark state="done" />
              <span class="what"><b>{place(f.project, f.tool)}</b>{f.prompt && <small>“{f.prompt}”</small>}</span>
              <span class="t num">{new Date(f.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{f.took > 0 && ` · ${span(f.took)}`}</span></div>
          ))}
        </details>
      )}
    </div>
  )
}

/** Union length of stretches (time when at least one agent was in them). */
function union(segs: Seg[]) {
  const s = [...segs].sort((a, b) => a.from - b.from)
  let total = 0, end = -Infinity, start = 0
  for (const x of s) {
    if (x.from > end) { if (end > start) total += end - start; start = x.from; end = x.to } else end = Math.max(end, x.to)
  }
  if (end > start) total += end - start
  return total
}

export function WeekTab({ cost }: { cost: number | null }) {
  const { live, changes, done, now } = useAgents(7)
  const n0 = new Date(now); const from = new Date(n0.getFullYear(), n0.getMonth(), n0.getDate() - 6).getTime()
  const segs = stretches(changes, live, from, now)
  const work = segs.filter((s) => s.state === 'working'), wait = segs.filter((s) => s.state === 'waiting')
  const sum = (v: Seg[]) => v.reduce((n, s) => n + s.to - s.from, 0)
  const finished = done.filter((d) => d.at >= from)
  const days = [...Array(7).keys()].map((i) => {
    // Calendar days (a day with a clock change is 23 or 25 hours).
    const d0 = new Date(from); const a = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i).getTime(), b = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i + 1).getTime()
    const clip = (v: Seg[]) => v.reduce((n, s) => n + Math.max(0, Math.min(b, s.to) - Math.max(a, s.from)), 0)
    return { label: new Date(a).toLocaleDateString([], { weekday: 'short' }), a: clip(work), b: clip(wait) }
  })
  const parallel = union(work) ? sum(work) / union(work) : 0
  if (!segs.length && !finished.length) {
    return <div class="page"><div class="page-head"><h1>Your week</h1></div><Empty><StateMark state="idle" size={22} />Your week fills in as your agents work.</Empty></div>
  }
  return (
    <div class="page">
      <div class="page-head"><h1>Your week</h1></div>
      <div class="stat-row">
        <Stat value={span(sum(work))} label="Agents worked" tone={STATE_COLOR.working} title="All agents' working time added up" />
        <Stat value={span(sum(wait))} label="Waiting for you" tone={STATE_COLOR.waiting} />
        <Stat value={wait.length ? span(median(wait.map((s) => s.to - s.from))) : '–'} label="Median reply" title="How long an agent usually waited for your answer" />
        <Stat value={parallel ? parallel.toFixed(1) : '–'} label="Agents at once" title="On average, while any agent was working" />
        <Stat value={finished.length} label="Tasks done" tone={STATE_COLOR.done} />
        <Stat value={cost != null && finished.length ? `$${(cost / finished.length).toFixed(2)}` : '–'} label="Per task" title="This week's API-equivalent cost on this computer, divided by tasks done" />
      </div>
      <section class="card2"><h2>Agent hours and waiting for you, per day</h2>
        <DayBars days={days} a={['Agents working', STATE_COLOR.working]} b={['Waiting for you', STATE_COLOR.waiting]} />
      </section>
      {finished.length > 0 && (
        <section class="card2"><h2>Median task</h2><Stat value={span(median(finished.filter((f) => f.took > 0).map((f) => f.took)) || 0)} label={`${finished.length} tasks this week`} /></section>
      )}
    </div>
  )
}
