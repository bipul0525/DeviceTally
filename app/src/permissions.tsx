// Interruptions: which permission prompts keep stopping your agents, and one click to always
// allow the safe ones (docs/dev/DESIGN.md, 2.2). The tracker logs only the rule a prompt would
// need ("Bash(npm test:*)"), never the command; risky ones are shown and never offered.
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import { Card, Chip } from './ui'
import { DayStrip } from './charts'

type Rule = { rule: string; tool: string; count: number; projects: string[]; last: number; risky: boolean; allowed: boolean; allowed_in?: string }
type Stats = { days: number; asked: number; per_day: { day: string; count: number }[]; rules: Rule[]; would_save: number }

export function Interruptions() {
  const [st, setSt] = useState<Stats | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const load = () => invoke<Stats>('permission_stats', { days: 7 }).then(setSt, () => setSt(null))
  useEffect(() => { load() }, [])
  if (!st || !st.asked) return null
  const set = (r: Rule, allow: boolean) => {
    setBusy(r.rule); setErr('')
    invoke('permission_rule', { rule: r.rule, project: !allow && r.allowed_in ? r.allowed_in : null, allow }).then(load, (e) => setErr(String(e))).finally(() => setBusy(''))
  }
  const offered = st.rules.filter((r) => !r.risky && !r.allowed && r.count >= 3)
  const max = Math.max(1, ...st.rules.map((r) => r.count))
  const take = `Asked for permission ${st.asked} ${st.asked === 1 ? 'time' : 'times'} in ${st.days} days${st.would_save ? `; ${offered.length} ${offered.length === 1 ? 'rule' : 'rules'} would spare you ${st.would_save} of them` : ''}`
  return (
    <Card label="Interruptions" take={take}
      right={<span class="stat-label" title="DeviceTally notes which rule each prompt would need, never the command itself. Allowing a rule adds it to your Claude Code settings; it is written to the audit log and can be undone here.">How this works</span>}>
      {st.per_day.length > 1 && <DayStrip days={st.per_day.map((d) => ({ day: d.day, value: d.count }))} format={(v) => `${v} ${v === 1 ? 'prompt' : 'prompts'}`} color="var(--c-wait)" />}
      <div class="rank">
        {st.rules.slice(0, 8).map((r) => (
          <div class="rank-row perm" key={r.rule} title={r.projects.length ? `In ${r.projects.join(', ')}` : undefined}>
            <i class="rank-fill" style={{ width: `${(r.count / max) * 100}%`, background: r.risky ? 'var(--c-bad)' : 'var(--c-wait)' }} />
            <span class="clip mono">{r.rule}</span>
            <span class="perm-act">
              <b class="num">{r.count}×</b>
              {r.risky ? <Chip color="var(--c-bad)" title="Commands like this can do damage, so Claude Code should keep asking">Keeps asking</Chip>
                : r.allowed ? <><Chip color="var(--c-done)">Allowed</Chip><button class="link-btn" disabled={busy === r.rule} onClick={() => set(r, false)}>Undo</button></>
                : <button class="btn" disabled={busy === r.rule} onClick={() => set(r, true)}>Always allow</button>}
            </span>
          </div>
        ))}
      </div>
      {err && <p class="err" role="alert">{err}</p>}
    </Card>
  )
}
