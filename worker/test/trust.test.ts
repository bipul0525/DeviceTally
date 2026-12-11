import { SELF, env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { io, watch } from '../src/alerts'
import { nightly } from '../src/nightly'

const BASE = 'https://dt.example'
const EMAIL = 'owner@example.com'
const PASSWORD = 'correct horse battery staple'
const HOOK = 'https://hook.example/dt'
const enc = new TextEncoder()

const call = (path: string, init: RequestInit & { json?: unknown; cookie?: string; key?: string } = {}) => {
  const headers = new Headers(init.headers)
  if (init.json !== undefined) headers.set('content-type', 'application/json')
  if (init.cookie) headers.set('cookie', init.cookie)
  if (init.key) headers.set('authorization', `Bearer ${init.key}`)
  return SELF.fetch(BASE + path, { method: init.json !== undefined ? 'POST' : 'GET', ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body })
}
async function owner() {
  let r = await call('/api/auth/setup', { json: { token: 'test-setup-token', email: EMAIL, password: PASSWORD } })
  if (r.status === 409) r = await call('/api/auth/login', { json: { email: EMAIL, password: PASSWORD } })
  expect(r.status).toBe(200)
  return r.headers.get('set-cookie')!.split(';')[0]
}
async function device(cookie: string, name: string) {
  const { code } = await (await call('/api/devices/enroll', { json: { name }, cookie })).json<{ code: string }>()
  const r = await (await call('/api/v1/enroll', { json: { code } })).json<{ device_id: string; device_key: string }>()
  return { id: r.device_id, key: r.device_key }
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)))
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

/** A tracker's audit log: hash = hex(sha256(prev + JSON)), sig = Ed25519 over the hash bytes. */
async function tracker() {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const pubkey = b64((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer)
  const log: Record<string, unknown>[] = []
  const add = async (action: string, detail: unknown = null) => {
    const seq = log.length + 1
    const prev = (log.at(-1)?.hash as string) ?? ''
    const fields = { seq, prev, at: 1_700_000_000_000 + seq, computer: 'mac', user: 'me', actor: 'user', action, detail }
    const digest = await crypto.subtle.digest('SHA-256', enc.encode(prev + JSON.stringify(fields)))
    const sig = b64(await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, digest))
    log.push({ ...fields, hash: hex(digest), sig })
  }
  return { pubkey, log, add }
}

let sent: { url: string; body: string; headers: Headers }[] = []
const texts = () => sent.filter((s) => s.url === HOOK).map((s) => JSON.parse(s.body).text as string)
const realFetch = io.fetch
beforeEach(async () => {
  sent = []
  io.fetch = async (url, init) => {
    sent.push({ url, body: String(init?.body), headers: new Headers(init?.headers) })
    return new Response('ok')
  }
  await call('/api/settings/global', { method: 'PUT', json: { admin_channels: { webhook: { url: HOOK, secret: 's3cret' } } }, cookie: await owner() })
})
afterEach(() => { io.fetch = realFetch })

describe('audit log', () => {
  it('keeps a valid chain, accepts the same entries again, and lists them newest first', async () => {
    const cookie = await owner()
    const d = await device(cookie, 'Audit Mac')
    const t = await tracker()
    for (const a of ['pause', 'resume', 'update']) await t.add(a, { by: 'test' })
    const up = (entries: unknown[]) => call('/api/v1/audit', { json: { pubkey: t.pubkey, entries }, key: d.key })
    expect(await (await up(t.log.slice(0, 2))).json()).toEqual({ last_seq: 2 })
    expect(await (await up(t.log)).json()).toEqual({ last_seq: 3 })
    const mine = await (await call('/api/v1/audit', { key: d.key })).json<any>()
    expect(mine.verified).toBe(true)
    expect(mine.entries.map((e: any) => e.seq)).toEqual([3, 2, 1])
    expect(mine.entries[0]).toMatchObject({ action: 'update', detail: { by: 'test' }, actor: 'user', computer: 'mac', user: 'me', hash: t.log[2].hash })
    const admin = await (await call(`/api/audit?device=${d.id}`, { cookie })).json<any>()
    expect(admin).toMatchObject({ device_name: 'Audit Mac', verified: true, broken_at: null })
    expect(admin.entries).toHaveLength(3)
    const all = await (await call('/api/audit', { cookie })).json<any>()
    expect(all.entries.find((e: any) => e.device_id === d.id)).toMatchObject({ device_name: 'Audit Mac', verified: true })
    expect((await call('/api/audit')).status).toBe(401)
  })

  it('stops at a bad signature or a gap, marks the device and alerts once', async () => {
    const cookie = await owner()
    const d = await device(cookie, 'Tampered Mac')
    const t = await tracker()
    for (const a of ['pause', 'resume', 'update']) await t.add(a)
    const bad = { ...t.log[1], sig: t.log[0].sig }
    const r = await (await call('/api/v1/audit', { json: { pubkey: t.pubkey, entries: [t.log[0], bad, t.log[2]] }, key: d.key })).json()
    expect(r).toEqual({ last_seq: 1, broken: true })
    const gap = await (await call('/api/v1/audit', { json: { pubkey: t.pubkey, entries: [t.log[2]] }, key: d.key })).json()
    expect(gap).toEqual({ last_seq: 1, broken: true })
    const admin = await (await call(`/api/audit?device=${d.id}`, { cookie })).json<any>()
    expect(admin.verified).toBe(false)
    expect(admin.broken_at).toBeGreaterThan(0)
    expect(admin.entries).toHaveLength(1)
    await vi.waitFor(() => expect(texts()).toEqual(['Tampered Mac: audit log broken after #1']))
  })

  it('pins the first public key; another key is refused', async () => {
    const cookie = await owner()
    const d = await device(cookie, 'Rekeyed Mac')
    const [a, b] = [await tracker(), await tracker()]
    await a.add('pause')
    await b.add('pause')
    expect((await call('/api/v1/audit', { json: { pubkey: a.pubkey, entries: a.log }, key: d.key })).status).toBe(200)
    const r = await call('/api/v1/audit', { json: { pubkey: b.pubkey, entries: b.log }, key: d.key })
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ last_seq: 1, broken: true })
    expect((await (await call(`/api/audit?device=${d.id}`, { cookie })).json<any>()).verified).toBe(false)
  })

  it('refuses a bad key or too many entries', async () => {
    const d = await device(await owner(), 'Bad Mac')
    expect((await call('/api/v1/audit', { json: { pubkey: 'abc', entries: [] }, key: d.key })).status).toBe(400)
    expect((await call('/api/v1/audit', { json: { pubkey: b64(new Uint8Array(32)), entries: Array(501).fill({}) }, key: d.key })).status).toBe(413)
  })
})

