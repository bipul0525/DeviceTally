// Agents (now, and today as lanes) and Your week (agent time vs waiting for you), from the agents'
// own changes of state and transcripts on this computer (docs/dev/DESIGN.md, 2.1). What an agent is
// doing (its tool, files, skills) is read here and shown here only; it is never uploaded.
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import { Card, Chip, Empty, dayStart, Lanes, late, merge, Meter, inkRamp, INK_BAR, PAUSE, Share, Stat, StateMark, short, span, STATE_COLOR, type Lane, type Seg } from './ui'
import { RankRows, WeekRibbons } from './charts'
import { Interruptions } from './permissions'
import { modelName } from './brands'

export type Live = { id: string; state: 'working' | 'waiting' | 'done'; since: number; started: number; project: string; tool: string; prompt: string; app?: string; cwd?: string; seen?: boolean; ended?: boolean }
type Change = { at: number; id: string; project: string; tool: string; state: string }
type Receipt = { tool_calls: number; files: number; lines_added: number; lines_removed: number; cost_usd: number; uncommitted: number | null; tests?: string; edits_after?: number; said?: string }
export type Finished = { id?: string; at: number; took: number; project: string; tool: string; prompt: string; receipt?: Receipt | null }
export type Detail = {
  model?: string; title?: string; context_tokens?: number; tool_calls?: number; compactions?: number
  tools?: { name: string; count: number }[]; files?: { path: string; edits: number }[]; skills?: string[]
  subagents?: { type: string; description: string; count: number }[]; mcp?: { server: string; count: number }[]
  todos?: { done: number; doing: number; todo: number; current?: string }; last?: { tool: string; what: string; at: number }
  lines_added?: number; lines_removed?: number; cost_usd?: number; instructions?: string[]
  stuck?: { reason: 'same_failure' | 'loop' | 'silent'; since: number; what: string; count: number }
  conflicts?: { path: string; with: string; with_id: string }[]
  proof?: { tests: 'passed' | 'stale' | 'failed' | 'none'; command: string; edits_after: number; test_files_edited: number }
  said?: string
}

const DAY = 86_400_000
const toolName = (t: string) => (t === 'codex' ? 'Codex' : 'Claude Code')
const place = (project: string, tool: string) => project || toolName(tool)
const median = (v: number[]) => { if (!v.length) return 0; const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] }
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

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
      invoke<Change[]>('agent_timeline', { since: dayStart(t) - days * DAY }).then(setChanges, () => {}) // a day more: stretches still open at the start
      invoke<Finished[]>('agent_history').then(setDone, () => {})
    }
    load()
    const id = setInterval(() => document.visibilityState === 'visible' && load(), 5000)
    return () => clearInterval(id)
  }, [days])
  return { live, changes, done, now }
}

/** What each running agent is doing, from its transcript (every 6 s while any runs and this is shown). */
function useDetail(active: boolean) {
  const [d, setD] = useState<Record<string, Detail>>({})
  useEffect(() => {
    if (!active) return
    const load = () => document.visibilityState === 'visible' && invoke<Record<string, Detail>>('agent_detail').then(setD, () => {})
    load()
    const id = setInterval(load, 6000)
    return () => clearInterval(id)
  }, [active])
  return d
}

/** A finished task's receipt in a few words: "12 files · +340 −82 · $1.92 · 3 not committed". */
export const receiptText = (r?: Receipt | null) => !r ? '' : [
  r.files ? `${r.files} ${r.files === 1 ? 'file' : 'files'}` : '',
  r.lines_added || r.lines_removed ? `+${r.lines_added} −${r.lines_removed}` : '',
  r.cost_usd >= 0.01 ? `$${r.cost_usd.toFixed(2)}` : '',
  r.uncommitted ? `${r.uncommitted} not committed` : '',
  proofText(r),
].filter(Boolean).join(' · ')

