// Alerts, your way (docs/dev/DESIGN.md, 2.1): when they reach you (a 24-hour bar with quiet
// hours), where each event goes per project (banner, sound, phone), timing and sounds, and the
// channels that follow you away from the desk.
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { Card, Chip, STATE_COLOR } from './ui'

type Route = { banner: boolean; sound: boolean; phone: boolean }
type Rule = { done: Route; waiting: Route; long: Route; limit: Route }
export type Studio = { rules: Record<string, Rule>; quiet_on: boolean; quiet_from: string; quiet_to: string; phone_when_away: boolean; repeat_min: number; long_min: number; limit_pct: number; digest_at: string }
type Legacy = { done_banner: boolean; done_sound: string; done_sound_on: boolean; wait_banner: boolean; wait_sound: string; wait_sound_on: boolean; min_seconds: number; disk_alert: boolean }
type Channels = { [k: string]: Record<string, string> | boolean | undefined; approve?: boolean; approve_here?: boolean; reply?: boolean }

const OFF: Route = { banner: false, sound: false, phone: false }
const EVENTS: [keyof Rule, string, string][] = [['done', 'Done', 'An agent finished'], ['waiting', 'Needs you', 'A permission or a question'], ['long', 'Long task', 'Still working after a while'], ['limit', 'Plan limit', 'Your plan limit is nearly used']]
const ICON = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const
const ROUTES: [keyof Route, ComponentChildren, string][] = [
  ['banner', <svg width="15" height="15" viewBox="0 0 16 16" {...ICON}><rect x="2" y="3.5" width="12" height="9" rx="2" /><path d="M4.5 6.5h7" /></svg>, 'Banner'],
  ['sound', <svg width="15" height="15" viewBox="0 0 16 16" {...ICON}><path d="M3 6.2h2.5L9 3.5v9L5.5 9.8H3z" /><path d="M11.2 6a3 3 0 0 1 0 4" /></svg>, 'Sound'],
  ['phone', <svg width="15" height="15" viewBox="0 0 16 16" {...ICON}><rect x="4.5" y="1.8" width="7" height="12.4" rx="1.6" /><path d="M7.2 11.8h1.6" /></svg>, 'Phone'],
]
const CHANNELS: { k: string; name: string; mark: string; fields: [string, string, ('text' | 'password')?][] }[] = [
  { k: 'telegram', name: 'Telegram', mark: 'T', fields: [['token', 'Bot token, from @BotFather', 'password'], ['chat', 'Chat ID']] },
  { k: 'ntfy', name: 'ntfy', mark: 'n', fields: [['topic', 'Topic (make it hard to guess)'], ['server', 'https://ntfy.sh'], ['token', 'Access token, if the server needs one', 'password']] },
  { k: 'slack', name: 'Slack', mark: '#', fields: [['url', 'Incoming webhook URL', 'password']] },
  { k: 'discord', name: 'Discord', mark: 'D', fields: [['url', 'Webhook URL', 'password']] },
  { k: 'webhook', name: 'Webhook', mark: '{ }', fields: [['url', 'https://… (receives JSON)'], ['secret', 'Signing secret, optional', 'password']] },
]

const legacyRule = (l: Legacy): Rule => ({ done: { banner: l.done_banner, sound: l.done_sound_on, phone: false }, waiting: { banner: l.wait_banner, sound: l.wait_sound_on, phone: false }, long: OFF, limit: { banner: true, sound: false, phone: false } })
const minutes = (hm: string) => { const [h, m] = hm.split(':').map(Number); return (h || 0) * 60 + (m || 0) }