describe('approvals', () => {
  it('a computer asks, the admin approves, and the token is signed with the server key', async () => {
    const cookie = await owner()
    const d = await device(cookie, 'Mac Studio')
    const other = await device(cookie, 'Other Mac')
    const { server_pubkey } = await (await call('/api/v1/config', { key: d.key })).json<{ server_pubkey: string }>()
    expect(server_pubkey).toBe((await (await call('/api/v1/config', { key: other.key })).json<any>()).server_pubkey) // made once, kept

    const { id } = await (await call('/api/v1/requests', { json: { action: 'pause', minutes: 120, reason: 'client demo' }, key: d.key })).json<{ id: string }>()
    expect((await (await call('/api/v1/requests', { json: { action: 'pause', minutes: 30 }, key: d.key })).json<any>()).id).toBe(id) // one open request per action
    await vi.waitFor(() => expect(texts()).toEqual(['Mac Studio asks to pause tracking for 2 h: client demo']))
    expect(await (await call(`/api/v1/requests/${id}`, { key: d.key })).json<any>()).toMatchObject({ status: 'pending' })
    expect((await call(`/api/v1/requests/${id}`, { key: other.key })).status).toBe(404)

    const list = await (await call('/api/requests', { cookie })).json<any[]>()
    expect(list[0]).toMatchObject({ id, device_name: 'Mac Studio', action: 'pause', minutes: 120, reason: 'client demo', status: 'pending' })
    expect(await (await call(`/api/requests/${id}`, { json: { approve: true }, cookie })).json()).toEqual({ ok: true, status: 'approved' })
    expect((await call(`/api/requests/${id}`, { json: { approve: false }, cookie })).status).toBe(409)

    const got = await (await call(`/api/v1/requests/${id}`, { key: d.key })).json<{ status: string; token: string; expires_at: number }>()
    expect(got.status).toBe('approved')
    const [p, s] = got.token.split('.')
    const payload = JSON.parse(new TextDecoder().decode(unb64url(p)))
    expect(Object.keys(payload)).toEqual(['id', 'device', 'action', 'minutes', 'exp'])
    expect(payload).toMatchObject({ id, device: d.id, action: 'pause', minutes: 120, exp: got.expires_at })
    expect(payload.exp - Date.now()).toBeGreaterThan(9 * 60_000)
    const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(server_pubkey), (c) => c.charCodeAt(0)), { name: 'Ed25519' }, false, ['verify'])
    expect(await crypto.subtle.verify({ name: 'Ed25519' }, key, unb64url(s), enc.encode(p))).toBe(true)

    const audit = await (await call(`/api/audit?device=${d.id}`, { cookie })).json<any>()
    expect(audit.events[0]).toMatchObject({ action: 'approve', text: 'approved pause for 120 min' })
  })

  it('denies, expires after a day, and checks the input', async () => {
    const cookie = await owner()
    const d = await device(cookie, 'Deny Mac')
    const ask = async (action: string) => (await (await call('/api/v1/requests', { json: { action }, key: d.key })).json<{ id: string }>()).id
    const u = await ask('uninstall')
    await call(`/api/requests/${u}`, { json: { approve: false }, cookie })
    expect(await (await call(`/api/v1/requests/${u}`, { key: d.key })).json()).toMatchObject({ status: 'denied' })
    expect((await (await call(`/api/v1/requests/${u}`, { key: d.key })).json<any>()).token).toBeUndefined()

    const x = await ask('disconnect')
    await env.DB.prepare('UPDATE requests SET created_at = created_at - 25 * 3600000 WHERE id = ?').bind(x).run()
    expect(await (await call(`/api/v1/requests/${x}`, { key: d.key })).json()).toMatchObject({ status: 'expired' })
    expect((await call(`/api/requests/${x}`, { json: { approve: true }, cookie })).status).toBe(409)
    expect(await ask('disconnect')).not.toBe(x) // an expired request doesn't block a new one

    expect((await call('/api/v1/requests', { json: { action: 'format-disk' }, key: d.key })).status).toBe(400)
    expect((await call('/api/v1/requests', { json: { action: 'pause', minutes: -5 }, key: d.key })).status).toBe(400)
    expect((await call(`/api/requests/${u}`, { json: {}, cookie })).status).toBe(400)
    expect((await call('/api/requests/nope', { json: { approve: true }, cookie })).status).toBe(404)
  })
})

