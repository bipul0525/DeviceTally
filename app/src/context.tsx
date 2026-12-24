// Context: what your agents load before you type (memory files, rules, skills, subagents, MCP
// servers, hooks), per project (docs/dev/DESIGN.md, 2.1). Read on this computer by the tracker and
// shown here only; MCP arguments, environment and addresses are never read out.
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import { Card, Chip, Empty, ramp, StateMark, short } from './ui'
import { RankRows, Waffle } from './charts'

type Mem = { name: string; path: string; kind: string; bytes: number; tokens: number; modified?: number; imports?: string[] }
type Skill = { name: string; description: string; source: string; path: string; bytes: number; tokens: number; files?: number }
type Sub = { name: string; description: string; model?: string; source: string; path: string; tokens: number }
type Cmd = { name: string; description: string; source: string; path: string; bytes: number }
type Mcp = { name: string; transport: string; target: string; source: string }
type Hook = { event: string; count: number; ours: number }
type Scope = { scope: 'user' | 'project' | 'managed'; name: string; dir: string; startup_tokens: number; memory: Mem[]; skills: Skill[]; agents: Sub[]; commands: Cmd[]; mcp: Mcp[]; hooks: Hook[]; plugins: { name: string; marketplace: string; enabled: boolean }[] }
type Ctx = { scopes: Scope[]; codex?: { dir: string; memory: Mem[]; mcp: Mcp[]; prompts?: { name: string; path: string; bytes: number }[]; skills?: Skill[] } }

const listing = (v: { name: string; description: string }[]) => Math.round(v.reduce((n, x) => n + x.name.length + (x.description?.length ?? 0), 0) / 4)
/** The context window the estimate is set against (Claude's standard one). */
const WINDOW = 200_000
const KIND: Record<string, string> = { memory: 'Memory', local: 'Local', rule: 'Rule', agents_md: 'AGENTS.md', auto: 'Auto memory' }
const from = (s: string) => (s === 'user' ? 'You' : s === 'project' ? 'Project' : s.replace(/^plugin:/, ''))