export function AlertsTab() {
  const [st, setSt] = useState<Studio | null>(null)
  const [legacy, setLegacy] = useState<Legacy | null>(null)
  const [place, setPlace] = useState('')
  const [hover, setHover] = useState('normal')
  const [projects, setProjects] = useState<string[]>([])
  const [week, setWeek] = useState<{ done: number; waiting: number; dots: { min: number; state: string }[] } | null>(null)
  useEffect(() => {
    invoke<Studio>('get_alerts').then(setSt, () => {})
    invoke<string>('get_notice_place').then(setPlace, () => {})
    invoke<string>('get_notch_hover').then(setHover, () => {})
    // Changed from a notification's own button while this page is open.
    const moved = listen<string>('dt:notice-place', (e) => setPlace(e.payload))
    invoke<{ alerts: Legacy }>('get_menubar').then((m) => setLegacy(m.alerts), () => {})
    invoke<string[]>('recent_projects').then(setProjects, () => {})
    invoke<{ at: number; state: string }[]>('agent_timeline', { since: Date.now() - 7 * 86_400_000 }).then((c) => {
      const hits = c.filter((x) => x.state === 'done' || x.state === 'waiting')
      setWeek({ done: hits.filter((x) => x.state === 'done').length, waiting: hits.filter((x) => x.state === 'waiting').length, dots: hits.map((x) => { const d = new Date(x.at); return { min: d.getHours() * 60 + d.getMinutes(), state: x.state } }) })
    }, () => {})
    return () => { moved.then((f) => f()) }
  }, [])
  if (!st || !legacy) return <div class="page"><div class="page-head" data-tauri-drag-region><h1>Alerts</h1></div></div>
  const save = (n: Studio) => { setSt(n); invoke('set_alerts', { alerts: n }) }
  const saveLegacy = (l: Legacy) => { setLegacy(l); invoke<{ alerts: Legacy }>('get_menubar').then((m) => invoke('set_menubar', { cfg: { ...m, alerts: l } })) }
  const base = st.rules[''] ?? legacyRule(legacy)
  const rows = ['', ...new Set([...Object.keys(st.rules).filter((k) => k), ...projects])]
  const flip = (p: string, ev: keyof Rule, r: keyof Route) => {
    const rule = structuredClone(st.rules[p] ?? base)
    rule[ev][r] = !rule[ev][r]
    save({ ...st, rules: { ...st.rules, '': st.rules[''] ?? base, [p]: rule } })
  }
  const reset = (p: string) => { const rules = { ...st.rules }; delete rules[p]; save({ ...st, rules }) }
  const [a, b] = [minutes(st.quiet_from), minutes(st.quiet_to)]
  const quiet = !st.quiet_on || a === b ? [] : a < b ? [[a, b]] : [[a, 1440], [0, b]]
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>Alerts</h1></div>
      <Card label="When alerts reach you" take={st.quiet_on ? `Quiet from ${st.quiet_from} to ${st.quiet_to}` : 'At any hour'}
        right={<span class="head-controls">
          {st.quiet_on && <><input type="time" aria-label="Quiet from" value={st.quiet_from} onChange={(e) => save({ ...st, quiet_from: e.currentTarget.value })} /><span class="stat-label">to</span><input type="time" aria-label="Quiet to" value={st.quiet_to} onChange={(e) => save({ ...st, quiet_to: e.currentTarget.value })} /></>}
          <label class="stat-label" for="dt-quiet">Quiet hours</label><input id="dt-quiet" class="sw" type="checkbox" checked={st.quiet_on} onChange={(e) => save({ ...st, quiet_on: e.currentTarget.checked })} /></span>}>
        <div>
          <div class="daybar24" role="img" aria-label={st.quiet_on ? `Quiet from ${st.quiet_from} to ${st.quiet_to}` : 'No quiet hours'}>
            {quiet.map(([x, y], i) => <i key={i} style={{ left: `${(x / 1440) * 100}%`, width: `${((y - x) / 1440) * 100}%` }} title="Quiet: no banners, sounds or phone alerts" />)}
            {week?.dots.map((d, i) => <b key={i} class={d.state} style={{ left: `${(d.min / 1440) * 100}%` }} />)}
          </div>
          <div class="daybar24-x"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
        </div>
        {week && (week.done > 0 || week.waiting > 0) && <span class="legend"><span>Each dot is an alert from the last 7 days, at its time of day:</span><span><i class="dot" style={{ background: STATE_COLOR.done }} /><b class="num">{week.done}</b>&nbsp;finished</span><span><i class="dot" style={{ background: STATE_COLOR.waiting }} /><b class="num">{week.waiting}</b>&nbsp;needed you</span></span>}
      </Card>
      <Card label="Where each alert goes" take={((n) => (n ? `${n} ${n === 1 ? 'project has' : 'projects have'} their own alerts` : 'The same for every project'))(rows.filter((p) => p && st.rules[p]).length)}
        right={<span class="legend">{ROUTES.map(([r, icon, label]) => <span key={r}>{icon}&nbsp;{label}</span>)}</span>}>
        <table class="matrix">
          <thead><tr><th>Project</th>{EVENTS.map(([k, l, hint]) => <th key={k} title={hint}>{l}</th>)}<th /></tr></thead>
          <tbody>
            {rows.map((p) => {
              const rule = st.rules[p] ?? base
              const own = p === '' || !!st.rules[p]
              return (
                <tr key={p} class={own ? '' : 'inherits'}>
                  <td title={p ? (own ? p : `${p} follows "Every other project" until you change it`) : 'Projects without their own row'}>{p || 'Every other project'}</td>
                  {EVENTS.map(([ev, name]) => (
                    <td key={ev}>{ROUTES.map(([r, icon, label]) => (
                      <button key={r} class="tog" aria-pressed={rule[ev][r]} aria-label={`${p || 'Every other project'}, ${name}: ${label}`} title={`${label} ${rule[ev][r] ? 'on' : 'off'}`} onClick={() => flip(p, ev, r)}>{icon}</button>
                    ))}</td>
                  ))}
                  <td class="r">{p && own && <button class="link-btn" title="Follow Every other project again" onClick={() => reset(p)}>Reset</button>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>
      <Phone studio={st} base={base} save={save} />
      <div class="grid">
        <Card span={7} label="On this computer">
          <div class="rows">
            <div class="field"><span title="DeviceTally's own notifications: done, needs you, permission prompts. The small button on each notification changes this too.">Where notifications show</span>
              <select value={place} onChange={(e) => { const p = e.currentTarget.value; setPlace(p); invoke('set_notice_place', { place: p }) }}><option value="">{navigator.userAgent.includes('Mac') ? 'Under the notch (top centre)' : 'At the top centre'}</option><option value="side">At the top right</option></select></div>
            {navigator.userAgent.includes('Mac') && place !== 'side' && <div class="field"><label for="dt-notch-hover">List agents when the pointer rests on the notch<div class="hint" style={{ margin: 0 }}>Each running agent in a row; a press on a row goes to its window. A longer rest keeps it shut while you reach for the menu bar. Off: the notch only opens for a notice.</div></label>
              <select id="dt-notch-hover" value={hover} onChange={(e) => { const mode = e.currentTarget.value; setHover(mode); invoke('set_notch_hover', { mode }) }}>
                <option value="quick">After a short rest</option><option value="normal">After a rest</option><option value="slow">After a long rest</option><option value="off">Off</option></select></div>}
            <Sounds legacy={legacy} set={saveLegacy} />
            <div class="field"><span title="Shows a sample of DeviceTally's own notification where you chose above. Nothing is sent to your phone, and the permission sample answers nothing. Go takes you to your most recent agent's window.">Try a notification</span>
              <span class="btn-row">
                <button class="btn" onClick={() => invoke('show_notice', { title: 'devicetally finished', body: 'A sample task · took 3 min · tests passed (test)', kind: 'agent' })}>Done</button>
                <button class="btn" onClick={() => invoke('show_notice', { title: 'devicetally finished', body: 'A sample task · took 3 min · tests ran before 2 more edits (test)', kind: 'agent' })}>Done, tests stale</button>
                <button class="btn" onClick={() => invoke('show_notice', { title: 'devicetally needs you', body: 'A question from the agent (test)', kind: 'agent' })}>Needs you</button>
                <button class="btn" onClick={() => invoke('show_notice', { title: 'devicetally wants to run Bash', body: 'npm test (a sample: Allow and Deny answer nothing)', kind: 'approve:0' })}>Permission</button>
              </span></div>
          </div>
        </Card>
        <Card span={5} label="Timing">
          <div class="rows">
            <Pick label="&quot;Done&quot; only for tasks over" value={legacy.min_seconds} options={[[0, 'Any length'], [20, '20 s'], [60, '1 min'], [300, '5 min']]} set={(v) => saveLegacy({ ...legacy, min_seconds: v })} />
            <Pick label="Say &quot;needs you&quot; again" value={st.repeat_min} options={[[0, 'Only once'], [2, 'Every 2 min'], [5, 'Every 5 min'], [10, 'Every 10 min']]} set={(v) => save({ ...st, repeat_min: v })} />
            <Pick label="Long task after" value={st.long_min} options={[[0, 'Never'], [10, '10 min'], [20, '20 min'], [30, '30 min'], [60, '1 h']]} set={(v) => save({ ...st, long_min: v })} />
            <Pick label="Plan limit at" value={st.limit_pct} options={[[0, 'Never'], [75, '75%'], [80, '80%'], [90, '90%'], [95, '95%']]} set={(v) => save({ ...st, limit_pct: v })} />
            <LimitsFeed />
            <div class="field"><span title="A summary of the day as a banner and on your phone: tasks done, agents' hours, time they waited for you">Daily summary</span>
              <select value={st.digest_at} onChange={(e) => save({ ...st, digest_at: e.currentTarget.value })}>{[['', 'Off'], ['12:00', 'At 12:00'], ['17:00', 'At 17:00'], ['18:00', 'At 18:00'], ['19:00', 'At 19:00'], ['21:00', 'At 21:00']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          </div>
        </Card>
      </div>
      {!navigator.userAgent.includes('Windows') && <Commands />}
    </div>
  )
}

/** Notices for things that are not an agent: a long command that finished in a terminal (zsh), and
 *  `devicetally notify` from any script. Shown where the others show; nothing leaves this computer. */
function Commands() {
  const [hook, setHook] = useState<{ on: boolean; over: number } | null>(null)
  const [error, setError] = useState('')
  const load = () => invoke<{ on: boolean; over: number }>('get_shell_hook').then(setHook, () => setHook({ on: false, over: 30 }))
  useEffect(() => { load() }, [])
  if (!hook) return null
  const set = (on: boolean, over: number) => {
    setHook({ on, over }); setError('')
    invoke('set_shell_hook', { on, over }).then(load, (e) => { setError(String(e)); load() })
  }
  return (
    <Card label="Long commands" take={hook.on ? `A notice when a command that ran ${hook.over >= 60 ? `${hook.over / 60} min` : `${hook.over} s`} or more finishes` : 'A notice when a build, a test run or a deploy finishes'}
      right={<span class="btn-row"><label class="stat-label" for="dt-shell-hook">In zsh</label><input id="dt-shell-hook" class="sw" type="checkbox" checked={hook.on} onChange={(e) => set(e.currentTarget.checked, hook.over || 30)} /></span>}>
      <div class="rows">
        <div class="field"><span>Tell me about commands that ran<div class="hint" style={{ margin: 0 }}>{navigator.userAgent.includes('Mac') ? 'Not while their terminal is the app in front, not' : 'Not'} for ones you stopped, and not for editors, pagers or agents. One line in ~/.zshrc does it; it starts in terminals you open from now on.</div></span>
          <select aria-label="Commands that ran at least" disabled={!hook.on} value={hook.over || 30} onChange={(e) => set(true, Number(e.currentTarget.value))}>{[[10, '10 s or more'], [30, '30 s or more'], [60, '1 min or more'], [300, '5 min or more']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div class="field"><span>From any script<div class="hint" style={{ margin: 0 }}>With <code>--status $?</code> it says finished or failed.</div></span>
          <span class="btn-row"><code class="mono">devicetally notify "Backup finished"</code>
            <button class="btn" onClick={() => invoke('show_notice', { title: 'npm run build finished', body: 'in web-app · took 2 min (test)', kind: '', what: 'ok' })}>Try</button></span></div>
        {error && <div class="hint" role="alert" style={{ margin: 0, color: 'var(--c-bad)' }}>{error}</div>}
      </div>
    </Card>
  )
}

/** Where the plan limits come from: Claude Code's status line. */
function LimitsFeed() {
  const [on, setOn] = useState(false)
  useEffect(() => { invoke<boolean>('limits_feed').then(setOn, () => {}) }, [])
  return (
    <div class="field"><label for="dt-limits">Read plan limits<div class="hint" style={{ margin: 0 }}>From Claude Code's status line. Yours keeps showing.</div></label>
      <input id="dt-limits" type="checkbox" checked={on} onChange={(e) => { const v = e.currentTarget.checked; setOn(v); invoke('set_limits_feed', { on: v }).catch(() => setOn(!v)) }} /></div>
  )
}

function Pick({ label, value, options, set }: { label: string; value: number; options: [number, string][]; set: (v: number) => void }) {
  // A value from before these choices (15 s) is one of them, not an empty menu.
  const all = options.some(([v]) => v === value) ? options : [...options, [value, `${value} s`] as [number, string]].sort((a, b) => a[0] - b[0])
  return <div class="field"><span>{label}</span><select value={value} onChange={(e) => set(Number(e.currentTarget.value))}>{all.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
}

function Sounds({ legacy, set }: { legacy: Legacy; set: (l: Legacy) => void }) {
  const [sounds, setSounds] = useState<string[]>([])
  useEffect(() => { invoke<string[]>('list_sounds').then(setSounds, () => {}) }, [])
  const one = (label: string, k: 'done_sound' | 'wait_sound', waiting: boolean) => (
    <div class="field"><span>{label}</span>
      <span class="btn-row">
        <select aria-label={`${label} sound`} value={legacy[k]} onChange={(e) => { set({ ...legacy, [k]: e.currentTarget.value }); invoke('preview_sound', { name: e.currentTarget.value }) }}>{[...new Set([legacy[k], ...sounds])].filter(Boolean).map((s) => <option key={s}>{s}</option>)}</select>
        <button class="btn" title="Send a test alert" onClick={() => invoke('test_alert', { waiting })}>Test</button>
      </span></div>
  )
  return <>{one('Sound of Done', 'done_sound', false)}{one('Sound of the others', 'wait_sound', true)}</>
}

/** Away from the desk: channels the computer sends to itself (no DeviceTally server involved), and
 *  what you can answer from them. */
function Phone({ studio, base, save }: { studio: Studio; base: Rule; save: (s: Studio) => void }) {
  const [ch, setCh] = useState<Channels | null>(null)
  const saved = useRef<Channels | null>(null) // as last written: `ch` changes with every key typed
  const [test, setTest] = useState<Record<string, string>>({})
  const [open, setOpen] = useState('')
  const [chats, setChats] = useState<{ id: string; name: string }[] | null>(null)
  // Reading the chat: null = not running (yet), '' = fine, else what stands in its way.
  const [reads, setReads] = useState<string | null>(null)
  useEffect(() => {
    invoke<Channels>('get_channels').then((c) => { saved.current = c; setCh(c) }, () => setCh({}))
    const look = () => invoke<string | null>('telegram_status').then(setReads, () => {})
    look()
    const t = setInterval(() => document.visibilityState === 'visible' && look(), 3000)
    return () => clearInterval(t)
  }, [])
  if (!ch) return null
  const field = (k: string, f: string, c = ch) => ((c[k] as Record<string, string> | undefined)?.[f] ?? '').trim()
  const ready = (c: (typeof CHANNELS)[number], from = ch) => !!field(c.k, c.fields[0][0], from) && (c.k !== 'telegram' || !!field('telegram', 'chat', from))
  const set = CHANNELS.filter((c) => ready(c))
  // What reaches the phone at all, in any project.
  const sent = EVENTS.filter(([ev]) => [base, ...Object.values(studio.rules)].some((r) => r[ev].phone))
  const send = () => save({ ...studio, rules: { ...studio.rules, '': { ...base, done: { ...base.done, phone: true }, waiting: { ...base.waiting, phone: true } } } })
  // The first channel set up gets something to say: Done and Needs you. (Not one that was there
  // before with nothing sent to it: that may be meant.)
  const put = (n: Channels) => {
    const first = !CHANNELS.some((c) => ready(c, saved.current ?? {})) && CHANNELS.some((c) => ready(c, n))
    saved.current = n
    setCh(n); invoke('set_channels', { channels: n })
    if (first && !sent.length) send()
  }
  const run = (k: string) => {
    setTest({ ...test, [k]: '…' })
    invoke('test_channel', { name: k }).then(() => setTest((t) => ({ ...t, [k]: 'Sent' })), (e) => setTest((t) => ({ ...t, [k]: String(e) })))
  }
  const flip = (command: string, key: 'approve' | 'approve_here' | 'reply') => (e: { currentTarget: HTMLInputElement }) => {
    const on = e.currentTarget.checked
    invoke(command, { on }).then(() => { setCh({ ...ch, [key]: on }); if (on && key !== 'approve_here' && !sent.length) send() }, () => setCh({ ...ch }))
  }
  const names = set.map((c) => c.name).join(', ')
  const telegram = !!field('telegram', 'token') && !!field('telegram', 'chat')
  return (
    <div class="grid">
      <Card span={7} label="Away from the desk" take={!set.length ? 'Get alerts on your phone' : sent.length ? `${names} ${set.length === 1 ? 'gets' : 'get'} ${sent.map(([, l]) => l).join(', ')}` : `${names} ${set.length === 1 ? 'is' : 'are'} connected, but no alert goes there`}
        right={<span class="head-controls"><label class="stat-label" for="dt-away" title="Phone alerts only while you're away: no keyboard or mouse for 5 minutes, or the screen locked. What came just after you left is sent then.">Only when I'm away</label>
          <input id="dt-away" class="sw" type="checkbox" checked={studio.phone_when_away} onChange={(e) => save({ ...studio, phone_when_away: e.currentTarget.checked })} /></span>}>
        {set.length > 0 && !sent.length && <div class="notice"><span>Choose what to send in the table above, or start with the usual two.</span><button class="btn primary" onClick={send}>Send Done and Needs you</button></div>}
        <div class="rows">
          {CHANNELS.map((c) => (
            <div class="chan" key={c.k}>
              <span class="chan-icon mono" aria-hidden="true">{c.mark}</span>
              <span><b>{c.name}</b> {ready(c) ? <Chip color="var(--c-done)">Set up</Chip> : null}{test[c.k] && <span class={test[c.k] === 'Sent' || test[c.k] === '…' ? 'stat-label' : 'err'} style={{ display: 'inline', marginLeft: 8 }}>{test[c.k]}</span>}</span>
              <span class="btn-row">
                {ready(c) && <button class="btn" onClick={() => run(c.k)}>Test</button>}
                <button class="btn" aria-expanded={open === c.k} onClick={() => setOpen(open === c.k ? '' : c.k)}>{open === c.k ? 'Done' : ready(c) ? 'Edit' : 'Set up'}</button>
              </span>
              {open === c.k && c.k === 'telegram' && field('telegram', 'token') && !field('telegram', 'chat') && (
                <div class="chan-fields" style={{ gridTemplateColumns: '1fr auto' }}>
                  <span class="hint" style={{ margin: 0, alignSelf: 'center' }}>{chats === null ? 'Add the bot to your group, or write to it. Then:' : chats.length ? 'Which one?' : 'Nothing yet. Add the bot to the group (or send it a message), then try again.'}</span>
                  <span class="btn-row">{(chats ?? []).slice(0, 4).map((x) => <button class="btn" key={x.id} onClick={() => { setChats(null); put({ ...ch, telegram: { ...(ch.telegram as Record<string, string>), chat: x.id } }) }}>{x.name || x.id}</button>)}
                    <button class="btn" onClick={() => invoke<{ id: string; name: string }[]>('telegram_chats').then(setChats, (e) => setTest((t) => ({ ...t, telegram: String(e) })))}>Find chat</button></span>
                </div>
              )}
              {open === c.k && (
                <div class="chan-fields" style={c.fields.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}>
                  {c.fields.map(([f, ph, type]) => (
                    <input key={f} class="in" {...({ type: type ?? 'text' } as object)} aria-label={`${c.name}: ${ph}`} placeholder={ph} value={(ch[c.k] as Record<string, string> | undefined)?.[f] ?? ''}
                      onInput={(e) => setCh({ ...ch, [c.k]: { ...(ch[c.k] as Record<string, string> ?? {}), [f]: e.currentTarget.value } })}
                      onBlur={() => put(ch)} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
      <Card span={5} label="Answer your agents">
        <div class="rows">
          <div class="field"><label for="dt-approve-here">Permissions, on this computer<div class="hint" style={{ margin: 0 }}>A card with Allow and Deny, over whatever you're in. The agent's own window asks too.</div></label>
            <input id="dt-approve-here" type="checkbox" checked={!!ch.approve_here} onChange={flip('set_approve_here', 'approve_here')} /></div>
          <div class="field"><label for="dt-approve">Permissions, from the phone<div class="hint" style={{ margin: 0 }}>While you're away, Allow and Deny go to {telegram ? 'Telegram' : 'Telegram or ntfy'}.{telegram && ' Type instead, and it is denied and told that.'}</div></label>
            <input id="dt-approve" type="checkbox" disabled={!telegram && !field('ntfy', 'topic')} checked={!!ch.approve} onChange={flip('set_phone_approve', 'approve')} /></div>
          <div class="field"><label for="dt-reply">What to do next, from Telegram<div class="hint" style={{ margin: 0 }}>Reply to a message about an agent and it goes on with that. Its questions come with their options; <span class="mono">/agents</span> lists what is open. {telegram ? <>Anyone in that chat can do this, and reads what the agent said.</> : <>Set up Telegram first.</>}</div>
            {ch.reply && telegram && <Chip color={reads ? 'var(--c-wait)' : reads === '' ? 'var(--c-done)' : undefined}>{reads || (reads === '' ? 'Reading the chat' : 'Starting…')}</Chip>}</label>
            <input id="dt-reply" type="checkbox" disabled={!telegram} checked={!!ch.reply} onChange={flip('set_telegram_reply', 'reply')} /></div>
        </div>
      </Card>
    </div>
  )
}
