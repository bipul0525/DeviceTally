// What DeviceTally uses on this computer that the system guards, each with why: the last step of
// first run, and Settings → Permissions later. Nothing is asked of macOS without a click here.
import { Card, Chip, Logo } from './ui'
import { invoke } from '@tauri-apps/api/core'
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart'
import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'

type Folder = { name: string; state: 'allowed' | 'denied' | 'asking' | 'unknown' }
type Status = { mac: boolean; folders: Folder[]; follows_spaces: boolean }

const TONE = { ok: 'var(--c-done)', warn: 'var(--c-wait)', bad: 'var(--c-bad)' }
const Flag = ({ kind, children }: { kind: keyof typeof TONE; children: ComponentChildren }) => (
  <Chip color={TONE[kind]}><i class="dot" style={{ background: TONE[kind] }} />{children}</Chip>
)

/** One thing DeviceTally uses: its name, why in plain words, and its state or the button for it. */
const Row = ({ title, why, children }: { title: string; why: ComponentChildren; children: ComponentChildren }) => (
  <div class="field access-row"><span><b>{title}</b><div class="hint" style={{ margin: '2px 0 0' }}>{why}</div></span><span class="btn-row">{children}</span></div>
)

/** The rows. `first`: on first run, "Open at login" is a choice kept in `login` until Continue. */
function Rows({ first, login, setLogin }: { first?: boolean; login: boolean; setLogin: (on: boolean) => void }) {
  const [st, setSt] = useState<Status | null>(null)
  const [err, setErr] = useState('')
  const load = (ask: string[] = []) => invoke<Status>('access_status', { ask }).then(setSt, () => {})
  useEffect(() => {
    load()
    // Back from System Settings, or macOS's question answered: look again.
    const again = () => document.visibilityState === 'visible' && load()
    window.addEventListener('focus', again)
    document.addEventListener('visibilitychange', again)
    return () => { window.removeEventListener('focus', again); document.removeEventListener('visibilitychange', again) }
  }, [])
  // While macOS shows its question, the answer is looked for every second and a half.
  const asking = st?.folders.some((f) => f.state === 'asking')
  useEffect(() => {
    if (!asking) return
    const t = setInterval(() => load(), 1500)
    return () => clearInterval(t)
  }, [asking])
  if (!st) return null
  const turnOn = () => { setErr(''); invoke('access_follow_spaces').then(() => setTimeout(() => load(), 1200), (e) => setErr(String(e))) }
  return (
    <div class="rows">
      <Row title="Claude Code hooks" why={<>Added to Claude Code's settings, so DeviceTally knows when an agent starts, needs you or finishes. Each one only writes a line on this computer. To remove them: <code>devicetally uninstall</code>.</>}>
        <Flag kind="ok">Added</Flag>
      </Row>
      {st.mac && st.folders.map((f) => (
        <Row key={f.name} title={`Your ${f.name} folder`} why={<>Your projects are in it, and macOS guards it. DeviceTally looks only into projects your agents ran in: which files are not committed when an agent says done, what the agent loads (CLAUDE.md, skills), and so <b>Go</b> can bring the right project window forward. Nothing is uploaded. macOS asks again after an update, because DeviceTally has no paid Apple signature.{f.state === 'denied' && <> <b>To allow it now:</b> Privacy &amp; Security → Files and Folders → DeviceTally → {f.name} Folder.</>}</>}>
          {f.state === 'allowed' ? <Flag kind="ok">Allowed</Flag>
            : f.state === 'asking' ? <Flag kind="warn">macOS is asking: choose Allow</Flag>
            : f.state === 'denied' ? <><Flag kind="bad">Not allowed</Flag><button class="btn" onClick={() => invoke('access_open', { pane: 'files' })}>Open Privacy settings</button></>
            : <button class="btn primary" onClick={() => load([f.name])}>Allow</button>}
        </Row>
      ))}
      {st.mac && st.folders.length === 0 && (
        <Row title="Your project folders" why="macOS guards Desktop, Documents and Downloads. None of your projects is in them, so there is nothing to ask for. If that changes, the folder shows here.">
          <Flag kind="ok">Not needed</Flag>
        </Row>
      )}
      {st.mac && (
        <Row title="Go to a full-screen app" why={<>The <b>Go</b> button on a notice brings that agent's window to you. macOS follows an app to its full-screen screen only while Mission Control's "When switching to an application, switch to a Space with open windows for the application" is on.{!st.follows_spaces && <> It is off on this Mac. Turning it on restarts the Dock for about a second.</>}{err && <> <b>{err}</b></>}</>}>
          {st.follows_spaces ? <Flag kind="ok">On</Flag>
            : <><button class="btn primary" onClick={turnOn}>Turn on</button><button class="btn" title="System Settings → Desktop & Dock → Mission Control" onClick={() => invoke('access_open', { pane: 'dock' })}>Open the setting</button></>}
        </Row>
      )}
      <Row title="Open at login" why="So agent alerts work after a restart, without opening DeviceTally first.">
        <input type="checkbox" aria-label="Open at login" checked={login} onChange={(e) => { const on = e.currentTarget.checked; setLogin(on); if (!first) (on ? enable() : disable()).catch(() => {}) }} />
      </Row>
      {st.mac && (
        <Row title="Full Disk Access (optional)" why="Only for Storage, to measure folders macOS guards, such as Mail and Safari data. Agents, proof of done and Go don't need it.">
          <button class="btn" onClick={() => invoke('open_full_disk_access')}>Open Full Disk Access</button>
        </Row>
      )}
    </div>
  )
}

const NEVER = 'DeviceTally does not ask for Accessibility, Screen Recording or control of other apps.'

/** Settings → Permissions. */
export function AccessGroup() {
  const [login, setLogin] = useState(false)
  useEffect(() => { isEnabled().then(setLogin, () => {}) }, [])
  return (
    <Card span={12} label="Permissions" take="What DeviceTally uses on this computer, and why">
      <Rows login={login} setLogin={setLogin} />
      <span class="quiet">{NEVER}</span>
    </Card>
  )
}

/** The last step of first run: the same rows, before anything is asked of macOS. */
export function AccessStep({ done }: { done: () => void }) {
  const [login, setLogin] = useState(true)
  const finish = () => {
    (login ? enable() : disable()).catch(() => {})
    done()
    // What DeviceTally is for, on your own screen in the first minute: a "done" backed by its
    // tests, then one that isn't. (Samples; Alerts → Try a notification shows them again.)
    const sample = (proof: string) => invoke('show_notice', { title: 'devicetally finished', body: `A sample: this is a finished task · took 3 min · ${proof}`, kind: 'agent' }).catch(() => {})
    setTimeout(() => sample('tests passed'), 1500)
    setTimeout(() => sample('tests ran before 2 more edits'), 11000)
  }
  return (
    <div class="ob">
      <div class="ob-hero"><Logo size={56} /><h1>What DeviceTally uses on this computer</h1><p class="quiet">Each one says why. Skip any of them now and change it later in Settings → Permissions.</p></div>
      <div class="card ob-dock"><Rows first login={login} setLogin={setLogin} /></div>
      <p class="quiet" style={{ textAlign: 'center', margin: 0 }}>{NEVER}</p>
      <div class="actions" style={{ justifyContent: 'center' }}><button class="btn primary" onClick={finish}>Continue</button></div>
    </div>
  )
}
