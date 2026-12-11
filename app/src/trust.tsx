// Trust (docs/dev/DESIGN.md, 2.0): requests the admin approves, the signed audit log, alerts when a
// computer goes silent, and "About me": what is recorded about this computer and its person.
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import { Card, Empty, StateMark } from './ui'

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
  return `${e.action.replace(/_/g, ' ')}${changed}`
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
    <section class="card"><span class="card-label"><StateMark state="waiting" />Requests</span><div class="rows">
      {pending.map((r) => (
        <div class="req" key={r.id}>
          <span><b>{r.device_name}</b> asks to {ACTION[r.action] ?? r.action}{forHow(r.minutes)}{r.reason && <span class="hint"> · “{r.reason}”</span>}</span>
          <button class="btn" onClick={() => decide(r.id, false)}>Deny</button>
          <button class="btn primary" onClick={() => decide(r.id, true)}>Approve</button>
        </div>
      ))}
      </div>
    </section>
  )
}

function LogRows({ entries, events }: { entries: Entry[]; events: Event[] }) {
  const rows = [...entries.map((e) => ({ at: e.at, ok: e.verified !== false, who: e.device_name ?? e.computer ?? '', text: `${what(e)} · ${e.actor}${e.user ? ` (${e.user})` : ''}` })),
    ...events.map((e) => ({ at: e.at, ok: true, who: e.device_name ?? 'Admin', text: e.text }))].sort((a, b) => b.at - a.at).slice(0, 60)
  if (!rows.length) return <Empty>Nothing recorded yet.</Empty>
  return <>{rows.map((r, i) => (
    <div class="log-row" key={i}>
      <span title={r.ok ? 'Signed and chained' : 'The chain is broken here'}>{r.ok ? <StateMark state="done" size={11} /> : <span style={{ color: 'var(--danger)' }}>✗</span>}</span>
      <span class="when num">{at(r.at)}</span><span>{r.text}</span><span class="hint" style={{ margin: 0 }}>{r.who}</span>
    </div>
  ))}</>
}

/** Admin: every computer's signed audit log, with the server's chain check. */
export function AuditLog() {
  const [d, setD] = useState<{ entries: Entry[]; events: Event[] } | null>(null)
  useEffect(() => { api<{ entries: Entry[]; events: Event[] }>('/audit').then(setD, () => setD({ entries: [], events: [] })) }, [])
  if (!d) return null
  const broken = d.entries.some((e) => e.verified === false)
  return (
    <details class="card"><summary>Audit log <span class={`pill ${broken ? 'bad' : 'good'}`}>{broken ? 'chain broken' : 'chain verified'}</span></summary>
      <LogRows entries={d.entries} events={d.events} />
    </details>
  )
}

type Setting = { scope: string; scope_id: string; json: string }
type Global = { require_approval?: boolean; checkin_alert_minutes?: number; admin_channels?: Record<string, Record<string, string>> }

