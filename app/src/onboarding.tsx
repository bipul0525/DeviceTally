// First run (docs/dev/PLAN-onboarding.md): one question, then only the steps that path needs.
// The same three paths exist in the terminal; whichever is used, the app ends up in the same state.
import { Logo, StateMark } from './ui'
import { Checklist, DockToggle, Steps } from './updates'
import { AccessStep } from './access'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { openUrl } from '@tauri-apps/plugin-opener'
import { useEffect, useState } from 'preact/hooks'

// Cloudflare's token page with exactly the permissions DeviceTally needs, pre-filled.
export const TOKEN_URL = 'https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=' + encodeURIComponent(JSON.stringify([
  { key: 'workers_scripts', type: 'edit' }, { key: 'd1', type: 'edit' }, { key: 'account_settings', type: 'read' },
])) + '&name=DeviceTally&accountId=*&zoneId=all'

/** A link that opens in the browser, with a way to copy it for when it doesn't open (or to paste
 *  it into a different browser, the one where you're signed in to Cloudflare). */
export function OpenLink({ url, label, primary }: { url: string; label: string; primary?: boolean }) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <span class="open-link">
      <button type="button" class={primary ? 'btn primary' : 'btn'} onClick={() => openUrl(url).catch(() => setFailed(true))}>{label}</button>
      <button type="button" class="link-btn" title={`If it doesn’t open, paste the link into the browser where you’re signed in to Cloudflare:\n${url}`} onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true))}>{copied ? 'Link copied' : 'Copy the link instead'}</button>
      {failed && <span class="quiet">Couldn’t open the browser. Copy the link and paste it into the browser where you’re signed in to Cloudflare.</span>}
    </span>
  )
}

const defaultName = navigator.userAgent.includes('Mac') ? 'My Mac' : navigator.userAgent.includes('Windows') ? 'My PC' : 'My computer'
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone

/** The back control and the logo above a centred single-card flow. */
function Top({ back }: { back: () => void }) {
  return (
    <div class="ob-top">
      <button type="button" class="btn back" onClick={back}><svg width="7" height="11" viewBox="0 0 7 11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 1L1.5 5.5l4 4.5" /></svg>Back</button>
      <Logo size={32} />
    </div>
  )
}

function Setup({ back, done }: { back: () => void; done: () => void }) {
  const [stage, setStage] = useState<'intro' | 'token' | 'working' | 'admin' | 'finishing'>('intro')
  const [token, setToken] = useState('')
  const [log, setLog] = useState<string[]>([])
  const [err, setErr] = useState('')
  const [server, setServer] = useState({ url: '', setup: '' })
  const [f, setF] = useState({ email: '', password: '', name: defaultName })

  useEffect(() => {
    const un = listen<string>('setup-progress', (e) => setLog((l) => [...l, e.payload]))
    return () => { un.then((f) => f()) }
  }, [])

  const create = async (e: Event) => {
    e.preventDefault()
    setErr(''); setLog([]); setStage('working')
    try {
      const r = await invoke<{ exists: boolean; server: string; setup_token?: string }>('create_server', { cfToken: token })
      if (r.exists) {
        setErr(`A DeviceTally server already exists in this Cloudflare account: ${r.server}. Go back and choose "Sign in as admin".`)
        setStage('token')
        return
      }
      setServer({ url: r.server, setup: r.setup_token! })
      setToken('') // not kept
      setStage('admin')
    } catch (x) {
      setErr(String(x)); setStage('token')
    }
  }

  const finish = async (e: Event) => {
    e.preventDefault()
    setErr(''); setStage('finishing')
    try {
      await invoke('create_admin', { server: server.url, token: server.setup, email: f.email, password: f.password, timezone: tz })
      await invoke('add_this_device', { name: f.name })
      done()
    } catch (x) {
      setErr(String(x)); setStage('admin')
    }
  }

  const at = stage === 'intro' ? 0 : stage === 'token' || stage === 'working' ? 1 : 2
  return (
    <div class="ob">
      <Top back={back} />
      <div class="ob-card2">
        <h1>Set up DeviceTally</h1>
        <Steps steps={['Cloudflare account', 'Create the server', 'Admin login']} at={at} />
        {stage === 'intro' && (
          <>
            <p>Your usage stays in <b>your own free Cloudflare account</b>. The app creates everything there; it takes about 3 minutes.</p>
            <div class="ob-sect"><b>A Cloudflare account</b><span class="quiet">Free, no card needed. Create one and verify your email if you don't have one yet.</span>
              <OpenLink url="https://dash.cloudflare.com/sign-up" label="Create a free Cloudflare account" /></div>
            <div class="actions"><button class="btn primary" onClick={() => setStage('token')}>I have a Cloudflare account</button></div>
          </>
        )}
        {(stage === 'token' || stage === 'working') && (
          <form class="ob-form" onSubmit={create}>
            <ol class="guide-steps">
              <li><span>Open Cloudflare's token page and sign in if asked. The permissions are filled in.</span><OpenLink url={TOKEN_URL} label="Open Cloudflare's token page" /></li>
              <li><span>Scroll down, choose <b>Continue to summary</b>, then <b>Create Token</b>.</span></li>
              <li><span>Choose <b>Copy</b> and paste the token here.</span>
                <input class="in" type="password" aria-label="Cloudflare token" placeholder="Paste the token" required value={token} onInput={(e) => setToken(e.currentTarget.value)} disabled={stage === 'working'} />
                <span class="quiet">Used once to create your server, then forgotten.</span></li>
            </ol>
            {stage === 'working' ? <Checklist log={log} /> : (
              <div class="actions"><button class="btn primary" disabled={!token.trim()}>Create my server</button></div>
            )}
          </form>
        )}
        {(stage === 'admin' || stage === 'finishing') && (
          <form class="ob-form" onSubmit={finish}>
            <div class="notice good"><StateMark state="done" /><span>Your server is ready at <b>{server.url.replace('https://', '')}</b>.</span></div>
            <p>Your admin login, to manage DeviceTally from any computer.</p>
            <div class="rows">
              <div class="field"><label for="ae">Email</label><input id="ae" type="email" required placeholder="you@example.com" value={f.email} onInput={(e) => setF({ ...f, email: e.currentTarget.value })} /></div>
              <div class="field"><label for="ap">Password</label><input id="ap" type="password" required minLength={10} placeholder="At least 10 characters" value={f.password} onInput={(e) => setF({ ...f, password: e.currentTarget.value })} /></div>
              <div class="field"><label for="an">This computer's name</label><input id="an" type="text" required value={f.name} onInput={(e) => setF({ ...f, name: e.currentTarget.value })} /></div>
            </div>
            <div class="actions"><button class="btn primary" disabled={stage === 'finishing'}>{stage === 'finishing' ? 'Connecting this computer…' : 'Finish'}</button></div>
          </form>
        )}
        {err && <div class="notice bad" role="alert"><span>{err}</span></div>}
      </div>
    </div>
  )
}

