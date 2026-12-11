// DeviceTally 2.0 trust: each computer's signed audit log, and approvals (pause, uninstall,
// disconnect) answered with a token signed by the server's own Ed25519 key.
import { Hono } from 'hono'
import type { Env } from './auth'
import { adminAlert, background, globalSettings, send } from './alerts'
import { b64url } from './crypto'

const ED = { name: 'Ed25519' }
const DAY = 24 * 3600_000
const TOKEN_MS = 10 * 60_000
const MAX_ENTRIES = 500
const ACTIONS = ['pause', 'uninstall', 'disconnect']
const enc = new TextEncoder()

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)))
const unb64 = (s: unknown) => {
  try { return typeof s === 'string' ? Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) : null } catch { return null }
}
const unhex = (s: unknown) => (typeof s === 'string' && /^[0-9a-f]{64}$/i.test(s) ? Uint8Array.from(s.match(/../g)!, (h) => parseInt(h, 16)) : null)

// --- The server's signing key: made on first need, kept in the database. ---
async function serverKey(db: D1Database) {
  const get = () => db.prepare('SELECT private_jwk, public_raw FROM server_keys WHERE id = 1').first<{ private_jwk: string; public_raw: string }>()
  const k = await get()
  if (k) return k
  const pair = (await crypto.subtle.generateKey(ED, true, ['sign', 'verify'])) as CryptoKeyPair
  const jwk = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey))
  const raw = b64((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer)
  // Two first requests at once: the first insert wins and both use it.
  await db.prepare('INSERT OR IGNORE INTO server_keys (id, private_jwk, public_raw) VALUES (1, ?, ?)').bind(jwk, raw).run()
  return (await get())!
}
export const serverPublicKey = async (db: D1Database) => (await serverKey(db)).public_raw

/** base64url(JSON payload) + "." + base64url(Ed25519 signature over the ASCII bytes of the first part). */
export async function signToken(db: D1Database, payload: { id: string; device: string; action: string; minutes: number; exp: number }) {
  const key = await crypto.subtle.importKey('jwk', JSON.parse((await serverKey(db)).private_jwk), ED, false, ['sign'])
  const p = b64url(enc.encode(JSON.stringify(payload)))
  return `${p}.${b64url(await crypto.subtle.sign(ED, key, enc.encode(p)))}`
}

const hours = (m: number) => (m % 60 ? `${m} min` : `${m / 60} h`)

type Entry = { seq: number; prev: string; hash: string; at?: number; computer?: string; user?: string; actor?: string; action?: string; detail?: unknown; sig: string }
const ENTRY_COLS = 'seq, prev, hash, at, received_at, actor, action, detail, sig, computer, user'
const entries = (rows: Record<string, unknown>[]) => rows.map((r) => ({ ...r, detail: r.detail == null ? null : JSON.parse(r.detail as string), ...('verified' in r ? { verified: !!r.verified } : {}) }))

// --- Device routes (/api/v1, device key) ---
export const deviceTrust = new Hono<Env>()

