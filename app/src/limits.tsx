// Plan limits (Claude Code's own numbers, through its statusline): each window as a bar with a
// marker for where an even pace would be now, and when it runs out at the pace so far
// (docs/dev/DESIGN.md, 2.2).
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import { PaceBar } from './charts'

type Window = { used: number; resets_at: number }
export type Limits = { at: number; five_hour?: Window | null; seven_day?: Window | null }

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const when = (t: number) => {
  const d = new Date(t), today = new Date()
  return d.toDateString() === today.toDateString() ? clock(t) : `${d.toLocaleDateString([], { weekday: 'long' })} about ${clock(t)}`
}
const left = (t: number) => { const m = Math.max(0, Math.round((t - Date.now()) / 60_000)); return m >= 48 * 60 ? `${Math.round(m / 1440)} days` : m >= 120 ? `${Math.round(m / 60)} h` : `${m} min` }

/** One window: its share used, an even-pace marker, and the forecast in a few words. */
export function forecast(w: Window, length: number, now = Date.now()): { pace: number; hits: number | null } {
  const start = w.resets_at - length
  const gone = Math.max(0, Math.min(1, (now - start) / length))
  // At the pace so far, when would it reach 100%? Only said after a tenth of the window, when it means something.
  const hits = w.used > 0 && w.used < 100 && gone >= 0.1 ? start + ((now - start) * 100) / w.used : null
  return { pace: gone, hits: hits !== null && hits < w.resets_at ? hits : null }
}

function Row({ label, w, length }: { label: string; w: Window; length: number }) {
  const f = forecast(w, length)
  return (
    <div class="limit-row" title={`${Math.round(w.used)}% used with ${Math.round(f.pace * 100)}% of the time gone`}>
      <span>{label}</span><span class="v num">{Math.round(w.used)}% · resets in {left(w.resets_at)}</span>
      <PaceBar used={w.used / 100} pace={f.pace} />
      <span class="limit-say">{w.used >= 100 ? 'Used up' : f.hits ? `At this pace it runs out ${when(f.hits)}` : 'On pace to last until it resets'}</span>
    </div>
  )
}

/** Null when Claude Code hasn't shared limits (the feed is off, or not a Pro/Max plan). */
export function PlanLimits({ onEmpty }: { onEmpty?: () => void } = {}) {
  const [l, setL] = useState<Limits | null | undefined>(undefined)
  useEffect(() => {
    const load = () => invoke<Limits | null>('plan_limits').then(setL, () => setL(null))
    load()
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 60_000)
    return () => clearInterval(t)
  }, [])
  const live = (w?: Window | null) => (w && w.resets_at > Date.now() ? w : null)
  const five = live(l?.five_hour), week = live(l?.seven_day)
  useEffect(() => { if (l !== undefined && !five && !week) onEmpty?.() }, [l])
  if (!five && !week) return null
  return (
    <div class="limits">
      {five && <Row label="5-hour limit" w={five} length={5 * 3600_000} />}
      {week && <Row label="Weekly limit" w={week} length={7 * 86_400_000} />}
    </div>
  )
}
