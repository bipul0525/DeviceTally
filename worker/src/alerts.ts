// Alerts to the admin (global settings `admin_channels`, the same shapes as the app's channels.json),
// and "silence is an alert": a computer that stopped checking in.
import type { Context, MiddlewareHandler } from 'hono'
import type { Env } from './auth'

export type Channels = {
  telegram?: { token?: string; chat?: string }
  ntfy?: { server?: string; topic?: string; token?: string }
  slack?: { url?: string }
  discord?: { url?: string }
  webhook?: { url?: string; secret?: string }
}
export type Alert = { event: 'silent' | 'back_online' | 'audit_broken' | 'request' | 'test'; computer?: string; text: string }

/** The network, replaceable in tests. */
export const io = { fetch: (input: string, init?: RequestInit) => fetch(input, init) }

const enc = new TextEncoder()
const HOUR = 3600_000

export async function globalSettings(db: D1Database): Promise<Record<string, any>> {
  return JSON.parse((await db.prepare(`SELECT json FROM settings WHERE scope = 'global' AND scope_id = ''`).first<string>('json')) ?? '{}')
}

async function hmacHex(secret: string, body: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body)))].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Sends one alert to every configured channel. Returns what each said: 'ok' or the error. */
export async function send(ch: Channels | undefined, a: Alert, now = Date.now()) {
  const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const posts: [string, string, RequestInit][] = []
  const { telegram: t, ntfy: n, slack, discord, webhook: w } = ch ?? {}
  if (t?.token && t.chat) posts.push(['telegram', `https://api.telegram.org/bot${t.token}/sendMessage`, json({ chat_id: t.chat, text: a.text })])
  if (n?.topic) {
    const headers: Record<string, string> = { title: 'DeviceTally' }
    if (n.token) headers.authorization = `Bearer ${n.token}`
    posts.push(['ntfy', `${(n.server || 'https://ntfy.sh').replace(/\/+$/, '')}/${encodeURIComponent(n.topic)}`, { method: 'POST', headers, body: a.text }])
  }
  if (slack?.url) posts.push(['slack', slack.url, json({ text: a.text })])
  if (discord?.url) posts.push(['discord', discord.url, json({ content: a.text })])
  if (w?.url) {
    const body = JSON.stringify({ event: a.event, computer: a.computer ?? null, text: a.text, at: now })
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (w.secret) headers['x-devicetally-signature'] = `sha256=${await hmacHex(w.secret, body)}`
    posts.push(['webhook', w.url, { method: 'POST', headers, body }])
  }
  const results: Record<string, string> = {}
  await Promise.all(posts.map(async ([name, url, init]) => {
    try {
      const r = await io.fetch(url, { ...init, signal: AbortSignal.timeout(10_000) })
      results[name] = r.ok ? 'ok' : `HTTP ${r.status}`
    } catch (e) {
      results[name] = String((e as Error)?.message ?? e)
    }
  }))
  return results
}

export const adminAlert = async (db: D1Database, a: Alert) => send((await globalSettings(db)).admin_channels, a)

/** "2 h", "45 min", "3 days". */
export function span(ms: number) {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / 60_000))} min`
  if (ms < 48 * HOUR) return `${Math.round(ms / HOUR)} h`
  return `${Math.round(ms / (24 * HOUR))} days`
}

/** Why a computer may have gone quiet, from its last health report. */
export function silenceReason(health: string | null) {
  const h = health ? JSON.parse(health) : {}
  return [h.server_blocked && 'server blocked', h.paused && 'paused', h.hooks === 'missing' && 'hooks removed'].filter(Boolean).join(', ')
}

/**
 * The 15-minute job: marks computers that haven't checked in (tracker or app) for
 * `checkin_alert_minutes` (default 60) silent, and alerts the admin once per episode.
 */
export async function watch(db: D1Database, now = Date.now()) {
  const g = await globalSettings(db)
  const minutes = Number(g.checkin_alert_minutes) > 0 ? Number(g.checkin_alert_minutes) : 60
  const last = 'max(coalesce(last_seen, 0), coalesce(health_at, 0))'
  const silent = (await db.prepare(
    `UPDATE devices SET silent_since = ${last}, silent_alerted_at = ?1
     WHERE revoked_at IS NULL AND silent_alerted_at IS NULL AND ${last} < ?2 RETURNING name, silent_since, health`,
  ).bind(now, now - minutes * 60_000).all<{ name: string; silent_since: number; health: string | null }>()).results
  await Promise.all(silent.map((d) => {
    const why = silenceReason(d.health)
    return send(g.admin_channels, { event: 'silent', computer: d.name, text: `${d.name} silent for ${span(now - d.silent_since)}${why ? ` · reason: ${why}` : ''}` }, now)
  }))
}

/**
 * Check-in paths (config, health, ingest): notes the hour for the 24-hour strip and ends a silent
 * episode ("back online", once). silent_since is left as it was: it only counts while
 * silent_alerted_at is set, and keeping it gives the alert its duration.
 */
export const checkin: MiddlewareHandler<Env> = async (c, next) => {
  const db = c.env.DB
  const now = Date.now()
  const id = c.get('deviceId')
  const [, back] = await db.batch([
    db.prepare('INSERT OR IGNORE INTO checkins (hour, device_id) VALUES (?, ?)').bind(Math.floor(now / HOUR), id),
    db.prepare('UPDATE devices SET silent_alerted_at = NULL WHERE id = ? AND silent_alerted_at IS NOT NULL RETURNING name, silent_since').bind(id),
  ])
  const d = (back.results as { name: string; silent_since: number }[])[0]
  if (d) background(c, adminAlert(db, { event: 'back_online', computer: d.name, text: `${d.name} back online after ${span(now - d.silent_since)}` }))
  await next()
}

export function background(c: Context<Env>, p: Promise<unknown>) {
  c.executionCtx.waitUntil(p.catch((e) => console.error(e)))
}
