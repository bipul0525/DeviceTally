import { invoke } from '@tauri-apps/api/core'
// In-app updates: the app checks the latest release's latest.json, downloads the update for this
// platform, verifies its signature (key in tauri.conf.json) and restarts. No browser download, so
// macOS never shows "damaged".
import { getVersion } from '@tauri-apps/api/app'
import { relaunch } from '@tauri-apps/plugin-process'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { useEffect, useState } from 'preact/hooks'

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
  const stepText = !step ? 'Starting…'
    : step.phase === 'installing' ? 'Installing…'
    : step.phase === 'restarting' ? 'Restarting…'
    : step.total ? `Downloading… ${mb(step.got)} of ${mb(step.total)} MB (${Math.round((step.got / step.total) * 100)}%)`
    : step.got ? `Downloading… ${mb(step.got)} MB` : 'Downloading…'

  return (
    <section class="section"><h2>App</h2>
      <div class="group">
        <div class="field"><span>DeviceTally {version}</span>
          {state === 'available' || state === 'updating' ? null
            : <button class="btn" disabled={state === 'checking'} onClick={doCheck}>{state === 'checking' ? 'Checking…' : 'Check for updates'}</button>}
        </div>
        {state === 'checking' && (
          <div class="field" role="status" aria-live="polite"><span class="checking"><span class="spinner" aria-hidden="true" />
            {secs < 8 ? `Checking GitHub for a new version… ${secs} s` : `Still checking (${secs} s): the connection may be slow. It gives up after 30 s.`}</span></div>
        )}
        {state === 'none' && <div class="field"><span class="val">✓ You have the latest version.</span></div>}
        {(state === 'available' || state === 'updating') && update && (
          <>
            <div class="field"><span><b>Version {update.version} is available</b></span>
              {state === 'available' && <button class="btn primary" onClick={install}>Update and restart</button>}
            </div>
            {state === 'updating' && (
              <div class="field col" role="status" aria-live="polite">
                <span>{stepText}</span>
                <div class="track update-track"><div class={!step?.total && step?.phase === 'downloading' ? 'indeterminate' : ''} style={{ width: step?.phase === 'downloading' ? (step.total ? `${(step.got / step.total) * 100}%` : '35%') : '100%' }} /></div>
                <span class="hint" style={{ margin: 0 }}>Keep DeviceTally open; it restarts by itself when the update is installed.</span>
              </div>
            )}
            {update.body && state !== 'updating' && <p class="hint" style={{ whiteSpace: 'pre-wrap', maxHeight: 120, overflow: 'auto', margin: '0 0 8px' }} tabIndex={0}>{update.body.replace(/```[\s\S]*?```/g, '').slice(0, 600)}</p>}
          </>
        )}
        <AutoUpdateToggle />
        <DockToggle />
      </div>
      {err && <p class="err" role="alert">{update ? "The update didn't work" : "Couldn't check for updates"}: {/timed out|timeout/i.test(err) ? 'GitHub didn\'t answer within 30 seconds. Check the internet connection and try again.' : updateErrorText(err)} <CopyLog /> <span class="hint">and send it to your DeviceTally admin.</span></p>}
      {!err && lastFailed && lastFailed !== version && state !== 'updating' && <p class="hint">The last update (to {lastFailed}) didn't work. <CopyLog /></p>}
    </section>
  )
}

function AutoUpdateToggle() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    // 1.11 moved the setting from this page's storage into the app: carried over once.
    if (ls.get('dt-auto-update') === '1') { ls.del('dt-auto-update'); invoke('set_auto_update', { on: true }) }
    invoke<boolean>('get_auto_update').then(setOn, () => {})
  }, [])
  return (
    <div class="field"><label for="dt-auto">Update automatically<div class="hint" style={{ margin: 0 }}>Installs new versions when DeviceTally isn't in use, then tells you. Off: it asks first.</div></label>
      <input id="dt-auto" type="checkbox" checked={on} onChange={(e) => { const v = e.currentTarget.checked; setOn(v); invoke('set_auto_update', { on: v }) }} /></div>
  )
}

/** "Hide from the Dock" (macOS): on by default; DeviceTally then opens from the menu bar. */
export function DockToggle() {
  const [show, setShow] = useState<boolean | null>(null)
  useEffect(() => { invoke<boolean>('get_dock').then(setShow, () => {}) }, [])
  if (show === null || !navigator.userAgent.includes('Mac')) return null
  return (
    <div class="field"><label for="dt-dock">Hide from the Dock<div class="hint" style={{ margin: 0 }}>Open DeviceTally from its menu-bar item.</div></label>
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
    await relaunch()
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
  return <button class="link-btn" onClick={() => navigator.clipboard.writeText(ls.get('dt-update-log') ?? 'No update log.').then(() => { setDone(true); setTimeout(() => setDone(false), 2000) })}>{done ? '✓ Copied' : 'Copy details'}</button>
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