/** What the tests say about a "done": passed, failed, or run before later edits. */
export const proofText = (r?: Receipt | null) => !r ? '' : r.tests === 'passed' ? 'tests passed' : r.tests === 'failed' ? 'tests failed' : r.tests === 'stale' ? `tests ran before ${Math.max(1, r.edits_after ?? 1)} more ${r.edits_after === 1 ? 'edit' : 'edits'}` : ''

/** A finished task that edited files. One that only answered has a receipt that says no files; one
 *  with no receipt (Codex, or a transcript that was never read) is not known either way. */
const changed = (f: Finished) => (f.receipt?.files ?? 0) > 0
const unread = (f: Finished) => !f.receipt
/** One whose tests failed, or ran before later edits: worth a look before trusting "done". Until you
 *  have looked (`checked`), or a later task in the same project had its tests pass. */
export const toCheck = (f: Finished, all: Finished[], checked: string[]) => changed(f) && (f.receipt?.tests === 'failed' || f.receipt?.tests === 'stale')
  && !checked.includes(keyOf(f)) && !all.some((g) => g.at > f.at && g.project === f.project && g.receipt?.tests === 'passed')
const keyOf = (f: Finished) => `${f.id ?? ''}-${f.at}`
/** The finished tasks you have looked at, kept on this computer; the window and the panel share them. */
export function useChecked(): [string[], (f: Finished) => void] {
  const read = () => { try { const v = JSON.parse(localStorage.getItem('dt-checked') ?? '[]'); return Array.isArray(v) ? v as string[] : [] } catch { return [] } }
  const [list, set] = useState(read)
  useEffect(() => {
    const on = (e: StorageEvent) => e.key === 'dt-checked' && set(read())
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  }, [])
  return [list, (f) => { const n = [...read(), keyOf(f)].slice(-300); set(n); try { localStorage.setItem('dt-checked', JSON.stringify(n)) } catch { /* until the window closes */ } }]
}
/** The tests' word on a finished task, as a badge. */
const Proof = ({ r, settled }: { r?: Receipt | null; settled?: boolean }) => (
  r?.tests === 'passed' ? <Chip color="var(--c-done)">Tests passed</Chip>
    : r?.tests === 'failed' ? <Chip color={settled ? undefined : 'var(--c-bad)'} title={settled ? 'Looked at, or later tests in this project passed' : undefined}>Tests failed</Chip>
      : r?.tests === 'stale' ? <Chip color={settled ? undefined : 'var(--c-wait)'} title={settled ? 'Looked at, or later tests in this project passed' : 'The tests ran, and files were edited after that'}>Tests ran before {Math.max(1, r.edits_after ?? 1)} more {r.edits_after === 1 ? 'edit' : 'edits'}</Chip>
        : <Chip title="No test command ran in this task">No tests run</Chip>
)
/** What the finished tasks come to, in one line: how many changed files, and how far the tests vouch for them. */
export const doneLine = (list: Finished[], check: number) => {
  const work = list.filter(changed), passed = work.filter((f) => f.receipt?.tests === 'passed').length
  // Without a receipt nothing is known about a task: it is counted apart, never as "no files changed".
  const blind = list.filter(unread).length
  if (!work.length) return !list.length ? '' : blind === list.length ? `${list.length} finished` : `${list.length} finished, no files changed${blind ? ` in ${list.length - blind}` : ''}`
  return `${work.length} ${work.length === 1 ? 'task' : 'tasks'} changed files${check ? ` · ${check} to check` : passed === work.length ? ' · tests passed on all' : passed ? ` · tests passed on ${passed}` : ' · no tests run'}${blind ? ` · ${blind} without a receipt` : ''}`
}

/** What got done, with its proof: the tasks that changed files first (the ones to check on top),
 *  each with what the tests say; the ones that only answered are folded under them. */