export function ContextTab() {
  const [c, setC] = useState<Ctx | null>(null)
  const [err, setErr] = useState('')
  const [pick, setPick] = useState('')
  useEffect(() => { invoke<Ctx>('agent_context').then(setC, (e) => setErr(String(e))) }, [])
  if (err) return <div class="page"><div class="page-head" data-tauri-drag-region><h1>Context</h1></div><Card><Empty>{err}</Empty></Card></div>
  if (!c) return <div class="page"><div class="page-head" data-tauri-drag-region><h1>Context</h1></div><div class="skel" style={{ height: 120, borderRadius: 12 }} /></div>
  const base = c.scopes.filter((s) => s.scope !== 'project')
  const projects = c.scopes.filter((s) => s.scope === 'project')
  const project = projects.find((p) => p.dir === pick) ?? projects[0]
  const scopes = [...base, ...(project ? [project] : [])]
  const all = <K extends 'memory' | 'skills' | 'agents' | 'commands' | 'mcp'>(k: K) => scopes.flatMap((s) => (s[k] as Scope[K]).map((x) => ({ ...x, scope: s.scope, scopeName: s.name }))) as (Scope[K][number] & { scope: string; scopeName: string })[]
  const memory = all('memory'), skills = all('skills'), agents = all('agents'), commands = all('commands'), mcp = all('mcp')
  const tok = (kinds: string[]) => memory.filter((m) => kinds.includes(m.kind)).reduce((n, m) => n + m.tokens, 0)
  const parts = [
    { label: 'Memory files', value: tok(['memory', 'local', 'agents_md']), color: ramp(0) },
    { label: 'Rules', value: tok(['rule']), color: ramp(1) },
    { label: 'Auto memory', value: tok(['auto']), color: ramp(2) },
    { label: 'Skill list', value: listing(skills), color: ramp(3) },
    { label: 'Subagents and commands', value: listing(agents) + listing(commands), color: ramp(4) },
  ]
  // The tracker's own estimate (it leaves out rules that load on demand and what isn't imported).
  const total = scopes.reduce((n, sc) => n + sc.startup_tokens, 0) || parts.reduce((n, p) => n + p.value, 0)
  const hooks = new Map<string, { count: number; ours: number }>()
  for (const s of scopes) for (const h of s.hooks) { const x = hooks.get(h.event) ?? { count: 0, ours: 0 }; hooks.set(h.event, { count: x.count + h.count, ours: x.ours + h.ours }) }
  const hookCount = [...hooks.values()].reduce((n, h) => n + h.count, 0)
  const plugins = scopes.flatMap((s) => s.plugins).filter((p) => p.enabled)
  const others = [...hooks].filter(([, h]) => h.count > h.ours).sort((x, y) => y[1].count - y[1].ours - (x[1].count - x[1].ours))
  const ours = [...hooks].reduce((n, [, h]) => n + h.ours, 0)
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>Context</h1>
        {projects.length > 1 && <select aria-label="Project" value={project?.dir} onChange={(e) => setPick(e.currentTarget.value)}>{projects.map((p) => <option key={p.dir} value={p.dir}>{p.name}</option>)}</select>}
      </div>
      <Card label={`Before you type${project ? `, in ${project.name}` : ''}`} take={total ? <>About {short(total)} tokens load into every session, {Math.max(1, Math.round((total / WINDOW) * 100))}% of a {short(WINDOW)} window</> : 'Nothing extra loads into a session'}
        right={<span class="stat-label" title="Read on this computer by DeviceTally's tracker. Nothing on this screen is uploaded.">On this computer only</span>}>
        {total > 0 && <>
          <Waffle parts={parts} total={WINDOW} label={`${short(total)} of ${short(WINDOW)} tokens taken before you type`} />
          <div class="legend">{parts.filter((x) => x.value > 0).map((x) => <span key={x.label}><i class="dot" style={{ background: x.color }} />{x.label}&nbsp;<b class="num">{short(x.value)}</b></span>)}<span><i class="dot" style={{ background: 'var(--track)' }} />Free for your work</span></div>
        </>}
      </Card>
      <div class="grid">
        <Card span={7} label="Memory files" take={memory.length ? `${memory.length} ${memory.length === 1 ? 'file' : 'files'}, the biggest is ${[...memory].sort((a, b) => b.tokens - a.tokens)[0].name}` : 'No CLAUDE.md yet'}>
          {memory.length ? <RankRows items={[...memory].sort((a, b) => b.tokens - a.tokens).map((m) => ({ key: m.path, title: `${m.path}${m.imports?.length ? `\nimports ${m.imports.join(', ')}` : ''}`, value: m.tokens, text: `${short(m.tokens)} tokens`,
            label: <>{m.name} <span class="stat-label" style={{ display: 'inline' }}>· {m.scope === 'project' ? KIND[m.kind] ?? m.kind : m.scope === 'managed' ? 'Managed' : `You${m.kind === 'rule' ? ', rule' : ''}`}</span></> }))} />
            : <Empty>A CLAUDE.md in the project tells the agent how you work.</Empty>}
        </Card>
        <Card span={5} label="Skills" take={`${skills.length} ${skills.length === 1 ? 'skill' : 'skills'}${skills.some((s) => s.source.startsWith('plugin:')) ? `, ${skills.filter((s) => s.source.startsWith('plugin:')).length} from plugins` : ''}`}>
          {skills.length ? <div class="rows" style={{ maxHeight: 300, overflowY: 'auto' }}>
            {skills.map((s) => <div class="agent-row" key={s.path} title={`${s.description}\n${s.path}`} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}><span class="what"><b>{s.name}</b><small>{s.description}</small></span><Chip>{from(s.source)}</Chip></div>)}
          </div> : <Empty>Skills are loaded only when a task needs them.</Empty>}
        </Card>
        <Card span={4} label="Subagents" take={`${agents.length}`}>
          <div class="rows">{agents.map((a) => <div class="agent-row" key={a.path} title={a.description} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}><span class="what"><b>{a.name}</b><small>{a.description}</small></span>{a.model && <Chip>{a.model}</Chip>}</div>)}</div>
        </Card>
        <Card span={4} label="MCP servers" take={`${mcp.length}`}>
          <div class="rows">{mcp.map((m) => <div class="agent-row" key={m.name + m.source} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}><span class="what"><b>{m.name}</b><small>{m.target}</small></span><Chip>{m.transport}</Chip></div>)}</div>
        </Card>
        <Card span={4} label="Hooks and commands" take={`${hookCount} ${hookCount === 1 ? 'hook' : 'hooks'} · ${commands.length} ${commands.length === 1 ? 'command' : 'commands'}`}>
          {/* Whose they are matters, not a bar per event (each has one or two). */}
          {others.length > 0 && <div class="rows">{others.map(([event, h]) => <div class="agent-row" key={event} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}><span class="what"><b>{event}</b></span><span class="t num">{h.count - h.ours}</span></div>)}</div>}
          {ours > 0 && <span class="quiet">{ours === hookCount ? 'All of them are DeviceTally’s: they note when an agent starts, asks and stops.' : `${ours} more are DeviceTally’s own.`}</span>}
        </Card>
      </div>
      {c.codex?.dir && (c.codex.memory.length > 0 || c.codex.mcp.length > 0) && (
        <Card label="Codex" take={`${c.codex.memory.length} AGENTS.md · ${c.codex.mcp.length} MCP ${c.codex.mcp.length === 1 ? 'server' : 'servers'}`}>
          <RankRows color="var(--c-alt)" items={c.codex.memory.map((m) => ({ key: m.path, label: m.name, title: m.path, value: m.tokens, text: `${short(m.tokens)} tokens` }))} />
        </Card>
      )}
      {!scopes.length && <Card><Empty><StateMark state="idle" size={24} />Claude Code isn't set up on this computer.</Empty></Card>}
    </div>
  )
}