deviceTrust.post('/audit', async (c) => {
  const db = c.env.DB
  const id = c.get('deviceId')
  const now = Date.now()
  const body = await c.req.json<{ pubkey?: string; entries?: Entry[] }>().catch(() => null)
  if (!body || !Array.isArray(body.entries)) return c.json({ error: 'bad_request' }, 400)
  if (body.entries.length > MAX_ENTRIES) return c.json({ error: 'batch_too_large', max: MAX_ENTRIES }, 413)
  const raw = unb64(body.pubkey)
  if (raw?.length !== 32) return c.json({ error: 'bad_pubkey' }, 400)
  const pubkey = b64(raw)
  const seqs = body.entries.map((e) => Number(e?.seq))
  const [dev, top, olds] = await db.batch([
    db.prepare('SELECT name, audit_pubkey FROM devices WHERE id = ?').bind(id),
    db.prepare('SELECT seq, hash FROM audit WHERE device_id = ? ORDER BY seq DESC LIMIT 1').bind(id),
    db.prepare('SELECT seq, hash FROM audit WHERE device_id = ? AND seq IN (SELECT value FROM json_each(?))').bind(id, JSON.stringify(seqs)),
  ])
  const d = dev.results[0] as { name: string; audit_pubkey: string | null }
  const t = top.results[0] as { seq: number; hash: string } | undefined
  let last = t?.seq ?? 0
  let lastHash = t?.hash ?? ''
  const stored = new Map((olds.results as { seq: number; hash: string }[]).map((r) => [r.seq, r.hash]))

  const broken = async (stmts: D1PreparedStatement[], status: 200 | 409) => {
    stmts.push(db.prepare('UPDATE devices SET audit_broken_at = ? WHERE id = ? AND audit_broken_at IS NULL').bind(now, id))
    const res = await db.batch(stmts)
    if (res.at(-1)!.meta.changes) background(c, adminAlert(db, { event: 'audit_broken', computer: d.name, text: `${d.name}: audit log broken after #${last}` }))
    return c.json({ last_seq: last, broken: true }, status)
  }
  // A different key than the one pinned: the log was replaced. Kept as it was, and marked.
  if (d.audit_pubkey && d.audit_pubkey !== pubkey) return broken([], 409)

  const key = await crypto.subtle.importKey('raw', raw, ED, false, ['verify'])
  const verify = async (e: Entry) => {
    const hash = unhex(e.hash), sig = unb64(e.sig)
    try { return !!hash && !!sig && (await crypto.subtle.verify(ED, key, sig, hash)) } catch { return false }
  }
  const good: Entry[] = []
  let ok = true
  for (const e of body.entries) {
    if (!e || typeof e !== 'object') { ok = false; break }
    const seq = Number(e.seq)
    // Already stored: the same entry again is fine; a different one rewrites history.
    if (stored.has(seq)) { if (stored.get(seq) === e.hash) continue; ok = false; break }
    if (seq !== last + 1 || e.prev !== lastHash || !(await verify(e))) { ok = false; break }
    good.push(e)
    last = seq
    lastHash = e.hash
  }
  const stmts: D1PreparedStatement[] = []
  if (!d.audit_pubkey) stmts.push(db.prepare('UPDATE devices SET audit_pubkey = ? WHERE id = ? AND audit_pubkey IS NULL').bind(pubkey, id))
  if (good.length) {
    stmts.push(db.prepare(
      `INSERT OR IGNORE INTO audit (device_id, ${ENTRY_COLS})
       SELECT ?1, j.value->>'seq', j.value->>'prev', j.value->>'hash', j.value->>'at', ?2, j.value->>'actor', j.value->>'action', j.value->'detail',
              j.value->>'sig', j.value->>'computer', j.value->>'user'
       FROM json_each(?3) j`,
    ).bind(id, now, JSON.stringify(good)))
  }
  if (!ok) return broken(stmts, 200)
  if (stmts.length) await db.batch(stmts)
  return c.json({ last_seq: last })
})

deviceTrust.get('/audit', async (c) => {
  const db = c.env.DB
  const id = c.get('deviceId')
  const [dev, rows] = await db.batch([
    db.prepare('SELECT audit_broken_at FROM devices WHERE id = ?').bind(id),
    db.prepare(`SELECT ${ENTRY_COLS} FROM audit WHERE device_id = ? ORDER BY seq DESC LIMIT ?`).bind(id, MAX_ENTRIES),
  ])
  const broken_at = (dev.results[0] as { audit_broken_at: number | null }).audit_broken_at
  return c.json({ verified: !broken_at, broken_at, entries: entries(rows.results as Record<string, unknown>[]) })
})

deviceTrust.post('/requests', async (c) => {
  const db = c.env.DB
  const id = c.get('deviceId')
  const now = Date.now()
  const { action, minutes, reason } = await c.req.json<{ action?: string; minutes?: number | null; reason?: string | null }>().catch(() => ({}) as Record<string, undefined>)
  if (!ACTIONS.includes(action!)) return c.json({ error: 'bad_action' }, 400)
  const mins = minutes == null ? null : Number(minutes)
  if (mins !== null && !(Number.isInteger(mins) && mins > 0)) return c.json({ error: 'bad_minutes' }, 400)
  const why = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 500) : null
  // One open request per computer and action: asking again returns it.
  const open = await db.prepare(`SELECT id FROM requests WHERE device_id = ? AND action = ? AND status = 'pending' AND created_at >= ?`).bind(id, action, now - DAY).first<{ id: string }>()
  if (open) return c.json({ id: open.id })
  const rid = crypto.randomUUID()
  const [, dev] = await db.batch([
    db.prepare('INSERT INTO requests (id, device_id, action, minutes, reason, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(rid, id, action, mins, why, now, now + DAY),
    db.prepare('SELECT name FROM devices WHERE id = ?').bind(id),
  ])
  const name = (dev.results[0] as { name: string }).name
  const asks = action === 'pause' ? `pause tracking${mins ? ` for ${hours(mins)}` : ''}` : action === 'uninstall' ? 'uninstall tracking' : 'disconnect from DeviceTally'
  background(c, adminAlert(db, { event: 'request', computer: name, text: `${name} asks to ${asks}${why ? `: ${why}` : ''}` }))
  return c.json({ id: rid })
})

// A request nobody answered within a day has expired.
const status = (t = '') => `CASE WHEN ${t}status = 'pending' AND ${t}created_at < ? THEN 'expired' ELSE ${t}status END AS status`

deviceTrust.get('/requests/:id', async (c) => {
  const r = await c.env.DB.prepare(`SELECT ${status()}, token, expires_at FROM requests WHERE id = ? AND device_id = ?`)
    .bind(Date.now() - DAY, c.req.param('id'), c.get('deviceId')).first<{ status: string; token: string | null; expires_at: number | null }>()
  if (!r) return c.json({ error: 'not_found' }, 404)
  return c.json({ status: r.status, token: r.token ?? undefined, expires_at: r.expires_at ?? undefined })
})

