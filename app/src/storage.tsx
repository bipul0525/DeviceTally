// Storage tab (docs/dev/DESIGN.md, "Storage tab"): one answer and one action first (a disk ring and
// "X GB can be freed safely" with Free X GB), then charts: free space over 30 days, what grew since
// about a week ago, the biggest places; the full list folded below. Scans and history come from the
// tracker (`devicetally storage`), the same as in the terminal.
import { invoke } from '@tauri-apps/api/core'
import { Fragment } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { Card, Chip, INK_BAR, Share } from './ui'
import { RankRows, Rings, Trend } from './charts'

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
const GROUP_VAR: Record<string, string> = { 'AI tools': 'var(--c-work)', 'Developer caches': 'var(--c-wait)', 'Biggest folders': 'var(--c-other)' }
const GROUPS = ['AI tools', 'Developer caches', 'Biggest folders']
// The last scan is kept (a few kilobytes), so the screen opens on its answer and the menu-bar
// Disk panel can say what could be freed; it is done again when it is a day old.
const KEPT = 'dt-storage-scan'
type Kept = ScanResult & { at: number }
const keep = (v: Kept | null) => { try { if (v) localStorage.setItem(KEPT, JSON.stringify(v)); else localStorage.removeItem(KEPT) } catch { /* not kept: scanned again next time */ } }
const kept = (): Kept | null => { try { const v = JSON.parse(localStorage.getItem(KEPT) ?? 'null'); return v && Array.isArray(v.items) && typeof v.at === 'number' ? v : null } catch { return null } }
/** What the last scan found that is safe to free (for the Disk panel): its size, how many, and when. */
export const freeable = () => { const v = kept(); if (!v) return null; const safe = v.items.filter((i) => i.trash && i.risk === 'safe'); return { bytes: safe.reduce((a, r) => a + r.bytes, 0), count: safe.length, at: v.at } }
const since = (t: number) => { const m = (Date.now() - t) / 60000; return m < 2 ? 'just now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }
let lastScan = kept()
// The scan that is running, if one is: leaving the tab and coming back joins it instead of starting another.
let scanning: Promise<void> | null = null

/** How full the disk is: one ring (used of total) with the free space in its centre. */
function DiskRing({ total, free }: { total: number; free: number }) {
  return <Rings size={124} label={`Disk: ${gbText(free)} free of ${gbText(total)}`} rings={[{ value: total ? (total - free) / total : 0, title: `${gbText(total - free)} used of ${gbText(total)}` }]}><b class="st-ring-num">{gbText(free)}</b><small>free</small></Rings>
}

// The local calendar day, as the tracker writes it (YYYY-MM-DD).
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fmtDay = (d: string) => new Date(d + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** A risk as a chip with a dot: safe green, caution amber, risky red. */
const RiskChip = ({ risk }: { risk: Risk }) => !risk ? null : (
  <Chip color={RISK_COLOR[risk]} title={RISK[risk][1]}><i class="dot" style={{ background: RISK_COLOR[risk] }} />{RISK[risk][0]}</Chip>
)
const RISK_COLOR = { safe: 'var(--c-done)', caution: 'var(--c-wait)', risky: 'var(--c-bad)' } as const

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
    <div class="st-sheet" role="dialog" aria-label="Free space">
      <b>These caches rebuild themselves when needed. Move them to the {BIN}?</b>
      <div class="rows">
        {items.map((i) => (
          <label class="st-pick" key={i.path}>
            <input type="checkbox" class="check" checked={on.has(i.path)} disabled={busy != null}
              onChange={(e) => { const s = new Set(on); if (e.currentTarget.checked) s.add(i.path); else s.delete(i.path); setOn(s) }} />
            <span class="clip"><b>{i.name}</b>{i.about && <span class="quiet clip">{i.about}</span>}</span><b class="num">{gbText(i.bytes)}</b>
          </label>
        ))}
      </div>
      <span class="quiet">Things go to the {BIN} first: you can put them back until you empty it, and the space is freed then.</span>
      <span class="btn-row">
        <button class="btn primary" disabled={!chosen.length || busy != null} onClick={go}>{busy != null ? `Moving ${busy} of ${chosen.length}…` : `Move ${gbText(bytes)} to the ${BIN}`}</button>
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
    <div class="st-sheet danger" role="alertdialog" aria-label={`Move ${item.name} to the ${BIN}`}>
      <span><b>Move "{item.name}" ({gbText(item.bytes)}) to the {BIN}?</b> <RiskChip risk={item.risk} /></span>
      <span class="quiet">You can put it back from the {BIN} until you empty it; the space is freed only then. DeviceTally can't undo this and isn't responsible for what you remove. {item.risk === 'safe' ? 'This is a cache that rebuilds itself.' : item.about}</span>
      {item.risk && item.risk !== 'safe' && <label class="st-pick"><input type="checkbox" class="check" checked={ok} onChange={(e) => setOk(e.currentTarget.checked)} /><span>I understand{item.risk === 'risky' ? ' this may hold my own data' : ' this may need a large re-download'}</span></label>}
      {item.risk === 'risky' && <input class="in" aria-label="Type the name to confirm" placeholder={`Type "${item.name}" to confirm`} value={typed} onInput={(e) => setTyped(e.currentTarget.value)} />}
      {err && <div class="notice bad" role="alert"><span>{err}</span></div>}
      <span class="btn-row"><button class="btn danger" disabled={!ready || busy} onClick={go}>{busy ? 'Moving…' : `Move to ${BIN}`}</button><button class="btn" onClick={cancel}>Cancel</button></span>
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
    scanning ??= invoke<ScanResult>('storage_scan').then((r) => { lastScan = { ...r, grew: r.grew ?? [], days: r.days ?? [], at: Date.now() }; keep(lastScan) }).finally(() => { scanning = null })
    try { await scanning; if (lastScan) { setScan(lastScan); setDays(lastScan.days) } } catch (x) { setErr(String(x)) } finally { setBusy(false) }
  }
  // Nothing to press first: it scans when there is no scan yet, or the last one is a day old
  // (without Full Disk Access the scan never enters a folder macOS would ask about).
  useEffect(() => { if (scanning || !lastScan || Date.now() - lastScan.at > 86_400_000) run() }, [])
  const drop = (paths: string[]) => {
    if (!scan) return
    lastScan = { ...scan, items: scan.items.filter((x) => !paths.includes(x.path)) }; setScan(lastScan); keep(lastScan)
  }
  const items = scan?.items ?? []
  const sum = (g: string) => items.filter((i) => i.group === g).reduce((a, r) => a + r.bytes, 0)
  const safe = items.filter((i) => i.trash && i.risk === 'safe')
  const safeBytes = safe.reduce((a, r) => a + r.bytes, 0)
  const top = [...items].sort((a, b) => b.bytes - a.bytes).slice(0, 8)
  const used = disk ? Math.max(0, disk.total - disk.free) : 0
  const ai = sum('AI tools'), dev = sum('Developer caches')
  const change = days.length > 1 ? days[days.length - 1].free - days[0].free : 0
  const lo = days.length ? Math.min(...days.map((d) => d.free)) : 0, hi = days.length ? Math.max(...days.map((d) => d.free)) : 0
  const floor = Math.max(0, lo - (hi - lo) * 0.35)
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>Storage</h1>
        {scan && <><span class="stat-label">Scanned {since(scan.at)}</span><button class="btn" disabled={busy} onClick={run}>{busy ? 'Scanning…' : 'Scan again'}</button></>}</div>
      <Card label={disk ? `${gbText(disk.free)} free of ${gbText(disk.total)}` : 'This disk'}
        take={scan ? (safe.length ? `${gbText(safeBytes)} can be freed safely, in ${safe.length} ${safe.length === 1 ? 'cache' : 'caches'}` : 'Nothing big to free safely right now') : 'Find what AI models, developer caches and big folders take up'}
        right={scan ? (safe.length > 0 ? <button class="btn primary" disabled={busy || freeing} onClick={() => { setFreeing(true); setDone(null) }}>Free {gbText(safeBytes)}</button> : undefined)
          : <button class="btn primary" disabled={busy} onClick={run}>{busy ? 'Scanning…' : 'Scan this computer'}</button>}>
        <div class="st-hero2">
          {disk && disk.total > 0 ? <DiskRing total={disk.total} free={disk.free} /> : <div style={{ width: 124 }} />}
          <div class="st-answer2">
            {disk && disk.total > 0 && <Share value={gbText} parts={scan ? [
              { label: 'AI tools', value: ai, color: 'var(--c-work)' },
              { label: 'Developer caches', value: dev, color: 'var(--c-wait)' },
              { label: 'Everything else', value: Math.max(0, used - ai - dev), color: 'var(--c-other)' },
              { label: 'Free', value: disk.free, color: 'var(--track)' },
            ] : [{ label: 'Used', value: used, color: 'var(--c-other)' }, { label: 'Free', value: disk.free, color: 'var(--track)' }]} />}
            {busy && <span class="quiet">Scanning: up to a minute on a full disk.</span>}
            {!scan && !busy && <span class="quiet">Shows what's safe to clean, and moves only caches to the {BIN}.</span>}
          </div>
        </div>
        {freeing && <FreeAll items={safe} close={() => setFreeing(false)} moved={(paths, bytes, failed) => {
          setFreeing(false); drop(paths)
          setDone({ text: paths.length ? `Moved ${gbText(bytes)} to the ${BIN}. Empty the ${BIN} to free the space, or put things back from there.` : 'Nothing was moved.', failed })
        }} />}
      </Card>
      {done && <div class={`notice ${done.failed.length ? 'col' : 'good'}`} role="status"><span>{done.text}
        {done.failed.map((f) => <span class="st-fail" key={f.item.path}>{f.item.name} wasn't moved: {f.err} <button class="link-btn" onClick={() => invoke('reveal_path', { path: f.item.path })}>{IS_MAC ? 'Show in Finder' : 'Show in folder'}</button></span>)}
      </span><button class="btn" onClick={() => setDone(null)}>OK</button></div>}
      {scan && !scan.full_access && (
        <div class="notice"><i class="dot" style={{ background: 'var(--c-wait)' }} /><span><b>Scan everything, with no pop-ups.</b> <span class="quiet" style={{ display: 'inline' }}>Without Full Disk Access, folders macOS would ask about are skipped. Allow it once, then scan again.</span></span>
          <button class="btn" onClick={() => invoke('open_full_disk_access')}>Open Full Disk Access</button></div>
      )}
      {err && <div class="notice bad" role="alert"><span>{err}</span></div>}

      <div class="grid">
        {/* Drawn over the range it moved in (not from zero), so a change of a few GB on a large disk shows. */}
        <Card span={scan ? 7 : 12} label="Free space, last 30 days" take={days.length > 1 ? `${change >= 0 ? 'Up' : 'Down'} ${gbText(Math.abs(change))} since ${fmtDay(days[0].day)}` : 'The trend starts today'}>
          {days.length > 1 ? <div class="chart-foot">
            <Trend values={days.map((d) => d.free - floor)} height={120} color={INK_BAR} label={`Free space from ${gbText(days[0].free)} to ${gbText(days[days.length - 1].free)}`} format={(_, i) => `${fmtDay(days[i].day)} · ${gbText(days[i].free)} free`} />
            <div class="ends"><span>{fmtDay(days[0].day)}</span><span>{days[days.length - 1].day === isoDay(new Date()) ? 'Today' : fmtDay(days[days.length - 1].day)}</span></div>
          </div> : <span class="quiet">DeviceTally notes your free space once a day{days.length ? `; today ${gbText(days[0].free)}` : ''}.</span>}
        </Card>
        {scan && <Card span={5} label={scan.grew.length ? `Grew since ${new Date(scan.since).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'What grew'}
          take={scan.grew.length ? `${gbText(scan.grew.reduce((a, g) => a + g.grew, 0))} more in ${scan.grew.length} ${scan.grew.length === 1 ? 'place' : 'places'}` : 'Nothing grew much'}>
          {scan.grew.length
            ? <RankRows color="var(--c-wait)" items={scan.grew.slice(0, 6).map((g) => ({ key: g.path, label: g.name, value: g.grew, text: `+${gbText(g.grew)}`, title: `${g.name}: ${gbText(g.bytes - g.grew)} then, ${gbText(g.bytes)} now` }))} />
            : <span class="quiet">{scan.since ? 'Nothing grew by 100 MB or more since the scan to compare with.' : 'Scan again in a few days: DeviceTally compares with a scan from about a week before.'}</span>}
        </Card>}
      </div>

      {scan && top.length > 0 && (
        <Card label="Biggest places" take={`The biggest is ${top[0].name}, ${gbText(top[0].bytes)}`}>
          <RankRows items={top.map((i) => ({ key: i.path, title: `${i.group}: ${i.path}`, value: i.bytes, text: gbText(i.bytes),
            label: <>{i.name}<span class="quiet">{i.group}</span><RiskChip risk={i.risk} /></> }))} />
        </Card>
      )}

      {scan && (
        <details class="card">
          <summary>All {items.length} places, with Show in {IS_MAC ? 'Finder' : 'folder'} and Move to {BIN}</summary>
          {GROUPS.map((g) => {
            const rows = items.filter((i) => i.group === g)
            if (!rows.length) return null
            const biggest = Math.max(1, ...rows.map((r) => r.bytes))
            return (
              <section class="st-group" key={g}>
                <div class="sub-head st-gh"><i class="dot" style={{ background: GROUP_VAR[g] }} />{g}<b class="num">{gbText(rows.reduce((a, r) => a + r.bytes, 0))}</b></div>
                {g === 'Biggest folders' && <span class="quiet">Folders over 1 GB; they can include the places above.</span>}
                <div class="rows">
                  {rows.map((r) => (
                    <Fragment key={r.path}><div class="st-row2">
                      <div class="st-main">
                        <div class="st-name2"><b>{r.name}</b><RiskChip risk={r.risk} /></div>
                        {r.about && <span class="quiet">{r.about}</span>}
                        <button class="path" title="Copy the path" onClick={() => navigator.clipboard.writeText(r.path).then(() => setCopied(r.path))}>{r.path}{copied === r.path ? '  · copied' : ''}</button>
                      </div>
                      <span class="fill-cell"><i class="rank-fill" style={{ width: `${(r.bytes / biggest) * 100}%`, background: GROUP_VAR[g] }} /><span /><b class="num">{gbText(r.bytes)}</b></span>
                      <span class="btn-row">
                        <button class="btn" onClick={() => invoke('reveal_path', { path: r.path })}>{IS_MAC ? 'Show in Finder' : 'Show in folder'}</button>
                        {r.trash && <button class="btn" onClick={() => setTrashing(r.path)}>Move to {BIN}</button>}
                      </span>
                    </div>
                    {trashing === r.path && <TrashConfirm item={r} cancel={() => setTrashing('')} done={() => {
                      setTrashing(''); drop([r.path]); setDone({ text: `"${r.name}" is in the ${BIN}. Empty the ${BIN} to free the space, or put it back from there.`, failed: [] })
                    }} />}
                    </Fragment>
                  ))}
                </div>
              </section>
            )
          })}
          <span class="quiet">Move to {BIN} is offered for caches only, never for your documents, app data or the Claude Code transcripts DeviceTally reads. Safe items rebuild themselves; check risky ones carefully.</span>
        </details>
      )}
    </div>
  )
}
