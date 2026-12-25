// Trust (docs/dev/DESIGN.md, 2.0): requests the admin approves, the signed audit log, alerts when a
// computer goes silent, and "About me": what is recorded about this computer and its person.
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import { Card, Chip, Empty, StateMark } from './ui'

const api = <T,>(path: string, method = 'GET', body?: unknown) => invoke<T>('api', { method, path, body: body ?? null })
const at = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

type Request = { id: string; device_name: string; action: string; minutes: number | null; reason: string | null; created_at: number; status: string; decided_at: number | null }
type Entry = { seq: number; at: number; actor: string; action: string; detail: unknown; computer?: string; user?: string; device_name?: string; verified?: boolean }
type Event = { at: number; action: string; text: string; device_name?: string }

const ACTION: Record<string, string> = { pause: 'pause tracking', uninstall: 'remove tracking', disconnect: 'disconnect' }
const forHow = (m: number | null) => (m ? ` for ${m >= 60 ? `${Math.round(m / 60)} h` : `${m} min`}` : '')
const what = (e: Entry) => {
  const d = e.detail as Record<string, unknown> | null
  const changed = Array.isArray(d?.changed) ? ` · ${(d!.changed as string[]).join(', ')}` : ''
  // A tracker's update: to which version and, on a Mac, whether the signed build went in (the
  // plain one makes macOS ask about the project folders again; other systems name no build).
  const update = e.action !== 'update' ? '' : d?.rollback === true ? ' · rolled back'
    : typeof d?.to === 'string' ? ` to ${d.to}${typeof d.build === 'string' ? ` · ${d.build} build` : ''}` : ''
  return `${e.action.replace(/_/g, ' ')}${changed}${update}`
}

/** Admin: pending requests to pause or remove tracking, with Approve / Deny. */
export function Requests() {
  const [list, setList] = useState<Request[] | null>(null)
  const load = () => api<Request[]>('/requests').then(setList, () => setList([]))
  useEffect(() => { load() }, [])
  const pending = (list ?? []).filter((r) => r.status === 'pending')
  if (!pending.length) return null
  const decide = (id: string, approve: boolean) => api(`/requests/${id}`, 'POST', { approve }).then(load)
  return (
    <Card label="Requests" take={`${pending.length} ${pending.length === 1 ? 'computer asks' : 'computers ask'} for your approval`}>
      <div class="rows">
        {pending.map((r) => (
          <div class="req2" key={r.id}>
            <StateMark state="waiting" />
            <span class="clip"><b>{r.device_name}</b> asks to {ACTION[r.action] ?? r.action}{forHow(r.minutes)}{r.reason && <span class="quiet">“{r.reason}”</span>}</span>
            <span class="quiet num">{at(r.created_at)}</span>
            <span class="btn-row"><button class="btn" onClick={() => decide(r.id, false)}>Deny</button><button class="btn primary" onClick={() => decide(r.id, true)}>Approve</button></span>
          </div>
        ))}
      </div>
    </Card>
  )
}

/** The log as a timeline, newest first: when, what, who, and a check where the signature chain holds. */
function LogRows({ entries, events }: { entries: Entry[]; events: Event[] }) {
  const rows = [...entries.map((e) => ({ at: e.at, ok: e.verified !== false, who: e.device_name ?? e.computer ?? '', text: what(e), by: `${e.actor}${e.user ? ` (${e.user})` : ''}` })),
    ...events.map((e) => ({ at: e.at, ok: true, who: e.device_name ?? 'Admin', text: e.text, by: '' }))].sort((a, b) => b.at - a.at)
  if (!rows.length) return <Empty>Nothing recorded yet.</Empty>
  // The same thing several times running (ten saves of one setting) is one row with a count.
  const runs: ((typeof rows)[number] & { n: number; first: number })[] = []
  for (const r of rows) {
    const last = runs[runs.length - 1]
    if (last && last.ok && r.ok && last.text === r.text && last.by === r.by && last.who === r.who) { last.n++; last.first = r.at } else runs.push({ ...r, n: 1, first: r.at })
  }
  return (
    <ol class="log2">{runs.slice(0, 60).map((r, i) => (
      <li key={i} class={r.ok ? '' : 'bad'} title={r.n > 1 ? `${r.n} times, from ${at(r.first)} to ${at(r.at)}` : undefined}>
        <span class="when num">{at(r.at)}</span>
        <i class="log-node" title={r.ok ? 'Signed and chained' : 'The chain is broken here'}>{r.ok ? <StateMark state="done" size={10} /> : <b>!</b>}</i>
        <span class="clip"><b>{r.text}</b>{r.n > 1 && <span class="quiet num"> × {r.n}</span>}{r.by && <span class="quiet"> · {r.by}</span>}</span>
        {r.who ? <Chip>{r.who}</Chip> : <span />}
      </li>
    ))}</ol>
  )
}