function DoneList({ list, live, label, day }: { list: Finished[]; live: Live[]; label: string; day?: boolean }) {
  const [all, setAll] = useState(false)
  const [checked, check] = useChecked()
  if (!list.length) return null
  const look = (f: Finished) => toCheck(f, list, checked)
  // Shown as work: the ones that changed files, and the ones nothing is known about (Codex).
  const work = list.filter((f) => changed(f) || unread(f)).sort((a, b) => Number(look(b)) - Number(look(a)) || b.at - a.at)
  const talk = list.filter((f) => !changed(f) && !unread(f))
  const at = (f: Finished) => (day ? `${new Date(f.at).toLocaleDateString([], { weekday: 'short' })} ${clock(f.at)}` : clock(f.at))
  const some = all ? work : work.slice(0, 6)
  return (
    <Card label={label} take={doneLine(list, list.filter(look).length)}>
      {work.length > 0 && (
        <div class="rows done-rows">
          {some.map((f, i) => (
            <div class="agent-row" key={i} title={f.receipt?.said || undefined}>
              <StateMark state={look(f) ? 'waiting' : 'done'} />
              <span class="what"><b>{place(f.project, f.tool)}</b>{f.prompt && <small>{f.prompt}</small>}</span>
              <span class="t num">{f.receipt
                ? <><Proof r={f.receipt} settled={!look(f)} />{f.receipt.files} {f.receipt.files === 1 ? 'file' : 'files'}{(f.receipt.lines_added || f.receipt.lines_removed) ? ` · +${f.receipt.lines_added} −${f.receipt.lines_removed}` : ''}{f.receipt.uncommitted ? ` · ${f.receipt.uncommitted} not committed` : ''} · </>
                : <Chip title="What it changed was not read: a Codex task, or its transcript was gone before DeviceTally looked">No receipt</Chip>}{f.took > 0 && `${span(f.took)} · `}{at(f)}
                {look(f) && <span class="row-acts">{live.some((l) => l.id === f.id && !l.ended) && <Jump l={live.find((l) => l.id === f.id)!} then={() => check(f)} />}
                  <button class="btn small" title="You have looked at it: off the ones to check" onClick={() => check(f)}>Checked</button></span>}</span>
            </div>
          ))}
          {work.length > some.length && <button class="link-btn" onClick={() => setAll(true)}>{work.length - some.length} more</button>}
        </div>
      )}
      {talk.length > 0 && (
        <details class="card2 plain"><summary>No files changed · {talk.length}</summary>
          <div class="rows">
            {talk.map((f, i) => (
              <div class="agent-row" key={i} title={f.receipt?.said || undefined}><StateMark state="done" />
                <span class="what"><b>{place(f.project, f.tool)}</b>{f.prompt && <small>{f.prompt}</small>}</span>
                <span class="t num">{at(f)}{f.took > 0 && ` · ${span(f.took)}`}</span></div>
            ))}
          </div>
        </details>
      )}
    </Card>
  )
}

const STUCK = (st: NonNullable<Detail['stuck']>) => st.reason === 'same_failure' ? `${st.what} failed ${st.count} times in a row` : st.reason === 'loop' ? `${st.what} repeated ${st.count} times without a change` : 'No activity for a while'

/** Brings the session's own window to the front (its editor or terminal). */
function Jump({ l, then }: { l: Live; then?: () => void }) {
  const [err, setErr] = useState('')
  if (!navigator.userAgent.includes('Mac')) return null
  return (
    <button class="link-btn jump" title={err || 'Show the window this session runs in'} aria-label="Show the window this session runs in" onClick={() => invoke('focus_agent', { id: l.id }).then(() => { setErr(''); then?.() }, (e) => setErr(String(e)))}>
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V10M9 2h5v5M14 2L7.5 8.5" /></svg>
    </button>
  )
}

const WINDOW = (tokens: number) => (tokens > 200_000 ? 1_000_000 : 200_000)