function Join({ back, done }: { back: () => void; done: () => void }) {
  const [f, setF] = useState({ server: '', code: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const join = async (e: Event) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await invoke('connect_with_code', f); done() } catch (x) { setErr(String(x)) } finally { setBusy(false) }
  }
  return (
    <div class="ob">
      <Top back={back} />
      <form class="ob-card2" onSubmit={join}>
        <h1>Join with a code</h1>
        <p class="quiet">On the computer where DeviceTally is set up, open <b>Devices</b>, then <b>Add a computer</b>. It shows the server address and a 6-letter code, valid 15 minutes.</p>
        <div class="rows">
          <div class="field"><label for="js">Server address</label><input id="js" type="text" required placeholder="Paste the server address" value={f.server} onInput={(e) => setF({ ...f, server: e.currentTarget.value })} /></div>
          <div class="field"><label for="jc">Code</label><input id="jc" class="code" type="text" required maxLength={6} placeholder="ABCDEF" value={f.code} onInput={(e) => setF({ ...f, code: e.currentTarget.value.toUpperCase() })} /></div>
        </div>
        <span class="quiet">This computer's usage is then tracked in the background; here you see its own tokens.</span>
        {err && <div class="notice bad" role="alert"><span>{err}</span></div>}
        <div class="actions"><button class="btn primary" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button></div>
      </form>
    </div>
  )
}

export function SignIn({ back, done }: { back: () => void; done: () => void }) {
  const [f, setF] = useState({ server: '', email: '', password: '', token: '' })
  const [first, setFirst] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const go = async (e: Event) => {
    e.preventDefault(); setBusy(true); setErr('')
    try {
      // A new server (npm run setup, or Docker/Node) has no admin yet: create it with the setup token first.
      if (first) await invoke('create_admin', { server: f.server, token: f.token, email: f.email, password: f.password, timezone: tz })
      else await invoke('sign_in', { server: f.server, email: f.email, password: f.password })
      done()
    } catch (x) { setErr(String(x)) } finally { setBusy(false) }
  }
  return (
    <div class="ob">
      <Top back={back} />
      <form class="ob-card2" onSubmit={go}>
        <h1>Sign in as admin</h1>
        <p class="quiet">Manage your DeviceTally from this computer too.</p>
        <div class="rows">
          <div class="field"><label for="ss">Server address</label><input id="ss" type="text" required placeholder="https://devicetally.you.workers.dev" title="Forgot it? It's in your Cloudflare account under Workers & Pages, devicetally." value={f.server} onInput={(e) => setF({ ...f, server: e.currentTarget.value })} /></div>
          <div class="field"><label for="se">Email</label><input id="se" type="email" required placeholder="you@example.com" autoComplete="username" value={f.email} onInput={(e) => setF({ ...f, email: e.currentTarget.value })} /></div>
          <div class="field"><label for="sp">Password</label><input id="sp" type="password" required minLength={first ? 10 : 1} autoComplete="current-password" placeholder={first ? 'At least 10 characters' : 'Your admin password'} value={f.password} onInput={(e) => setF({ ...f, password: e.currentTarget.value })} /></div>
          <div class="field"><label for="sf">First time on this server<span class="quiet">No admin yet: create one with the setup token</span></label><input id="sf" type="checkbox" checked={first} onChange={(e) => setFirst(e.currentTarget.checked)} /></div>
          {first && <div class="field"><label for="st">Setup token</label><input id="st" type="password" required placeholder="From npm run setup or the server's log" value={f.token} onInput={(e) => setF({ ...f, token: e.currentTarget.value })} /></div>}
        </div>
        {err && <div class="notice bad" role="alert"><span>{err}</span></div>}
        <div class="actions"><button class="btn primary" disabled={busy}>{busy ? 'Signing in…' : first ? 'Create admin login' : 'Sign in'}</button></div>
      </form>
    </div>
  )
}