/** Admin: every computer's signed audit log, with the server's chain check. */
export function AuditLog() {
  const [d, setD] = useState<{ entries: Entry[]; events: Event[] } | null>(null)
  useEffect(() => { api<{ entries: Entry[]; events: Event[] }>('/audit').then(setD, () => setD({ entries: [], events: [] })) }, [])
  if (!d) return null
  const broken = d.entries.some((e) => e.verified === false)
  const n = d.entries.length + d.events.length
  return (
    <details class="card"><summary>Audit log · {n} {n === 1 ? 'entry' : 'entries'} <Chip color={broken ? 'var(--c-bad)' : 'var(--c-done)'}><i class="dot" style={{ background: broken ? 'var(--c-bad)' : 'var(--c-done)' }} />{broken ? 'Chain broken' : 'Chain verified'}</Chip></summary>
      <LogRows entries={d.entries} events={d.events} />
    </details>
  )
}

type Setting = { scope: string; scope_id: string; json: string }
type Global = { require_approval?: boolean; checkin_alert_minutes?: number; admin_channels?: Record<string, Record<string, string>> }

const CHANNELS: { k: string; name: string; mark: string; fields: [string, string, ('text' | 'password')?][] }[] = [
  { k: 'telegram', name: 'Telegram', mark: 'T', fields: [['token', 'Bot token', 'password'], ['chat', 'Chat ID']] },
  { k: 'ntfy', name: 'ntfy', mark: 'n', fields: [['topic', 'Topic'], ['server', 'https://ntfy.sh']] },
  { k: 'slack', name: 'Slack', mark: '#', fields: [['url', 'Webhook URL', 'password']] },
  { k: 'discord', name: 'Discord', mark: 'D', fields: [['url', 'Webhook URL', 'password']] },
  { k: 'webhook', name: 'Webhook', mark: '{ }', fields: [['url', 'Webhook URL'], ['secret', 'Webhook secret', 'password']] },
]

