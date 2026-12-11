// Storage tab (docs/dev/DESIGN.md, "Storage tab"): one answer and one action first (a disk ring and
// "X GB can be freed safely" with Free X GB), then charts: free space over 30 days, what grew since
// about a week ago, the biggest places; the full list folded below. Scans and history come from the
// tracker (`devicetally storage`), the same as in the terminal.
import { invoke } from '@tauri-apps/api/core'
import { Fragment } from 'preact'
import { useEffect, useState } from 'preact/hooks'

type Risk = '' | 'safe' | 'caution' | 'risky'
type Item = { group: string; name: string; about: string; risk: Risk; path: string; bytes: number; trash: boolean }
type Growth = { name: string; group: string; path: string; bytes: number; grew: number }
type Day = { day: string; free: number; total: number }
type ScanResult = { full_access: boolean; items: Item[]; grew: Growth[]; since: number; days: Day[] }

const IS_MAC = navigator.userAgent.includes('Mac')
const BIN = IS_MAC ? 'Bin' : navigator.userAgent.includes('Windows') ? 'Recycle Bin' : 'Trash'
export const gbText = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`)
const RISK = { safe: ['Safe', 'Rebuilds or re-downloads by itself'], caution: ['Caution', 'Large re-download, or may hold things you made'], risky: ['Risky', 'May hold your own data'] } as const
// Group colours: CSS variables with light and dark steps (styles.css), checked for colour-blind
// separation. A name or legend always goes with them.
const GROUP_VAR: Record<string, string> = { 'AI tools': 'var(--c-ai)', 'Developer caches': 'var(--c-dev)', 'Biggest folders': 'var(--c-other)' }
const GROUPS = ['AI tools', 'Developer caches', 'Biggest folders']
let lastScan: (ScanResult & { at: number }) | null = null // kept while the window is open

/** The disk as a ring: segments for AI tools, developer caches and everything else used; free space
 *  is the empty track. Hover names a segment in the centre. */
function DiskRing({ total, free, ai, dev }: { total: number; free: number; ai: number; dev: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const used = Math.max(0, total - free)
  const segs = [
    { name: 'AI tools', bytes: ai, color: 'var(--c-ai)' },
    { name: 'Developer caches', bytes: dev, color: 'var(--c-dev)' },
    { name: 'Everything else', bytes: Math.max(0, used - ai - dev), color: 'var(--c-other)' },
  ].filter((s) => s.bytes > 0)
  const r = 52, c = 2 * Math.PI * r, gap = segs.length > 1 ? 2 : 0
  let at = 0
  const h = hover != null ? segs[hover] : null
  return (
    <div class="ring" role="img" aria-label={`Disk: ${gbText(free)} free of ${gbText(total)}; ${segs.map((s) => `${s.name} ${gbText(s.bytes)}`).join(', ')}`}>
      <svg viewBox="0 0 128 128" width="128" height="128">
        <circle cx="64" cy="64" r={r} fill="none" stroke="var(--track)" stroke-width="14" />
        {segs.map((s, i) => {
          const len = (s.bytes / total) * c
          const dash = Math.max(0.5, len - gap)
          const el = (
            <circle key={s.name} cx="64" cy="64" r={r} fill="none" stroke={s.color} stroke-width={hover === i ? 16 : 14}
              stroke-dasharray={`${dash} ${c - dash}`} stroke-dashoffset={-at} transform="rotate(-90 64 64)"
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} style={{ transition: 'stroke-width .15s' }} />
          )
          at += len
          return el
        })}
      </svg>
      <div class="ring-mid">
        {h ? <><b class="num">{gbText(h.bytes)}</b><span>{h.name}</span></> : <><b class="num">{gbText(free)}</b><span>free</span></>}
      </div>
    </div>
  )
}

// The local calendar day, as the tracker writes it (YYYY-MM-DD).
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Free space over the last days: a line with a soft area, the newest value labelled, and a
 *  crosshair with the day and value on hover. */
function FreeTrend({ days }: { days: Day[] }) {
  const [at, setAt] = useState<number | null>(null)
  if (days.length < 2) {
    return <p class="hint chart-empty">The trend starts today: DeviceTally notes your free space once a day{days.length ? ` (today ${gbText(days[0].free)})` : ''}.</p>
  }
  const W = 560, H = 120, pad = { l: 6, r: 6, t: 14, b: 18 }
  const vals = days.map((d) => d.free)
  const lo = Math.min(...vals) * 0.96, hi = Math.max(...vals) * 1.02 || 1
  const x = (i: number) => pad.l + (i / (days.length - 1)) * (W - pad.l - pad.r)
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (H - pad.t - pad.b)
  const line = days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.free).toFixed(1)}`).join('')
  const area = `${line}L${x(days.length - 1).toFixed(1)},${H - pad.b}L${x(0).toFixed(1)},${H - pad.b}Z`
  const last = days[days.length - 1]
  const change = last.free - days[0].free
  const pick = (e: MouseEvent) => {
    const box = (e.currentTarget as SVGElement).getBoundingClientRect()
    const fx = ((e.clientX - box.left) / box.width) * W
    setAt(Math.max(0, Math.min(days.length - 1, Math.round(((fx - pad.l) / (W - pad.l - pad.r)) * (days.length - 1)))))
  }
  const fmtDay = (d: string) => new Date(d + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return (
    <div class="trend">
      <div class="chart-sub">{change >= 0 ? '+' : '−'}{gbText(Math.abs(change))} since {fmtDay(days[0].day)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" class="trend-svg" onMouseMove={pick} onMouseLeave={() => setAt(null)}
        role="img" aria-label={`Free space from ${gbText(days[0].free)} on ${fmtDay(days[0].day)} to ${gbText(last.free)} today`}>
        <path d={area} fill="var(--fill)" />
        <path d={line} fill="none" stroke="var(--fg)" stroke-opacity="0.75" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
        {at != null && <line x1={x(at)} x2={x(at)} y1={pad.t - 6} y2={H - pad.b} stroke="var(--muted)" stroke-width="1" vector-effect="non-scaling-stroke" stroke-dasharray="3 3" />}
      </svg>
      <div class="trend-axis"><span>{fmtDay(days[0].day)} · <b class="num">{gbText(days[0].free)}</b></span><span>{last.day === isoDay(new Date()) ? 'today' : fmtDay(last.day)} · <b class="num">{gbText(last.free)}</b> free</span></div>
      {at != null && <div class="chart-tip" style={{ left: `${(x(at) / W) * 100}%` }}><b class="num">{gbText(days[at].free)}</b> free · {fmtDay(days[at].day)}</div>}
    </div>
  )
}

/** Horizontal bars on one scale, coloured by group, with the size and name beside each. */
function Bars({ rows }: { rows: { key: string; label: string; value: number; group: string; text: string; tip: string }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div class="hbars">
      {rows.map((r) => (
        <div class="hbar" key={r.key} title={r.tip}>
          <span class="hbar-v num">{r.text}</span>
          <span class="hbar-track"><i style={{ width: `${Math.max(1, (r.value / top) * 100)}%`, background: GROUP_VAR[r.group] ?? 'var(--c-other)' }} /></span>
          <span class="hbar-l">{r.label}</span>
        </div>
      ))}
    </div>
  )
}

/** Free X GB: the safe caches, all ticked, then one click moves them to the Bin, one by one. */
function FreeAll({ items, close, moved }: { items: Item[]; close: () => void; moved: (paths: string[], bytes: number, failed: { item: Item; err: string }[]) => void }) {
  const [on, setOn] = useState(() => new Set(items.map((i) => i.path)))
  const [busy, setBusy] = useState<number | null>(null)
  const chosen = items.filter((i) => on.has(i.path))
  const bytes = chosen.reduce((a, i) => a + i.bytes, 0)
  const go = async () => {
    const done: string[] = [], failed: { item: Item; err: string }[] = []
    let freed = 0
    for (const [n, it] of chosen.entries()) {
      setBusy(n + 1)
      try { await invoke('trash_path', { path: it.path }); done.push(it.path); freed += it.bytes } catch (x) { failed.push({ item: it, err: String(x) }) }
    }
    moved(done, freed, failed)
  }
  return (
    <div class="free-all" role="dialog" aria-label="Free space">
      <b>These caches rebuild themselves when needed. Move them to the {BIN}?</b>
      <div class="free-list">
        {items.map((i) => (
          <label key={i.path}>
            <input type="checkbox" checked={on.has(i.path)} disabled={busy != null}
              onChange={(e) => { const s = new Set(on); if (e.currentTarget.checked) s.add(i.path); else s.delete(i.path); setOn(s) }} />
            <span class="num">{gbText(i.bytes)}</span><span>{i.name}</span><span class="hint">{i.about}</span>
          </label>
        ))}
      </div>
      <p class="hint" style={{ margin: 0 }}>Things go to the {BIN} first: you can put them back until you empty it, and the space is freed then.</p>
      <span>
        <button class="btn primary" disabled={!chosen.length || busy != null} onClick={go}>{busy != null ? `Moving ${busy} of ${chosen.length}…` : `Move ${gbText(bytes)} to the ${BIN}`}</button>{' '}
        <button class="btn" disabled={busy != null} onClick={close}>Cancel</button>
      </span>
    </div>
  )
}

/** Move one item to the Bin, with a warning that grows with the risk: a click for safe caches,
 *  ticking "I understand" for caution, and typing the name for risky ones. */
function TrashConfirm({ item, done, cancel }: { item: Item; done: () => void; cancel: () => void }) {
  const [ok, setOk] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ready = item.risk === 'safe' || (ok && (item.risk !== 'risky' || typed.trim() === item.name))
  const go = async () => {
    setBusy(true); setErr('')
    try { await invoke('trash_path', { path: item.path }); done() } catch (x) { setErr(String(x)); setBusy(false) }
  }
  return (
    <div class="trash-confirm" role="alertdialog" aria-label={`Move ${item.name} to the ${BIN}`}>
      <p style={{ margin: 0 }}><b>Move "{item.name}" ({gbText(item.bytes)}) to the {BIN}?</b> You can put it back from the {BIN} until you empty it; the space is freed only then.
        {' '}DeviceTally can't undo this and isn't responsible for anything you remove, so make sure nothing you need is inside. {item.risk === 'safe' ? 'This is a cache that rebuilds itself.' : item.about}</p>
      {item.risk && item.risk !== 'safe' && <label><input type="checkbox" checked={ok} onChange={(e) => setOk(e.currentTarget.checked)} /> I understand{item.risk === 'risky' ? ' this may hold my own data' : ' this may need a large re-download'}</label>}
      {item.risk === 'risky' && <input aria-label="Type the name to confirm" placeholder={`Type "${item.name}" to confirm`} value={typed} onInput={(e) => setTyped(e.currentTarget.value)} />}
      {err && <p class="err" role="alert">{err}</p>}
      <span><button class="btn danger" disabled={!ready || busy} onClick={go}>{busy ? 'Moving…' : `Move to ${BIN}`}</button> <button class="btn" onClick={cancel}>Cancel</button></span>
    </div>
  )
}

export function StorageTab() {
  const [scan, setScan] = useState(lastScan)
  const [days, setDays] = useState<Day[]>(lastScan?.days ?? [])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [disk, setDisk] = useState<{ free: number; total: number } | null>(null)
  const [copied, setCopied] = useState('')
  const [trashing, setTrashing] = useState('')
  const [freeing, setFreeing] = useState(false)
  const [done, setDone] = useState<{ text: string; failed: { item: Item; err: string }[] } | null>(null)
  useEffect(() => {
    invoke<{ disk_free: number; disk_total: number }>('system_stats').then((s) => setDisk({ free: s.disk_free, total: s.disk_total }), () => {})
    invoke<{ days: Day[] }>('storage_history').then((h) => { if (!lastScan) setDays(h.days ?? []) }, () => {})
  }, [])
  const run = async () => {
    setBusy(true); setErr(''); setDone(null)
    try {
      const r = await invoke<ScanResult>('storage_scan')
      lastScan = { ...r, grew: r.grew ?? [], days: r.days ?? [], at: Date.now() }; setScan(lastScan); setDays(lastScan.days)
    } catch (x) { setErr(String(x)) } finally { setBusy(false) }
  }
  const drop = (paths: string[]) => {
    if (!scan) return
    lastScan = { ...scan, items: scan.items.filter((x) => !paths.includes(x.path)) }; setScan(lastScan)
  }
  const items = scan?.items ?? []
  const sum = (g: string) => items.filter((i) => i.group === g).reduce((a, r) => a + r.bytes, 0)
  const safe = items.filter((i) => i.trash && i.risk === 'safe')
  const safeBytes = safe.reduce((a, r) => a + r.bytes, 0)
  const top = [...items].sort((a, b) => b.bytes - a.bytes).slice(0, 8)
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>Storage</h1></div>
      <section class="st-hero">
        <div class="st-hero-grid">
          {disk && disk.total > 0 ? <DiskRing total={disk.total} free={disk.free} ai={sum('AI tools')} dev={sum('Developer caches')} /> : <div class="ring" />}
          <div class="st-answer">
            {scan ? (
              safe.length ? <>
                <div class="st-focal num">{gbText(safeBytes)}</div>
                <div class="st-focal-sub">can be freed safely, in {safe.length} {safe.length === 1 ? 'cache' : 'caches'} that rebuild themselves</div>
              </> : <><div class="st-focal num">0 GB</div><div class="st-focal-sub">to free safely right now: no big caches</div></>
            ) : <>
              <div class="st-focal-sub" style={{ fontSize: '15px' }}>Find what AI models, developer caches and big folders take up, and what's safe to clean.</div>
            </>}
            <div class="st-actions">
              {scan && safe.length > 0 && <button class="btn primary big" disabled={busy || freeing} onClick={() => { setFreeing(true); setDone(null) }}>Free {gbText(safeBytes)}</button>}
              <button class={`btn${scan && safe.length ? '' : ' primary big'}`} disabled={busy} onClick={run}>{busy ? 'Scanning…' : scan ? 'Scan again' : 'Scan this computer'}</button>
            </div>
            {busy && <div class="hint" style={{ margin: '6px 0 0' }}>Up to a minute on a full disk.</div>}
            {disk && <div class="st-legend">
              {scan && <><span><i style={{ background: 'var(--c-ai)' }} />AI tools <b class="num">{gbText(sum('AI tools'))}</b></span>
                <span><i style={{ background: 'var(--c-dev)' }} />Developer caches <b class="num">{gbText(sum('Developer caches'))}</b></span></>}
              <span><i style={{ background: 'var(--c-other)' }} />{scan ? 'Everything else' : 'Used'}</span>
              <span><i class="free-key" />Free <b class="num">{gbText(disk.free)}</b></span>
            </div>}
          </div>
        </div>
        {freeing && <FreeAll items={safe} close={() => setFreeing(false)} moved={(paths, bytes, failed) => {
          setFreeing(false); drop(paths)
          setDone({ text: paths.length ? `✓ Moved ${gbText(bytes)} to the ${BIN}. Empty the ${BIN} to free the space (or put things back from there).` : 'Nothing was moved.', failed })
        }} />}
      </section>
      {done && <div class="banner" role="status"><div style={{ flex: 1 }}><span>{done.text}</span>
        {done.failed.map((f) => <div class="hint" style={{ margin: '4px 0 0' }} key={f.item.path}>✗ {f.item.name}: {f.err} <button class="btn" onClick={() => invoke('reveal_path', { path: f.item.path })}>{IS_MAC ? 'Show in Finder' : 'Show in folder'}</button></div>)}
      </div><button class="btn" onClick={() => setDone(null)}>OK</button></div>}
      {scan && !scan.full_access && (
        <div class="st-access">
          <div><b>Scan everything, with no pop-ups</b><div class="hint" style={{ margin: 0 }}>Without Full Disk Access, DeviceTally skips folders macOS would ask about (Desktop, Documents, Downloads, other apps' data). Allow it once in System Settings, then scan again.</div></div>
          <button class="btn" onClick={() => invoke('open_full_disk_access')}>Open Full Disk Access</button>
        </div>
      )}
      {err && <p class="err" role="alert">{err}</p>}

      <div class="st-charts">
        <section class="chart-card">
          <h2>Free space, last 30 days</h2>
          <FreeTrend days={days} />
        </section>
        {scan && <section class="chart-card">
          <h2>{scan.grew.length ? `Grew since ${new Date(scan.since).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'What grew'}</h2>
          {scan.grew.length
            ? <Bars rows={scan.grew.slice(0, 6).map((g) => ({ key: g.path, label: g.name, value: g.grew, group: g.group, text: `+${gbText(g.grew)}`, tip: `${g.name}: ${gbText(g.bytes - g.grew)} then, ${gbText(g.bytes)} now` }))} />
            : <p class="hint chart-empty">{scan.since ? 'Nothing grew by 100 MB or more since the last scan to compare with.' : 'Scan again in a few days to see what grew: DeviceTally compares with a scan from about a week before.'}</p>}
        </section>}
      </div>

      {scan && top.length > 0 && (
        <section class="chart-card">
          <h2>Biggest places</h2>
          <Bars rows={top.map((i) => ({ key: i.path, label: i.name, value: i.bytes, group: i.group, text: gbText(i.bytes), tip: `${i.group}: ${i.path}` }))} />
          <div class="st-legend" style={{ marginTop: '10px' }}>
            {GROUPS.map((g) => <span key={g}><i style={{ background: GROUP_VAR[g] }} />{g}</span>)}
          </div>
        </section>
      )}

      {scan && (
        <details class="st-all">
          <summary>All {items.length} places, with Show in {IS_MAC ? 'Finder' : 'folder'} and Move to {BIN}</summary>
          {GROUPS.map((g) => {
            const rows = items.filter((i) => i.group === g)
            if (!rows.length) return null
            const biggest = Math.max(1, ...rows.map((r) => r.bytes))
            return (
              <section class="section" key={g}>
                <h2 class="st-h"><span class="st-dot" style={{ background: GROUP_VAR[g] }} />{g}<span class="st-h-size num">{gbText(rows.reduce((a, r) => a + r.bytes, 0))}</span></h2>
                {g === 'Biggest folders' && <p class="hint" style={{ margin: '-4px 0 8px' }}>Folders over 1 GB; they can include the places above.</p>}
                <div class="st-list">
                  {rows.map((r) => (
                    <Fragment key={r.path}><div class="st-row">
                      <div class="st-main">
                        <div class="st-name"><b>{r.name}</b>{r.risk && <span class={`risk ${r.risk}`} title={RISK[r.risk][1]}>{RISK[r.risk][0]}</span>}</div>
                        {r.about && <div class="hint" style={{ margin: 0 }}>{r.about}</div>}
                        <button class="path" title="Copy the path" onClick={() => navigator.clipboard.writeText(r.path).then(() => setCopied(r.path))}>{r.path}{copied === r.path ? '  ✓ copied' : ''}</button>
                      </div>
                      <div class="st-size"><b class="num">{gbText(r.bytes)}</b><div class="st-mini"><i style={{ width: `${(r.bytes / biggest) * 100}%`, background: GROUP_VAR[g] }} /></div></div>
                      <span class="storage-actions">
                        <button class="btn" onClick={() => invoke('reveal_path', { path: r.path })}>{IS_MAC ? 'Show in Finder' : 'Show in folder'}</button>
                        {r.trash && <button class="btn" onClick={() => setTrashing(r.path)}>Move to {BIN}</button>}
                      </span>
                    </div>
                    {trashing === r.path && <TrashConfirm item={r} cancel={() => setTrashing('')} done={() => {
                      setTrashing(''); drop([r.path]); setDone({ text: `✓ "${r.name}" is in the ${BIN}. Empty the ${BIN} to free the space (or put it back from there).`, failed: [] })
                    }} />}
                    </Fragment>
                  ))}
                </div>
              </section>
            )
          })}
          <p class="hint">Move to {BIN} is offered for caches only, never for your documents, app data or the Claude Code transcripts DeviceTally reads. "Safe" items rebuild themselves; check "Risky" ones carefully.</p>
        </details>
      )}
    </div>
  )
}