function AgentCard({ l, d, now }: { l: Live; d?: Detail; now: number }) {
  const tools = d?.tools ?? []
  const top = tools.slice(0, 4), rest = tools.slice(4).reduce((n, t) => n + t.count, 0)
  const ctx = d?.context_tokens ?? 0
  const files = d?.files ?? []
  return (
    <section class="card agent-card">
      <div class="top">
        <StateMark state={l.state} />
        <b class="clip">{place(l.project, l.tool)}</b>
        <span class="top-right">{l.state === 'waiting' ? <Chip color="var(--c-wait)">Needs you · {span(now - l.since)}</Chip> : <span class="stat-label num">{span(now - (l.started || l.since))}</span>}<Jump l={l} /></span>
      </div>
      {d?.stuck && l.state === 'working' && <div class="notice" role="status"><span><b>Looks stuck.</b> {STUCK(d.stuck)}</span></div>}
      {d?.conflicts?.map((c) => <div class="notice" role="status" key={c.path + c.with_id}><span><b>{c.with}</b> is editing <span class="mono">{c.path}</span> too</span></div>)}
      {(d?.title || l.prompt) && <div class="prompt clip" title={l.prompt}>{d?.title || l.prompt}</div>}
      {d?.last?.tool && l.state === 'working' && <div class="doing" title="What it is doing now"><span class="mono clip"><b>{d.last.tool}</b>{d.last.what && `  ${d.last.what}`}</span></div>}
      {tools.length > 0 && <Share value={(n) => String(n)} parts={[...top.map((t, i) => ({ label: t.name, value: t.count, color: inkRamp(i) })), ...(rest ? [{ label: 'Other', value: rest, color: inkRamp(4) }] : [])]} />}
      {ctx > 0 && (
        <div class="hbar-row" title="How full the model's context window is">
          <span class="stat-label">Context</span><span class="v num">{short(ctx)} of {short(WINDOW(ctx))}</span>
          <Meter parts={[{ value: ctx, color: ctx / WINDOW(ctx) > 0.8 ? 'var(--c-wait)' : INK_BAR }]} max={WINDOW(ctx)} />
        </div>
      )}
      <div class="facts">
        {d?.model && <Chip title={d.model}>{modelName(d.model)}</Chip>}
        {files.length > 0 && <Chip title={files.map((f) => `${f.path} (${f.edits})`).join('\n')}>{files.length} {files.length === 1 ? 'file' : 'files'}{(d?.lines_added || d?.lines_removed) ? ` · +${d?.lines_added ?? 0} −${d?.lines_removed ?? 0}` : ''}</Chip>}
        {(d?.subagents?.length ?? 0) > 0 && (() => { const n = d!.subagents!.reduce((k, s) => k + s.count, 0); return <Chip title={d!.subagents!.map((s) => `${s.type}: ${s.description}`).join('\n')}>{n} {n === 1 ? 'subagent' : 'subagents'}</Chip> })()}
        {d?.skills?.map((s) => <Chip key={s} title="Skill used in this task">{s}</Chip>)}
        {d?.mcp?.map((m) => <Chip key={m.server} title={`MCP server, ${m.count} calls`}>{m.server}</Chip>)}
        {d?.todos && <Chip title={d.todos.current}>To-do {d.todos.done}/{d.todos.done + d.todos.doing + d.todos.todo}</Chip>}
        {d?.proof && d.proof.tests !== 'none' && <Chip color={d.proof.tests === 'passed' ? 'var(--c-done)' : d.proof.tests === 'failed' ? 'var(--c-bad)' : 'var(--c-wait)'} title={d.proof.command}>{d.proof.tests === 'passed' ? 'Tests passed' : d.proof.tests === 'failed' ? 'Tests failed' : `Tests ran before ${d.proof.edits_after} more edits`}</Chip>}
        {(d?.compactions ?? 0) > 0 && <Chip color="var(--c-wait)" title="Times the conversation was compacted to fit">Compacted {d!.compactions}×</Chip>}
      </div>
    </section>
  )
}

type Recap = { from: number; to: number; done: Finished[]; waiting: string[]; working: string[] }