/** Admin: approvals required, when silence becomes an alert, and where admin alerts go. */
export function TrustSettings() {
  const [g, setG] = useState<Global | null>(null)
  const [test, setTest] = useState('')
  const [open, setOpen] = useState('')
  useEffect(() => {
    api<Setting[]>('/settings').then((rows) => { const r = rows.find((x) => x.scope === 'global'); setG(r ? JSON.parse(r.json) : {}) }, () => setG({}))
  }, [])
  if (!g) return null
  const save = (n: Global) => { setG(n); api('/settings/global', 'PUT', n) }
  const ch = g.admin_channels ?? {}
  const set = (k: string, f: string, v: string) => setG({ ...g, admin_channels: { ...ch, [k]: { ...(ch[k] ?? {}), [f]: v } } })
  const ready = (c: (typeof CHANNELS)[number]) => !!(ch[c.k]?.[c.fields[0][0]] ?? '').trim()
  const count = CHANNELS.filter(ready).length
  return (
    <div class="grid">
      <Card span={5} label="Trust" take={g.require_approval ? 'Pausing or removing tracking needs you' : 'Computers can pause tracking themselves'}>
        <div class="rows">
          <div class="field"><label for="dt-req" title="Every action is in the signed audit log either way">Ask me before tracking is paused or removed</label>
            <input id="dt-req" type="checkbox" checked={!!g.require_approval} onChange={(e) => save({ ...g, require_approval: e.currentTarget.checked })} /></div>
          <div class="field"><span>Alert when a computer is silent for</span>
            <select value={g.checkin_alert_minutes ?? 60} onChange={(e) => save({ ...g, checkin_alert_minutes: Number(e.currentTarget.value) })}>
              {[[15, '15 min'], [30, '30 min'], [60, '1 h'], [240, '4 h'], [1440, '1 day']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></div>
        </div>
      </Card>
      <Card span={7} label="Admin alerts go to" take={count ? `${count} ${count === 1 ? 'channel' : 'channels'} set up` : 'No channel yet'}
        right={<span class="btn-row">{test && <span class="quiet">{test}</span>}<button class="btn" onClick={() => { setTest('…'); api<{ results: Record<string, string> }>('/admin-channels/test', 'POST', {}).then((r) => setTest(Object.entries(r.results).map(([k, v]) => `${k}: ${v}`).join(' · ')), (e) => setTest(String(e) === 'no_channels' ? 'Add a channel first' : String(e))) }}>Test</button></span>}>
        <div class="rows">
          {CHANNELS.map((c) => (
            <div class="chan" key={c.k}>
              <span class="chan-icon mono" aria-hidden="true">{c.mark}</span>
              <span><b>{c.name}</b> {ready(c) && <Chip color="var(--c-done)">Set up</Chip>}</span>
              <button class="btn" aria-expanded={open === c.k} onClick={() => setOpen(open === c.k ? '' : c.k)}>{open === c.k ? 'Done' : ready(c) ? 'Edit' : 'Set up'}</button>
              {open === c.k && (
                <div class="chan-fields" style={c.fields.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}>
                  {c.fields.map(([f, ph, type]) => (
                    <input key={f} class="in" {...({ type: type ?? 'text' } as object)} aria-label={`${c.name}: ${ph}`} placeholder={ph} value={ch[c.k]?.[f] ?? ''}
                      onInput={(e) => set(c.k, f, e.currentTarget.value)} onBlur={() => save(g)} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

/** Everyone: what DeviceTally records about this computer, and its own audit log. */
export function AboutMe({ connected, admin }: { connected: boolean; admin: boolean }) {
  const [log, setLog] = useState<{ entries: Entry[]; verified: boolean; broken_at?: number } | null>(null)
  const [ask, setAsk] = useState<{ minutes: number; reason: string } | null>(null)
  const [asked, setAsked] = useState(false)
  useEffect(() => { invoke<{ entries: Entry[]; verified: boolean }>('my_audit').then(setLog, () => setLog({ entries: [], verified: true })) }, [])
  // The phone channels set up on this computer: what goes there goes straight there, and says more.
  const [ch, setCh] = useState<Record<string, Record<string, string> | boolean>>({})
  useEffect(() => { invoke<typeof ch>('get_channels').then(setCh, () => {}) }, [])
  const phone = [['telegram', 'token', 'Telegram'], ['ntfy', 'topic', 'ntfy'], ['slack', 'url', 'Slack'], ['discord', 'url', 'Discord'], ['webhook', 'url', 'your webhook']].filter(([k, f]) => !!(ch[k] as Record<string, string> | undefined)?.[f]?.trim()).map(([, , n]) => n)
  const recorded: [string, string][] = [
    ...(connected ? [
      ['Tokens, models and cost per reply', 'Counted from Claude Code, Codex, OpenCode and Kimi'],
      ['When sessions start and end, and the project name', 'For the charts and the Agents timeline'],
      ['Disk, versions, whether tracking runs', 'The 5-minute check-in, so a stopped tracker is noticed'],
    ] as [string, string][] : []),
    ...(phone.length ? [[`Your alerts, to ${phone.join(', ')}`, `Straight from here, not through a server: the project and the start of your prompt${ch.reply && phone[0] === 'Telegram' ? '; to Telegram also what the agent said last' : ''}. Keys and passwords are taken out`]] as [string, string][] : []),
  ]
  const never: [string, string][] = [
    ['Prompt text', 'Unless your admin turns it on; never shown on this computer\'s own screens'],
    ['What agents do and load', 'Tools, files, skills and memory files are read and shown here only'],
    ['Keystrokes, screen, files, code', 'Never read'],
  ]
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>About me</h1>{log && <Chip color={log.verified ? 'var(--c-done)' : 'var(--c-bad)'}><i class="dot" style={{ background: log.verified ? 'var(--c-done)' : 'var(--c-bad)' }} />{log.verified ? 'Log verified' : `Log broken at #${log.broken_at}`}</Chip>}</div>
      <div class="grid">
        <Card span={6} label="Leaves this computer" take={phone.length ? (connected ? 'Numbers, and the alerts you set up' : 'Only the alerts you set up') : connected ? 'Numbers, never content' : 'Nothing: no server is connected'}>
          <div class="rows">{recorded.map(([t, hint]) => <div class="agent-row" key={t} style={{ gridTemplateColumns: '14px minmax(0,1fr)' }}><StateMark state="done" /><span>{t}<span class="quiet" style={{ display: 'block' }}>{hint}</span></span></div>)}</div>
        </Card>
        <Card span={6} label="Stays here" take={phone.length ? 'Everything else' : 'Content stays on this computer'}>
          <div class="rows">{never.map(([t, hint]) => <div class="agent-row" key={t} style={{ gridTemplateColumns: '14px minmax(0,1fr)' }}><svg width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="var(--faint)" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="5" /><path d="M2.6 9.4l6.8-6.8" /></svg><span>{t}<span class="quiet" style={{ display: 'block' }}>{hint}</span></span></div>)}</div>
        </Card>
      </div>
      {connected && !admin && (
        <Card label="Pause tracking" take={asked ? 'Asked your admin' : 'Your admin approves a pause, and it is logged'}
          right={!asked && !ask ? <button class="btn" onClick={() => setAsk({ minutes: 60, reason: '' })}>Ask to pause…</button> : undefined}>
          {asked ? <span class="quiet">The answer appears here as a card.</span> : ask && (
            <form class="btn-row ask-row" onSubmit={(e) => { e.preventDefault(); invoke('request_action', { action: 'pause', minutes: ask.minutes, reason: ask.reason }).then(() => setAsked(true)) }}>
              <select aria-label="For how long" value={ask.minutes} onChange={(e) => setAsk({ ...ask, minutes: Number(e.currentTarget.value) })}>{[[30, '30 min'], [60, '1 h'], [120, '2 h'], [480, '8 h']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <input class="in" placeholder="Reason" value={ask.reason} onInput={(e) => setAsk({ ...ask, reason: e.currentTarget.value })} />
              <button type="button" class="btn" onClick={() => setAsk(null)}>Cancel</button><button class="btn primary">Ask</button>
            </form>
          )}
        </Card>
      )}
      <Card label="This computer's log" take={log ? `${log.entries.length} ${log.entries.length === 1 ? 'entry' : 'entries'}, each signed and chained to the one before` : undefined}>{log ? <LogRows entries={log.entries} events={[]} /> : null}</Card>
    </div>
  )
}