describe('silence is an alert', () => {
  it('alerts once when a computer goes quiet, with the reason, and once when it is back', async () => {
    const cookie = await owner()
    const d = await device(cookie, 'MacBook Pro')
    await call('/api/v1/health', { json: { server_blocked: true, hooks: 'user' }, key: d.key })
    const now = Date.now()
    await env.DB.prepare('UPDATE devices SET last_seen = ?, health_at = ? WHERE id = ?').bind(now - 2 * 3600_000, now - 2 * 3600_000, d.id).run()
    await watch(env.DB, now)
    await watch(env.DB, now + 15 * 60_000)
    expect(texts()).toEqual(['MacBook Pro silent for 2 h · reason: server blocked'])
    const listed = async () => (await (await call('/api/devices', { cookie })).json<any[]>()).find((x) => x.id === d.id)
    expect((await listed()).silent_since).toBe(now - 2 * 3600_000)

    expect((await call('/api/v1/config', { key: d.key })).status).toBe(200)
    await vi.waitFor(() => expect(texts()).toContain('MacBook Pro back online after 2 h'))
    const back = await listed()
    expect(back.silent_since).toBeNull()
    expect(back.silent_alerted_at).toBeUndefined()
    expect(back.checkins).toHaveLength(24)
    expect(back.checkins[23]).toBe(true)
    await call('/api/v1/config', { key: d.key })
    expect(texts().filter((t) => t.includes('back online'))).toHaveLength(1)
  })

  it('respects checkin_alert_minutes and skips disconnected computers', async () => {
    const cookie = await owner()
    await call('/api/settings/global', { method: 'PUT', json: { checkin_alert_minutes: 240, admin_channels: { webhook: { url: HOOK } } }, cookie })
    const d = await device(cookie, 'Quiet Mac')
    const gone = await device(cookie, 'Gone Mac')
    const now = Date.now()
    await env.DB.prepare('UPDATE devices SET last_seen = ? WHERE id IN (?, ?)').bind(now - 3 * 3600_000, d.id, gone.id).run()
    await call(`/api/devices/${gone.id}`, { method: 'PATCH', json: { revoked: true }, cookie })
    await watch(env.DB, now)
    expect(texts().filter((t) => t.includes('Quiet Mac') || t.includes('Gone Mac'))).toEqual([])
    await watch(env.DB, now + 2 * 3600_000)
    expect(texts().filter((t) => t.includes('Quiet Mac') || t.includes('Gone Mac'))).toEqual(['Quiet Mac silent for 5 h'])
  })

  it('tests the admin channels, signing the webhook', async () => {
    const cookie = await owner()
    const r = await (await call('/api/admin-channels/test', { json: {}, cookie })).json<any>()
    expect(r).toEqual({ ok: true, results: { webhook: 'ok' } })
    const hook = sent.find((s) => s.url === HOOK)!
    const key = await crypto.subtle.importKey('raw', enc.encode('s3cret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    expect(hook.headers.get('x-devicetally-signature')).toBe(`sha256=${hex(await crypto.subtle.sign('HMAC', key, enc.encode(hook.body)))}`)
    expect(JSON.parse(hook.body)).toMatchObject({ event: 'test', text: 'DeviceTally test alert' })
    await call('/api/settings/global', { method: 'PUT', json: {}, cookie })
    expect((await call('/api/admin-channels/test', { json: {}, cookie })).status).toBe(400)
  })

  it('nightly keeps 7 days of check-in hours', async () => {
    const hour = Math.floor(Date.now() / 3600_000)
    await env.DB.prepare('INSERT INTO checkins (hour, device_id) VALUES (?, ?), (?, ?)').bind(hour - 8 * 24, 'old', hour - 24, 'recent').run()
    await nightly(env.DB)
    const left = (await env.DB.prepare(`SELECT device_id FROM checkins WHERE device_id IN ('old', 'recent')`).all()).results.map((r) => r.device_id)
    expect(left).toEqual(['recent'])
  })
})
