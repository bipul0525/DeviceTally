import { invoke } from '@tauri-apps/api/core'
// In-app updates: the app checks the latest release's latest.json, downloads the update for this
// platform, verifies its signature (key in tauri.conf.json) and restarts. No browser download, so
// macOS never shows "damaged".
import { getVersion } from '@tauri-apps/api/app'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { useEffect, useState } from 'preact/hooks'
import { Card, Chip, StateMark } from './ui'
import { PaceBar } from './charts'

const DAY = 24 * 3600_000

/** Checks at most once a day (for the popover note); `force` always checks. */
export async function findUpdate(force = false): Promise<Update | null> {
  let last = 0
  try { last = Number(localStorage.getItem('dt-update-check') ?? 0) } catch {}
  if (!force && Date.now() - last < DAY) {
    try { return localStorage.getItem('dt-update-available') ? await check({ timeout: 30_000 }) : null } catch { return null }
  }
  // A forced check keeps a short log (Settings → Copy details), like an update does.
  const started = Date.now()
  const lines = [`${new Date().toISOString()}  Checking for updates (DeviceTally ${await getVersion().catch(() => '?')})`, `${new Date().toISOString()}  Source: github.com/bipul0525/devicetally/releases/latest/download/latest.json`, `${new Date().toISOString()}  System: ${navigator.userAgent}`]
  let u: Update | null
  try {
    u = await check({ timeout: 30_000 })
  } catch (x) {
    lines.push(`${new Date().toISOString()}  FAILED after ${((Date.now() - started) / 1000).toFixed(1)} s: ${String(x)}`)
    try { localStorage.setItem('dt-update-log', lines.join('\n')) } catch {}
    throw x
  }
  lines.push(`${new Date().toISOString()}  Done in ${((Date.now() - started) / 1000).toFixed(1)} s: ${u ? `version ${u.version} available` : 'up to date'}`)
  try {
    localStorage.setItem('dt-update-log', lines.join('\n'))
    localStorage.setItem('dt-update-check', String(Date.now()))
    u ? localStorage.setItem('dt-update-available', u.version) : localStorage.removeItem('dt-update-available')
  } catch {}
  return u
}

// Progress pieces for the flows that take a while: the update here, the server forms in Settings
// and the setup in onboarding (this module is the one all three already share).