/** What happened while you were away, shown when you come back until you dismiss it. */
export function AwayRecap() {
  const [r, setR] = useState<Recap | null>(null)
  useEffect(() => {
    const load = () => document.visibilityState === 'visible' && invoke<Recap | null>('away_recap').then(setR, () => {})
    load()
    const t = setInterval(load, 10_000)
    return () => clearInterval(t)
  }, [])
  if (!r) return null
  const bits = [r.done.length ? `${r.done.length} finished` : '', r.waiting.length ? `${r.waiting.length} ${r.waiting.length === 1 ? 'needs' : 'need'} you` : '', r.working.length ? `${r.working.length} still working` : ''].filter(Boolean)
  return (
    <Card class="recap" label={`While you were away, ${span(r.to - r.from)}`} take={bits.join(' · ')} right={<button class="btn" onClick={() => { setR(null); invoke('dismiss_recap') }}>Got it</button>}>
      <div class="rows">
        {r.waiting.map((p, i) => <div class="agent-row" key={`w${i}`}><StateMark state="waiting" /><span class="what"><b>{p}</b><small>needs you</small></span><span /></div>)}
        {r.done.map((f, i) => (
          <div class="agent-row" key={`d${i}`}><StateMark state="done" />
            <span class="what" title={f.receipt?.said || f.prompt}><b>{place(f.project, f.tool)}</b>{(f.receipt?.said || f.prompt) && <small>{f.receipt?.said || f.prompt}</small>}</span>
            <span class="t num">{[receiptText(f.receipt), f.took > 0 ? span(f.took) : ''].filter(Boolean).join(' · ')}</span></div>
        ))}
      </div>
    </Card>
  )
}