export function Onboarding({ done: finished, again }: { done: () => void; again?: boolean }) {
  // Set up or joined: then what DeviceTally uses on this computer and why (open at login is one
  // of its rows, on unless turned off there; Settings → Permissions has the same rows later).
  // `again`: connecting to a server from Settings, where that step was seen at first run.
  const [access, setAccess] = useState(false)
  const done = () => {
    try { localStorage.setItem('dt-autostart-default', '1') } catch { /* fine */ }
    // Open at login from now on, also when the window is closed at the next step; that step
    // shows the switch.
    import('@tauri-apps/plugin-autostart').then((m) => m.enable()).catch(() => {})
    if (again) finished()
    else setAccess(true)
  }
  const [path, setPath] = useState<'choose' | 'setup' | 'join' | 'signin'>('choose')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (access) return <AccessStep done={finished} />
  if (path === 'setup') return <Setup back={() => setPath('choose')} done={done} />
  if (path === 'join') return <Join back={() => setPath('choose')} done={done} />
  if (path === 'signin') return <SignIn back={() => setPath('choose')} done={done} />
  const local = (light: boolean) => async () => {
    setBusy(true); setErr('')
    try { await invoke('setup_local'); if (light) await invoke('set_modules', { modules: { usage: false, system: false, storage: false, devices: false } }); done() } catch (x) { setErr(String(x)) } finally { setBusy(false) }
  }
  const choice = (icon: keyof typeof CHOICE_ICON, title: string, text: string, onClick: () => void, tag?: string, main?: boolean) => (
    <button class={main ? 'ob-choice main' : 'ob-choice'} disabled={busy && !!tag} onClick={onClick}>
      <span class="ob-ic"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{CHOICE_ICON[icon]}</svg></span>
      <span class="ob-txt"><b>{title}{tag && <span class="chip">{tag}</span>}</b><span class="quiet">{text}</span></span>
    </button>
  )
  return (
    <div class="ob">
      <div class="ob-hero"><Logo size={56} /><h1>Welcome to DeviceTally</h1><p class="quiet">Your agent says done. See the proof: whether its tests ran and passed, what is stuck, and what needs you.</p></div>
      <div class="ob-sub">Start here: no account, no server</div>
      <div class="ob-grid">
        {choice('laptop', busy ? 'Setting up…' : 'Just this computer', 'Agents, proof of done, quality, usage, system and storage. Nothing leaves this computer.', local(false), 'Recommended', true)}
        {choice('bell', 'Agent alerts only', 'A mark in the menu bar and alerts when an agent is done or needs you. Turn more on any time.', local(true), 'Lightest')}
      </div>
      <div class="ob-sub">More than one computer? Now, or any time later in Settings</div>
      <div class="ob-grid three">
        {choice('cloud', 'Set up DeviceTally', 'First time: creates your private server in a free Cloudflare account.', () => setPath('setup'))}
        {choice('key', 'Join with a code', 'It is set up on another computer and you have a code from it.', () => setPath('join'))}
        {choice('person', 'Sign in as admin', 'You have a server and want to manage it from here.', () => setPath('signin'))}
      </div>
      {err && <div class="notice bad" role="alert"><span>{err}</span></div>}
      <div class="card ob-dock"><div class="rows"><DockToggle /></div></div>
    </div>
  )
}

const CHOICE_ICON = {
  bell: <><path d="M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.3 1.5H4.2z" /><path d="M8.5 17.2a1.7 1.7 0 0 0 3 0" /></>,
  laptop: <><rect x="4" y="4.5" width="12" height="8.5" rx="1.5" /><path d="M2 15.5h16" /></>,
  cloud: <path d="M6 15.5h8.5a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 5.3 9.6 3 3 0 0 0 6 15.5z" />,
  key: <><circle cx="7" cy="12.5" r="3.2" /><path d="M9.3 10.2L16 3.5M13.5 6l2 2M11.6 7.9l1.5 1.5" /></>,
  person: <><circle cx="10" cy="7" r="3" /><path d="M4.5 16.5a5.5 5.5 0 0 1 11 0" /></>,
}
