// Alerts, your way (docs/dev/DESIGN.md, 2.0 → Alerts): one row per project, one column per event,
// each cell a set of channels; quiet hours, repeats, phone channels with a Test button each.
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'

type Route = { banner: boolean; sound: boolean; phone: boolean }
type Rule = { done: Route; waiting: Route; long: Route; limit: Route }
export type Studio = { rules: Record<string, Rule>; quiet_on: boolean; quiet_from: string; quiet_to: string; phone_when_away: boolean; repeat_min: number; long_min: number; limit_pct: number }
type Legacy = { done_banner: boolean; done_sound: string; done_sound_on: boolean; wait_banner: boolean; wait_sound: string; wait_sound_on: boolean; min_seconds: number; disk_alert: boolean }
type Channels = { [k: string]: Record<string, string> | boolean | undefined; approve?: boolean }

const OFF: Route = { banner: false, sound: false, phone: false }
const EVENTS: [keyof Rule, string, string][] = [['done', 'Done', 'An agent finished'], ['waiting', 'Needs you', 'A permission or a question'], ['long', 'Long task', 'Still working after a while'], ['limit', 'Limit', 'Plan limit reached']]
const ROUTES: [keyof Route, ComponentChildren, string][] = [
  ['banner', <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3.5" width="12" height="9" rx="2" /><path d="M4.5 6.5h7" /></svg>, 'Banner'],
  ['sound', <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M3 6.2h2.5L9 3.5v9L5.5 9.8H3z" /><path d="M11.2 6a3 3 0 0 1 0 4" stroke-linecap="round" /></svg>, 'Sound'],
  ['phone', <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4.5" y="1.8" width="7" height="12.4" rx="1.6" /><path d="M7.2 11.8h1.6" stroke-linecap="round" /></svg>, 'Phone'],
]
const CHANNELS: { k: string; name: string; color: string; letter: string; fields: [string, string, ('text' | 'password')?][] }[] = [
  { k: 'telegram', name: 'Telegram', color: '#2a9fd8', letter: 'T', fields: [['token', 'Bot token (from @BotFather)', 'password'], ['chat', 'Chat ID']] },
  { k: 'ntfy', name: 'ntfy', color: '#338574', letter: 'n', fields: [['topic', 'Topic (hard to guess)'], ['server', 'https://ntfy.sh'], ['token', 'Access token (optional)', 'password']] },
  { k: 'slack', name: 'Slack', color: '#611f69', letter: '#', fields: [['url', 'Incoming webhook URL']] },
  { k: 'discord', name: 'Discord', color: '#5865f2', letter: 'D', fields: [['url', 'Webhook URL']] },
  { k: 'webhook', name: 'Webhook', color: '#5e5e63', letter: '{}', fields: [['url', 'https://… (gets JSON)'], ['secret', 'Signing secret (optional)', 'password']] },
]

const legacyRule = (l: Legacy): Rule => ({ done: { banner: l.done_banner, sound: l.done_sound_on, phone: false }, waiting: { banner: l.wait_banner, sound: l.wait_sound_on, phone: false }, long: OFF, limit: { banner: true, sound: false, phone: false } })

export function AlertsTab() {
  const [st, setSt] = useState<Studio | null>(null)
  const [legacy, setLegacy] = useState<Legacy | null>(null)
  const [projects, setProjects] = useState<string[]>([])
  useEffect(() => {
    invoke<Studio>('get_alerts').then(setSt, () => {})
    invoke<{ alerts: Legacy }>('get_menubar').then((m) => setLegacy(m.alerts), () => {})
    invoke<string[]>('recent_projects').then(setProjects, () => {})
  }, [])
  if (!st || !legacy) return <div class="page" />
  const save = (n: Studio) => { setSt(n); invoke('set_alerts', { alerts: n }) }
  const base = st.rules[''] ?? legacyRule(legacy)
  const rows = ['', ...new Set([...Object.keys(st.rules).filter((k) => k), ...projects])]
  const flip = (p: string, ev: keyof Rule, r: keyof Route) => {
    const rule = structuredClone(st.rules[p] ?? base)
    rule[ev][r] = !rule[ev][r]
    save({ ...st, rules: { ...st.rules, '': st.rules[''] ?? base, [p]: rule } })
  }
  const reset = (p: string) => { const rules = { ...st.rules }; delete rules[p]; save({ ...st, rules }) }
  return (
    <div class="page">
      <div class="page-head"><h1>Alerts</h1>
        <label class="pill" title="No banners, sounds or phone alerts in these hours"><input type="checkbox" checked={st.quiet_on} onChange={(e) => save({ ...st, quiet_on: e.currentTarget.checked })} /> Quiet
          <input type="time" value={st.quiet_from} onChange={(e) => save({ ...st, quiet_from: e.currentTarget.value })} />→<input type="time" value={st.quiet_to} onChange={(e) => save({ ...st, quiet_to: e.currentTarget.value })} /></label>
      </div>
      <section class="card2">
        <table class="matrix">
          <thead><tr><th>Project</th>{EVENTS.map(([k, l, hint]) => <th key={k} title={hint}>{l}</th>)}<th /></tr></thead>
          <tbody>
            {rows.map((p) => {
              const rule = st.rules[p] ?? base
              const own = p === '' || !!st.rules[p]
              return (
                <tr key={p} style={own ? undefined : { opacity: 0.6 }}>
                  <td title={p ? (own ? p : `${p}: follows "Every other project"`) : 'Projects without their own row'}>{p || <b>Every other project</b>}</td>
                  {EVENTS.map(([ev]) => (
                    <td key={ev}><span class="chips">{ROUTES.map(([r, icon, label]) => (
                      <button key={r} aria-pressed={rule[ev][r]} title={`${label}: ${rule[ev][r] ? 'on' : 'off'}`} onClick={() => flip(p, ev, r)}>{icon}</button>
                    ))}</span></td>
                  ))}
                  <td>{p && own && <button class="link-btn" title="Back to Every other project" onClick={() => reset(p)}>×</button>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div class="legend">{ROUTES.map(([r, icon, label]) => <span key={r}>{icon}&nbsp;{label}</span>)}</div>
      </section>
      <div class="grid2">
        <section class="card2"><h2>Timing</h2>
          <Pick label="Needs you again" value={st.repeat_min} options={[[0, 'Once'], [2, 'Every 2 min'], [5, 'Every 5 min'], [10, 'Every 10 min']]} set={(v) => save({ ...st, repeat_min: v })} />
          <Pick label="Long task after" value={st.long_min} options={[[0, 'Never'], [10, '10 min'], [20, '20 min'], [30, '30 min'], [60, '1 h']]} set={(v) => save({ ...st, long_min: v })} />
          <Pick label="Plan limit at" value={st.limit_pct} options={[[0, 'Never'], [75, '75%'], [80, '80%'], [90, '90%'], [95, '95%']]} set={(v) => save({ ...st, limit_pct: v })} />
          <Pick label="Done only after" value={legacy.min_seconds} options={[[0, 'Any task'], [20, '20 s'], [60, '1 min'], [300, '5 min']]} set={(v) => { const l = { ...legacy, min_seconds: v }; setLegacy(l); invoke<{ alerts: Legacy }>('get_menubar').then((m) => invoke('set_menubar', { cfg: { ...m, alerts: l } })) }} />
        </section>
        <Sounds legacy={legacy} set={(l) => { setLegacy(l); invoke<{ alerts: Legacy }>('get_menubar').then((m) => invoke('set_menubar', { cfg: { ...m, alerts: l } })) }} />
      </div>
      <Phone studio={st} save={save} />
    </div>
  )
}

function Pick({ label, value, options, set }: { label: string; value: number; options: [number, string][]; set: (v: number) => void }) {
  return <div class="field"><span>{label}</span><select value={value} onChange={(e) => set(Number(e.currentTarget.value))}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
}

function Sounds({ legacy, set }: { legacy: Legacy; set: (l: Legacy) => void }) {
  const [sounds, setSounds] = useState<string[]>([])
  useEffect(() => { invoke<string[]>('list_sounds').then(setSounds, () => {}) }, [])
  const one = (label: string, k: 'done_sound' | 'wait_sound') => (
    <div class="field"><span>{label}</span>
      <span style={{ display: 'flex', gap: 6 }}>
        <select value={legacy[k]} onChange={(e) => { set({ ...legacy, [k]: e.currentTarget.value }); invoke('preview_sound', { name: e.currentTarget.value }) }}>{[...new Set([legacy[k], ...sounds])].filter(Boolean).map((s) => <option key={s}>{s}</option>)}</select>
        <button class="btn" title="Play" onClick={() => invoke('preview_sound', { name: legacy[k] })}>▶</button>
      </span></div>
  )
  return <section class="card2"><h2>Sounds</h2>{one('Done', 'done_sound')}{one('Needs you, long task, limit', 'wait_sound')}</section>
}

/** Away from the desk: channels the computer sends to itself (no DeviceTally server involved). */
function Phone({ studio, save }: { studio: Studio; save: (s: Studio) => void }) {
  const [ch, setCh] = useState<Channels | null>(null)
  const [test, setTest] = useState<Record<string, string>>({})
  const [limits, setLimits] = useState<boolean | null>(null)
  useEffect(() => {
    invoke<Channels>('get_channels').then(setCh, () => setCh({}))
    invoke<unknown>('plan_limits').then((l) => setLimits(!!l), () => setLimits(false))
  }, [])
  if (!ch) return null
  const put = (n: Channels) => { setCh(n); invoke('set_channels', { channels: n }) }
  const field = (k: string, f: string) => (ch[k] as Record<string, string> | undefined)?.[f] ?? ''
  const any = CHANNELS.some((c) => field(c.k, c.fields[0][0]).trim())
  const run = (k: string) => {
    setTest({ ...test, [k]: '…' })
    invoke('test_channel', { name: k }).then(() => setTest((t) => ({ ...t, [k]: '✓ Sent' })), (e) => setTest((t) => ({ ...t, [k]: String(e) })))
  }
  return (
    <div class="grid2">
      <section class="card2"><h2>Phone and webhooks<span class="spacer" />
        <label title="Phone alerts only while you're away: no keyboard or mouse for 5 minutes, or the screen locked"><input type="checkbox" checked={studio.phone_when_away} onChange={(e) => save({ ...studio, phone_when_away: e.currentTarget.checked })} /> Only when I'm away</label></h2>
        {CHANNELS.map((c) => (
          <div class="chan" key={c.k}>
            <span class="chan-icon" style={{ background: c.color }} aria-hidden="true">{c.letter}</span>
            <div class="chan-fields" style={c.fields.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}>
              {c.fields.map(([f, ph, type]) => (
                <input key={f} {...({ type: type ?? 'text' } as object)} aria-label={`${c.name} ${f}`} placeholder={`${c.name}: ${ph}`} value={field(c.k, f)}
                  onInput={(e) => setCh({ ...ch, [c.k]: { ...(ch[c.k] as Record<string, string> ?? {}), [f]: e.currentTarget.value } })}
                  onBlur={() => put(ch)} />
              ))}
            </div>
            <span style={{ display: 'grid', justifyItems: 'end', gap: 2 }}>
              <button class="btn" disabled={!field(c.k, c.fields[0][0]).trim()} onClick={() => run(c.k)}>Test</button>
              {test[c.k] && <small class={test[c.k].startsWith('✓') ? 'hint' : 'err'} style={{ maxWidth: 160, textAlign: 'right' }}>{test[c.k]}</small>}
            </span>
          </div>
        ))}
      </section>
      <section class="card2"><h2>From Claude Code</h2>
        <div class="field"><label for="dt-limits" title="Claude Code's statusline shares your 5-hour and weekly plan limits; DeviceTally keeps your own statusline running too">Plan limits</label>
          <input id="dt-limits" type="checkbox" checked={!!limits} onChange={(e) => { const on = e.currentTarget.checked; setLimits(on); invoke('set_limits_feed', { on }).catch(() => setLimits(!on)) }} /></div>
        <div class="field"><label for="dt-approve" title="While you're away, a permission prompt goes to Telegram or ntfy with Allow / Deny; no answer in 2 minutes and the terminal asks as usual. Only your own chat can answer.">Approve from the phone</label>
          <input id="dt-approve" type="checkbox" disabled={!field('telegram', 'token') && !field('ntfy', 'topic')} checked={!!ch.approve}
            onChange={(e) => { const on = e.currentTarget.checked; invoke('set_phone_approve', { on }).then(() => setCh({ ...ch, approve: on })) }} /></div>
        {!any && <p class="hint">Add Telegram or ntfy to answer from your phone.</p>}
      </section>
    </div>
  )
}