/** What an agent said, without its Markdown marks. */
const words = (s?: string) => (s ?? '').replace(/\*\*|__|`|(^|\s)(#{1,6}|>)(?=\s)/g, ' ').replace(/\s+/g, ' ').trim()

/** The agents that have stopped: what each said last, and a line to tell it what to do next without
 *  going to its window. × (or Go) takes one off until it does something new, here and on the notch. */
function Ready({ list, done, now }: { list: Live[]; done: Finished[]; now: number }) {
  const [on, setOn] = useState<boolean | null>(null)
  const [text, setText] = useState<Record<string, string>>({})
  const [said, setSaid] = useState<Record<string, string>>({}) // what came of it, per agent
  const [gone, setGone] = useState<string[]>([])
  useEffect(() => { invoke<{ reply?: boolean }>('get_channels').then((c) => setOn(!!c.reply), () => setOn(false)) }, [])
  const shown = list.filter((l) => !gone.includes(l.id + l.since))
  if (!shown.length || on === null) return null
  const off = (l: Live) => setGone([...gone, l.id + l.since])
  const tell = (l: Live) => (e: Event) => {
    e.preventDefault()
    const t = (text[l.id] ?? '').trim()
    if (!t) return
    setSaid({ ...said, [l.id]: 'Handing it over…' })
    invoke<string>('tell_agent', { id: l.id, text: t }).then((line) => { setText((v) => ({ ...v, [l.id]: '' })); setSaid((v) => ({ ...v, [l.id]: line || 'It has it.' })) }, (err) => setSaid((v) => ({ ...v, [l.id]: String(err) })))
  }
  return (
    <Card label="Ready for what's next" take={`${shown.length} ${shown.length === 1 ? 'agent has' : 'agents have'} stopped`}
      right={!on ? <button class="btn" title="Lets agents take their next step from here, and from Telegram once that is set up (Alerts)" onClick={() => invoke('set_telegram_reply', { on: true }).then(() => setOn(true), (e) => setSaid({ '': String(e) }))}>Answer them from here</button> : undefined}>
      {said[''] && <div class="notice bad" role="alert"><span>{said['']}</span></div>}
      <div class="rows">
        {shown.map((l) => {
          const last = done.find((f) => f.id === l.id)
          return (
            <div class={`agent-row ready${on ? '' : ' plain'}`} key={l.id}>
              <StateMark state="done" />
              <span class="what" title={last?.receipt?.said || l.prompt}><b>{place(l.project, l.tool)}</b><small>{said[l.id] || words(last?.receipt?.said) || l.prompt}</small></span>
              {on && !l.tool && <form onSubmit={tell(l)}><input class="in" aria-label={`Tell ${place(l.project, l.tool)} what to do next`} placeholder="What should it do next?" value={text[l.id] ?? ''} onInput={(e) => setText({ ...text, [l.id]: e.currentTarget.value })} /></form>}
              <span class="t num">{span(now - l.since)}<Jump l={l} then={() => off(l)} />
                <button class="link-btn" title="Off this list until it does something new" aria-label={`Take ${place(l.project, l.tool)} off this list`} onClick={() => { off(l); invoke('glance_hide', { id: l.id }) }}>×</button></span>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

export function AgentsTab() {
  const { live, changes, done, now } = useAgents(1)
  const today = dayStart(now), night = late(now)
  const segs = stretches(changes, live, today, now)
  const first = Math.min(...segs.map((s) => s.from), now - 3600_000)
  const from = Math.max(today, first - 15 * 60_000)
  const finished = done.filter((d) => d.at >= today)
  const names = [...new Set([...segs.map((s) => s.project), ...finished.map((f) => place(f.project, f.tool))])]
  const lanes: Lane[] = names.map((name) => ({ name, segs: segs.filter((s) => s.project === name), done: finished.filter((f) => place(f.project, f.tool) === name).map((f) => f.at) }))
  const sum = (state: string) => segs.filter((s) => s.state === state).reduce((n, s) => n + s.to - s.from, 0)
  const busiest = lanes.map((l) => ({ l, w: l.segs.filter((s) => s.state === 'working').reduce((n, s) => n + s.to - s.from, 0) })).sort((a, b) => b.w - a.w)[0]?.l.name
  const working = live.filter((l) => l.state === 'working' && now - l.since < 3 * 3600_000)
  const waiting = live.filter((l) => l.state === 'waiting' && now - l.since < DAY)
  const detail = useDetail(working.length + waiting.length > 0)
  const longest = finished.reduce<Finished | null>((m, f) => (!m || f.took > m.took ? f : m), null)
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>Agents</h1></div>
      <AwayRecap />
      <Card>
        <div class="strip-stats">
          <Stat value={working.length} label="Working" tone={STATE_COLOR.working} />
          <Stat value={waiting.length} label="Need you" tone={STATE_COLOR.waiting} />
          <Stat value={finished.length} label={night ? 'Done' : 'Done today'} title={night ? 'Since yesterday morning' : undefined} tone={STATE_COLOR.done} />
          <Stat value={sum('waiting') ? span(sum('waiting')) : '0'} label="You kept them waiting" title="Time agents spent waiting for your answer today" />
        </div>
      </Card>
      {(waiting.length > 0 || working.length > 0) && <div class="grid2 agent-grid">{[...waiting, ...working].map((l) => <AgentCard key={l.id} l={l} d={detail[l.id]} now={now} />)}</div>}
      <Ready list={live.filter((l) => l.state === 'done' && !l.seen && !l.ended && now - l.since < DAY / 2)} done={done} now={now} />
      <Card label={night ? 'Since yesterday morning, by project' : 'Today, by project'} take={lanes.length ? `${span(sum('working'))} of agent work in ${lanes.length} ${lanes.length === 1 ? 'project' : 'projects'}${lanes.length > 1 ? `, most in ${busiest}` : ''}` : undefined}
        right={<span class="legend"><span><i class="dot" style={{ background: STATE_COLOR.working }} />Working</span><span><i class="dot" style={{ background: STATE_COLOR.waiting }} />Waiting for you</span><span><StateMark state="done" size={10} />&nbsp;Done</span></span>}>
        {lanes.length ? <Lanes lanes={lanes} from={from} to={now} /> : <Empty><StateMark state="idle" size={24} />No agent has run today.</Empty>}
        {longest && longest.took > 0 && <span class="stat-label">Longest task: {place(longest.project, longest.tool)}, {span(longest.took)}</span>}
      </Card>
      <DoneList list={finished} live={live} label={night ? 'Done since yesterday morning' : 'Done today'} />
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
    const inDay = segs.filter((s) => s.to > a && s.from < b)
    const worked = inDay.filter((s) => s.state === 'working').reduce((n, s) => n + Math.min(b, s.to) - Math.max(a, s.from), 0)
    // As on the day chart: work with pauses under 10 minutes joined, waits of a minute or more.
    const clip = (v: Seg[]) => v.map((s) => ({ from: Math.max(a, s.from), to: Math.min(b, s.to) }))
    const shown = [...merge(clip(inDay.filter((s) => s.state === 'working')), PAUSE).map((s) => ({ ...s, kind: 'working' as const })),
      ...merge(clip(inDay.filter((s) => s.state === 'waiting'))).filter((s) => s.to - s.from >= 60_000).map((s) => ({ ...s, kind: 'waiting' as const }))]
    return { label: new Date(a).toLocaleDateString([], { weekday: 'short' }), start: a, text: worked ? span(worked) : '', stretches: shown }
  })
  const parallel = union(work) ? sum(work) / union(work) : 0
  if (!segs.length && !finished.length) {
    return <div class="page"><div class="page-head" data-tauri-drag-region><h1>Your week</h1></div><Card><Empty><StateMark state="idle" size={24} />Your week fills in as your agents work.</Empty></Card></div>
  }
  const projects = [...new Set(segs.map((s) => s.project))].map((p) => ({ p, w: sum(work.filter((s) => s.project === p)), q: sum(wait.filter((s) => s.project === p)) })).sort((a, b) => b.w - a.w).slice(0, 8)
  // A usual task: of the ones that changed files, when there are any (a quick answer isn't a task).
  const timed = finished.filter((f) => f.took > 0)
  const tasks = (timed.some(changed) ? timed.filter(changed) : timed).map((f) => f.took)
  // The same "task" for the cost of one.
  const counted = finished.some(changed) ? finished.filter(changed).length : finished.length
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>Your week</h1></div>
      <Card>
        <div class="strip-stats">
          <Stat value={span(sum(work))} label="Agents worked" tone={STATE_COLOR.working} title="All agents' working time added up" />
          <Stat value={span(sum(wait))} label="Waiting for you" tone={STATE_COLOR.waiting} />
          <Stat value={wait.length ? span(median(wait.map((s) => s.to - s.from))) : '–'} label="Your usual reply" title="How long an agent usually waited for your answer (median)" />
          <Stat value={parallel ? parallel.toFixed(1) : '–'} label="Agents at once" title="On average, while any agent was working" />
          <Stat value={finished.filter(changed).length} label="Tasks changed files" tone={STATE_COLOR.done} title={`${finished.length} finished in all; the rest only answered, or have no receipt (Codex)`} />
          <Stat value={cost != null && counted ? `$${(cost / counted).toFixed(2)}` : tasks.length ? span(median(tasks)) : '–'} label={cost != null && counted ? 'Per task' : 'Usual task'} title={cost != null ? `This week's API-equivalent cost on this computer, divided by the ${finished.some(changed) ? 'tasks that changed files' : 'tasks done'}` : 'Median task length'} />
        </div>
      </Card>
      <div class="grid">
        <Card span={7} label="Day by day" take={`${span(sum(work))} worked${sum(wait) ? ` · ${span(sum(wait))} waited for you` : ', never waiting for you'}`}
          right={<span class="legend"><span><i class="dot" style={{ background: STATE_COLOR.working }} />Working</span><span><i class="dot" style={{ background: STATE_COLOR.waiting }} />Waiting for you</span></span>}>
          <WeekRibbons days={days} />
        </Card>
        <Card span={5} label="By project" take={projects[0] ? `Most work in ${projects[0].p}` : undefined}>
          <RankRows items={projects.map((x) => ({ key: x.p, label: x.p, value: x.w, text: x.q ? `${span(x.w)} · waited ${span(x.q)}` : span(x.w), title: `${x.p}: worked ${span(x.w)}${x.q ? `, waited for you ${span(x.q)}` : ''}` }))} />
        </Card>
      </div>
      <DoneList list={finished} live={live} label="What got done" day />
      <Interruptions />
    </div>
  )
}