// --- Owner routes (/api, owner session) ---
export const ownerTrust = new Hono<Env>()

ownerTrust.get('/audit', async (c) => {
  const db = c.env.DB
  const device = c.req.query('device')
  const limit = Math.min(MAX_ENTRIES, Math.max(1, Number(c.req.query('limit')) || 200))
  if (device) {
    const [dev, rows, events] = await db.batch([
      db.prepare('SELECT name, audit_broken_at FROM devices WHERE id = ?').bind(device),
      db.prepare(`SELECT ${ENTRY_COLS} FROM audit WHERE device_id = ? ORDER BY seq DESC LIMIT ?`).bind(device, limit),
      db.prepare('SELECT at, action, text FROM server_events WHERE device_id = ? ORDER BY at DESC LIMIT ?').bind(device, limit),
    ])
    const d = dev.results[0] as { name: string; audit_broken_at: number | null } | undefined
    if (!d) return c.json({ error: 'not_found' }, 404)
    return c.json({ device_id: device, device_name: d.name, verified: !d.audit_broken_at, broken_at: d.audit_broken_at, entries: entries(rows.results as Record<string, unknown>[]), events: events.results })
  }
  const [rows, events] = await db.batch([
    db.prepare(`SELECT a.device_id, d.name AS device_name, d.audit_broken_at IS NULL AS verified, ${ENTRY_COLS.split(', ').map((x) => `a.${x}`).join(', ')}
                FROM audit a JOIN devices d ON d.id = a.device_id ORDER BY a.at DESC LIMIT ?`).bind(limit),
    db.prepare('SELECT e.at, e.device_id, d.name AS device_name, e.action, e.text FROM server_events e JOIN devices d ON d.id = e.device_id ORDER BY e.at DESC LIMIT ?').bind(limit),
  ])
  return c.json({ entries: entries(rows.results as Record<string, unknown>[]), events: events.results })
})

ownerTrust.get('/requests', async (c) => {
  const db = c.env.DB
  const cutoff = Date.now() - DAY
  const cols = `r.id, r.device_id, d.name AS device_name, r.action, r.minutes, r.reason, r.created_at, ${status('r.')}, r.decided_at, r.expires_at`
  const [open, decided] = await db.batch([
    db.prepare(`SELECT ${cols} FROM requests r LEFT JOIN devices d ON d.id = r.device_id WHERE r.status = 'pending' AND r.created_at >= ? ORDER BY r.created_at DESC`).bind(cutoff, cutoff),
    db.prepare(`SELECT ${cols} FROM requests r LEFT JOIN devices d ON d.id = r.device_id WHERE NOT (r.status = 'pending' AND r.created_at >= ?) ORDER BY r.created_at DESC LIMIT 50`).bind(cutoff, cutoff),
  ])
  return c.json([...open.results, ...decided.results])
})

ownerTrust.post('/requests/:id', async (c) => {
  const db = c.env.DB
  const now = Date.now()
  const { approve } = await c.req.json<{ approve?: unknown }>().catch(() => ({}) as { approve?: unknown })
  if (typeof approve !== 'boolean') return c.json({ error: 'bad_request' }, 400)
  const r = await db.prepare(`SELECT id, device_id, action, minutes, ${status()} FROM requests WHERE id = ?`).bind(now - DAY, c.req.param('id'))
    .first<{ id: string; device_id: string; action: string; minutes: number | null; status: string }>()
  if (!r) return c.json({ error: 'not_found' }, 404)
  if (r.status !== 'pending') return c.json({ error: 'not_pending', status: r.status }, 409)
  const decision = approve ? 'approved' : 'denied'
  const exp = approve ? now + TOKEN_MS : null
  const token = exp ? await signToken(db, { id: r.id, device: r.device_id, action: r.action, minutes: r.minutes ?? 0, exp }) : null
  await db.batch([
    db.prepare(`UPDATE requests SET status = ?, decided_at = ?, expires_at = coalesce(?, expires_at), token = ? WHERE id = ? AND status = 'pending'`).bind(decision, now, exp, token, r.id),
    db.prepare('INSERT INTO server_events (at, device_id, action, text) VALUES (?, ?, ?, ?)')
      .bind(now, r.device_id, approve ? 'approve' : 'deny', `${decision} ${r.action === 'pause' && r.minutes ? `pause for ${r.minutes} min` : r.action}`),
  ])
  return c.json({ ok: true, status: decision })
})

ownerTrust.post('/admin-channels/test', async (c) => {
  const results = await send((await globalSettings(c.env.DB)).admin_channels, { event: 'test', text: 'DeviceTally test alert' })
  if (!Object.keys(results).length) return c.json({ error: 'no_channels' }, 400)
  return c.json({ ok: Object.values(results).every((r) => r === 'ok'), results })
})
