// Plan limits (Claude Code's own numbers, through its statusline): one line that says whether
// they will last, then each window as a bar with a marker for where an even pace would be now
// (docs/dev/DESIGN.md, 2.2 and 2.5).
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import { PaceBar } from './charts'

type Window = { used: number; resets_at: number }
export type Limits = { at: number; five_hour?: Window | null; seven_day?: Window | null }
export type Windows = { five: Window | null; week: Window | null }

const LENGTH = { five: 5 * 3600_000, week: 7 * 86_400_000 }
const NAME = { five: '5-hour limit', week: 'Weekly limit' }
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const when = (t: number, now = Date.now()) => {
  const d = new Date(t)
  return d.toDateString() === new Date(now).toDateString() ? `about ${clock(t)}` : `${d.toLocaleDateString([], { weekday: 'long' })} about ${clock(t)}`
}
const left = (t: number, now = Date.now()) => { const m = Math.max(0, Math.round((t - now) / 60_000)); return m >= 48 * 60 ? `${Math.round(m / 1440)} days` : m >= 120 ? `${Math.round(m / 60)} h` : `${m} min` }

/** One window: how much of its time is gone, and when it reaches 100% at the pace so far (null: not before it resets). */
export function forecast(w: Window, length: number, now = Date.now()): { pace: number; hits: number | null } {
  const start = w.resets_at - length
  const gone = Math.max(0, Math.min(1, (now - start) / length))
  // Only said after a tenth of the window, when it means something.
  const hits = w.used > 0 && w.used < 100 && gone >= 0.1 ? start + ((now - start) * 100) / w.used : null
  return { pace: gone, hits: hits !== null && hits < w.resets_at ? hits : null }
}

/** The line to read first: the window that stops you soonest, or that they will last. */
export function verdict(w: Windows, now = Date.now()): { text: string; of: keyof Windows | null; tone: '' | 'warn' | 'bad' } {
  const all = (['week', 'five'] as const).flatMap((k) => (w[k] ? [{ k, w: w[k]!, f: forecast(w[k]!, LENGTH[k], now) }] : []))
  const out = all.find((x) => x.w.used >= 100)
  if (out) return { text: `${NAME[out.k]} used up · resets in ${left(out.w.resets_at, now)}`, of: out.k, tone: 'bad' }
  const soon = all.filter((x) => x.f.hits !== null).sort((a, b) => a.f.hits! - b.f.hits!)[0]
  if (soon) return { text: `${NAME[soon.k]} runs out ${when(soon.f.hits!, now)}`, of: soon.k, tone: 'warn' }
  return { text: all.length > 1 ? 'Both on pace to last' : 'On pace to last until it resets', of: null, tone: '' }
}

/** undefined while loading; null when Claude Code hasn't shared limits (the feed is off, or not a Pro/Max plan). */
export function useLimits(): Windows | null | undefined {
  const [l, setL] = useState<Limits | null | undefined>(undefined)
  useEffect(() => {
    const load = () => invoke<Limits | null>('plan_limits').then(setL, () => setL(null))
    load()
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 60_000)
    return () => clearInterval(t)
  }, [])
  if (l === undefined) return undefined
  const live = (w?: Window | null) => (w && w.resets_at > Date.now() ? w : null)
  const five = live(l?.five_hour), week = live(l?.seven_day)
  return five || week ? { five, week } : null
}

/** Each window: its share used, when it resets, the bar. `said` is the window the headline already spoke for. */
export function LimitRows({ w, said }: { w: Windows; said?: keyof Windows | null }) {
  return (
    <div class="limits">
      {(['five', 'week'] as const).map((k) => {
        const x = w[k]
        if (!x) return null
        const f = forecast(x, LENGTH[k])
        const say = k === said ? '' : x.used >= 100 ? 'Used up' : f.hits ? `At this pace it runs out ${when(f.hits)}` : ''
        return (
          <div class="limit-row" key={k} title={`${Math.round(x.used)}% used with ${Math.round(f.pace * 100)}% of the time gone`}>
            <span>{NAME[k]}</span><span class="v num">{Math.round(x.used)}% · resets in {left(x.resets_at)}</span>
            <PaceBar used={x.used / 100} pace={f.pace} />
            {say && <span class="limit-say">{say}</span>}
          </div>
        )
      })}
    </div>
  )
}