/** Admin: approvals required, when silence becomes an alert, and where admin alerts go. */
export function TrustSettings() {
  const [g, setG] = useState<Global | null>(null)
  const [test, setTest] = useState('')
  useEffect(() => {
    api<Setting[]>('/settings').then((rows) => { const r = rows.find((x) => x.scope === 'global'); setG(r ? JSON.parse(r.json) : {}) }, () => setG({}))
  }, [])
  if (!g) return null
  const save = (n: Global) => { setG(n); api('/settings/global', 'PUT', n) }
  const ch = g.admin_channels ?? {}
  const set = (k: string, f: string, v: string) => setG({ ...g, admin_channels: { ...ch, [k]: { ...(ch[k] ?? {}), [f]: v } } })
  const input = (k: string, f: string, ph: string) => <input aria-label={ph} placeholder={ph} value={ch[k]?.[f] ?? ''} onInput={(e) => set(k, f, e.currentTarget.value)} onBlur={() => save(g)} />
  return (
    <section class="card"><span class="card-label">Trust</span>
      <div class="field"><label for="dt-req" title="Pausing or removing tracking on a computer needs your approval first; every action is in the signed audit log either way">Ask me before tracking is paused or removed</label>
        <input id="dt-req" type="checkbox" checked={!!g.require_approval} onChange={(e) => save({ ...g, require_approval: e.currentTarget.checked })} /></div>
      <div class="field"><span>Alert when a computer is silent for</span>
        <select value={g.checkin_alert_minutes ?? 60} onChange={(e) => save({ ...g, checkin_alert_minutes: Number(e.currentTarget.value) })}>
          {[[15, '15 min'], [30, '30 min'], [60, '1 h'], [240, '4 h'], [1440, '1 day']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></div>
      <div class="field col"><span class="field-label">Admin alerts go to</span>
        <div class="chan-fields">{input('telegram', 'token', 'Telegram bot token')}{input('telegram', 'chat', 'Telegram chat ID')}</div>
        <div class="chan-fields">{input('ntfy', 'topic', 'ntfy topic')}{input('ntfy', 'server', 'https://ntfy.sh')}</div>
        <div class="chan-fields">{input('slack', 'url', 'Slack webhook URL')}{input('discord', 'url', 'Discord webhook URL')}</div>
        <div class="chan-fields">{input('webhook', 'url', 'Webhook URL')}{input('webhook', 'secret', 'Webhook secret')}</div>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button class="btn" onClick={() => { setTest('…'); api<{ results: Record<string, string> }>('/admin-channels/test', 'POST', {}).then((r) => setTest(Object.entries(r.results).map(([k, v]) => `${k}: ${v}`).join(' · ')), (e) => setTest(String(e) === 'no_channels' ? 'Add a channel first' : String(e))) }}>Test</button>
          <span class="hint" style={{ margin: 0 }}>{test}</span></span>
      </div>
    </section>
  )
}

/** Everyone: what DeviceTally records about this computer, and its own audit log. */
export function AboutMe({ connected, admin }: { connected: boolean; admin: boolean }) {
  const [log, setLog] = useState<{ entries: Entry[]; verified: boolean; broken_at?: number } | null>(null)
  const [ask, setAsk] = useState<{ minutes: number; reason: string } | null>(null)
  const [asked, setAsked] = useState(false)
  useEffect(() => { invoke<{ entries: Entry[]; verified: boolean }>('my_audit').then(setLog, () => setLog({ entries: [], verified: true })) }, [])
  const recorded: [string, string][] = [
    ['Tokens, models and cost per reply', 'Counted from Claude Code, Codex, OpenCode and Kimi'],
    ['When sessions start and end, and the project name', 'For the charts and the Agents timeline'],
    ['Disk, versions, whether tracking runs', 'The 5-minute check-in, so a stopped tracker is noticed'],
  ]
  const never: [string, string][] = [
    ['Prompt text', 'Unless your admin turns it on; never shown on this computer\'s own screens'],
    ['What agents do and load', 'Tools, files, skills and memory files are read and shown here only'],
    ['Keystrokes, screen, files, code', 'Never read'],
  ]
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>About me</h1>{log && <span class={`pill ${log.verified ? 'good' : 'bad'}`}>{log.verified ? 'Log verified' : `Log broken at #${log.broken_at}`}</span>}</div>
      <div class="grid">
        <Card span={6} label="Leaves this computer" take={connected ? 'Numbers, never content' : 'Nothing: no server is connected'}>
          <div class="rows">{recorded.map(([t, hint]) => <div class="agent-row" key={t} style={{ gridTemplateColumns: '14px minmax(0,1fr)' }}><StateMark state="done" /><span>{t}<div class="hint" style={{ margin: 0 }}>{hint}</div></span></div>)}</div>
        </Card>
        <Card span={6} label="Stays here" take="Content stays on this computer">
          <div class="rows">{never.map(([t, hint]) => <div class="agent-row" key={t} style={{ gridTemplateColumns: '14px minmax(0,1fr)' }}><svg width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="var(--faint)" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="5" /><path d="M2.6 9.4l6.8-6.8" /></svg><span>{t}<div class="hint" style={{ margin: 0 }}>{hint}</div></span></div>)}</div>
        </Card>
      </div>
      {connected && !admin && (
        <section class="card"><span class="card-label">Pause tracking</span>
          {asked ? <p class="hint">Asked your admin. You'll see the answer here as a card.</p> : !ask ? (
            <div class="field"><span>Your admin approves, and it's logged.</span><button class="btn" onClick={() => setAsk({ minutes: 60, reason: '' })}>Ask to pause…</button></div>
          ) : (
            <form class="field" onSubmit={(e) => { e.preventDefault(); invoke('request_action', { action: 'pause', minutes: ask.minutes, reason: ask.reason }).then(() => setAsked(true)) }}>
              <select value={ask.minutes} onChange={(e) => setAsk({ ...ask, minutes: Number(e.currentTarget.value) })}>{[[30, '30 min'], [60, '1 h'], [120, '2 h'], [480, '8 h']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <input placeholder="Reason" value={ask.reason} onInput={(e) => setAsk({ ...ask, reason: e.currentTarget.value })} />
              <button class="btn primary">Ask</button>
            </form>
          )}
        </section>
      )}
      <Card label="This computer's log" take={log ? `${log.entries.length} ${log.entries.length === 1 ? 'entry' : 'entries'}, each signed and chained to the one before` : undefined}>{log ? <div class="rows"><LogRows entries={log.entries} events={[]} /></div> : null}</Card>
    </div>
  )
}