/** The steps of a flow in a row: finished ones checked, the current one filled, the rest waiting. */
export function Steps({ steps, at }: { steps: string[]; at: number }) {
  return (
    <ol class="steps" aria-label={`Step ${Math.min(at + 1, steps.length)} of ${steps.length}`}>
      {steps.map((s, i) => (
        <li key={s} class={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>
          <span class="steps-n num" aria-hidden="true">{i < at ? <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6.5l2.8 2.8L10 3.4" /></svg> : i + 1}</span>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  )
}

/** A live log as a checklist: finished lines checked, the newest one in progress. */
export function Checklist({ log }: { log: string[] }) {
  return (
    <ul class="checklist" aria-live="polite">
      {log.map((l, i) => <li key={i} class={i < log.length - 1 ? '' : 'now'}><StateMark state={i < log.length - 1 ? 'done' : 'working'} size={12} />{l}</li>)}
      {!log.length && <li class="now"><StateMark state="working" size={12} />Starting…</li>}
    </ul>
  )
}

export function AppGroup() {
  const [version, setVersion] = useState('')
  const [state, setState] = useState<'idle' | 'checking' | 'none' | 'available' | 'updating' | 'error'>('idle')
  const [update, setUpdate] = useState<Update | null>(null)
  const [step, setStep] = useState<UpdateStep | null>(null)
  const [err, setErr] = useState('')
  const [lastFailed] = useState(() => ls.get('dt-update-failed'))
  useEffect(() => { getVersion().then(setVersion) }, [])

  const [secs, setSecs] = useState(0)
  const doCheck = async () => {
    setState('checking'); setErr(''); setSecs(0)
    const t = setInterval(() => setSecs((n) => n + 1), 1000)
    try {
      const u = await findUpdate(true)
      setUpdate(u); setState(u ? 'available' : 'none')
    } catch (x) { setErr(String(x)); setState('error') } finally { clearInterval(t) }
  }
  const install = async () => {
    if (!update) return
    setState('updating'); setErr('')
    try { await runUpdate(update, setStep) } catch (x) { setErr(String(x)); setState('error') }
  }
  const mb = (b: number) => (b / 1e6).toFixed(1)
  const at = !step || step.phase === 'downloading' ? 0 : step.phase === 'installing' ? 1 : 2
  const stepText = !step ? 'Starting…'
    : step.phase === 'installing' ? 'Installing…'
    : step.phase === 'restarting' ? 'Restarting…'
    : step.total ? `${mb(step.got)} of ${mb(step.total)} MB · ${Math.round((step.got / step.total) * 100)}%`
    : step.got ? `${mb(step.got)} MB so far` : 'Downloading…'
  const take = state === 'checking' ? 'Checking GitHub for a new version…'
    : state === 'none' ? `DeviceTally ${version} is the latest`
    : state === 'updating' && update ? `Updating to ${update.version}`
    : state === 'available' && update ? `Version ${update.version} is ready`
    : `DeviceTally ${version}`

  return (
    <Card span={6} label="App" take={take}
      right={state === 'available' ? <button class="btn primary" onClick={install}>Update and restart</button>
        : state === 'updating' ? undefined
        : state === 'none' ? <span class="btn-row"><Chip color="var(--c-done)"><i class="dot" style={{ background: 'var(--c-done)' }} />Up to date</Chip><button class="btn" onClick={doCheck}>Check again</button></span>
        : <button class="btn" disabled={state === 'checking'} onClick={doCheck}>{state === 'checking' ? <span class="num">Checking… {secs} s</span> : 'Check for updates'}</button>}>
      {state === 'checking' && secs >= 8 && <span class="quiet" role="status">Still checking: the connection may be slow. It gives up after 30 s.</span>}
      {state === 'available' && update?.body && <p class="notes" tabIndex={0}>{update.body.replace(/```[\s\S]*?```/g, '').slice(0, 600)}</p>}
      {state === 'updating' && (
        <div class="upd" role="status" aria-live="polite">
          <Steps steps={['Download', 'Install', 'Restart']} at={at} />
          <PaceBar used={at > 0 ? 1 : step?.total ? step.got / step.total : 0} color="var(--c-work)" />
          <div class="upd-foot"><b class="num">{stepText}</b><span class="quiet">Keep DeviceTally open; it restarts by itself.</span></div>
        </div>
      )}
      <div class="rows"><AutoUpdateToggle /><DockToggle /></div>
      {err && <div class="notice bad" role="alert"><span><b>{update ? "The update didn't work." : "Couldn't check for updates."}</b> {/timed out|timeout/i.test(err) ? 'GitHub didn\'t answer within 30 seconds. Check the internet connection and try again.' : updateErrorText(err)}</span><CopyLog /></div>}
      {!err && lastFailed && lastFailed !== version && state !== 'updating' && <div class="notice"><span>The last update, to {lastFailed}, didn't work.</span><CopyLog /></div>}
    </Card>
  )
}

function AutoUpdateToggle() {
  // [on, admin]: whether updates install by themselves here, and whether the admin decided that.
  // The switch shows once the server has said (or couldn't be reached); the row is there at once.
  const [st, setSt] = useState<[boolean, boolean] | null>(null)
  useEffect(() => {
    const read = () => invoke<[boolean, boolean]>('get_auto_update').then(setSt, () => {})
    // 1.11 moved the setting from this page's storage into the app: carried over once.
    if (ls.get('dt-auto-update') === '1') { ls.del('dt-auto-update'); invoke('set_auto_update', { on: true }).then(read, read) } else read()
  }, [])
  const [on, admin] = st ?? [false, false]
  return (
    <div class="field"><label for="dt-auto" title={admin ? 'The admin keeps this computer up to date: new versions install when DeviceTally isn\'t in use. (Devices has "ask the user" for a computer that should be asked first.)' : 'Installs new versions when DeviceTally isn\'t in use, then tells you. Off: it asks first.'}>Update automatically<span class="quiet">{admin ? 'When DeviceTally isn\'t in use; set by the admin' : 'When DeviceTally isn\'t in use; off, it asks first'}</span></label>
      {st && <input id="dt-auto" type="checkbox" checked={on} disabled={admin} onChange={(e) => { const v = e.currentTarget.checked; setSt([v, false]); invoke('set_auto_update', { on: v }) }} />}</div>
  )
}

/** "Hide from the Dock" (macOS): on by default; DeviceTally then opens from the menu bar. */
export function DockToggle() {
  const [show, setShow] = useState<boolean | null>(null)
  useEffect(() => { invoke<boolean>('get_dock').then(setShow, () => {}) }, [])
  if (show === null || !navigator.userAgent.includes('Mac')) return null
  return (
    <div class="field"><label for="dt-dock">Hide from the Dock<span class="quiet">Open DeviceTally from its menu-bar item</span></label>
      <input id="dt-dock" type="checkbox" checked={!show} onChange={(e) => { const s = !e.currentTarget.checked; setShow(s); invoke('set_dock', { show: s }) }} /></div>
  )
}

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* fine */ } },
  del: (k: string) => { try { localStorage.removeItem(k) } catch { /* fine */ } },
}

export type UpdateStep = { phase: 'downloading' | 'installing' | 'restarting'; got: number; total: number }

/**
 * Downloads, installs and restarts, reporting each step and keeping a log of this attempt (saved
 * in 'dt-update-log', so a failure can be copied from Settings and sent to the admin).
 */
export async function runUpdate(u: Update, onStep: (s: UpdateStep) => void = () => {}): Promise<void> {
  const lines: string[] = []
  const log = (m: string) => { lines.push(`${new Date().toISOString()}  ${m}`); ls.set('dt-update-log', lines.join('\n')) }
  log(`DeviceTally ${u.currentVersion} → ${u.version}`)
  log(`System: ${navigator.userAgent}`)
  let total = 0, got = 0, lastLogged = 0
  try {
    log('Downloading')
    onStep({ phase: 'downloading', got: 0, total: 0 })
    await u.download((e) => {
      if (e.event === 'Started') { total = e.data.contentLength ?? 0; log(`Download size: ${total ? (total / 1e6).toFixed(1) + ' MB' : 'unknown'}`) }
      if (e.event === 'Progress') {
        got += e.data.chunkLength
        onStep({ phase: 'downloading', got, total })
        if (got - lastLogged > 5e6) { lastLogged = got; log(`Downloaded ${(got / 1e6).toFixed(1)} MB`) }
      }
      if (e.event === 'Finished') log(`Downloaded ${(got / 1e6).toFixed(1)} MB; signature checked`)
    })
    log('Installing')
    onStep({ phase: 'installing', got, total })
    await u.install()
    log('Installed; restarting')
    onStep({ phase: 'restarting', got, total })
    ls.del('dt-update-available'); ls.del('dt-update-failed')
    await invoke('restart_updated', { version: u.version })
  } catch (x) {
    log(`FAILED: ${String(x)}`)
    ls.set('dt-update-failed', u.version)
    throw x
  }
}

/** A plain reason for an update error. */
export const updateErrorText = (msg: string) =>
  /permission|denied|not permitted|read-only|authoriz/i.test(msg) ? 'This account can\'t install apps here. Ask an admin of this computer.'
  : /network|timed out|timeout|connect|dns|offline|sending request/i.test(msg) ? 'The download didn\'t get through. Check the internet connection and try again.'
  : /signature/i.test(msg) ? 'The download didn\'t pass its signature check, so it wasn\'t installed.'
  : msg.slice(0, 160)

/** Copies the last update attempt's log, to send to the admin. */
export function CopyLog() {
  const [done, setDone] = useState(false)
  return <button class="link-btn" onClick={() => navigator.clipboard.writeText(ls.get('dt-update-log') ?? 'No update log.').then(() => { setDone(true); setTimeout(() => setDone(false), 2000) })}>{done ? 'Copied' : 'Copy details'}</button>
}


/** One quiet line in the popover when an update is waiting. */
export function UpdateNote({ open }: { open: () => void }) {
  const [v, setV] = useState('')
  useEffect(() => {
    // 1.x kept "Update automatically" in this page's storage: carried over once.
    if (ls.get('dt-auto-update') === '1') { ls.del('dt-auto-update'); invoke('set_auto_update', { on: true }) }
    invoke<string | null>('update_available').then((x) => setV(x ?? ''), () => {})
  }, [])
  if (!v) return null
  return <button class="link-btn" style={{ justifySelf: 'start', paddingLeft: 0 }} onClick={open}>Update available: {v} →</button>
}
