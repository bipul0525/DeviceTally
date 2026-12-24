// System: this computer now and over the last minutes, as rings, sparklines and bars
// (docs/dev/DESIGN.md, 2.1). Live while shown (every 2 s); nothing is read while it's closed.
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'preact/hooks'
import { Card, INK_BAR, Ring, Stat } from './ui'
import { Mirror, RankRows, Trend } from './charts'
import { useLive, type Proc } from './panels'

const gb = (b: number) => `${(b / 1e9).toFixed(b >= 100e9 ? 0 : 1)} GB`
const rate = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB/s` : b >= 1e3 ? `${Math.round(b / 1e3)} KB/s` : `${Math.round(b)} B/s`)
const uptime = (s: number) => (s >= 86400 ? `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`)

export function SystemTab({ storage }: { storage: boolean }) {
  const { s, h, p } = useLive('cpu')
  const [mem, setMem] = useState<Proc[]>([])
  useEffect(() => {
    const load = () => document.visibilityState === 'visible' && invoke<Proc[]>('top_processes', { by: 'mem' }).then(setMem, () => {})
    load()
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [])
  if (!s) return <div class="page"><div class="page-head" data-tauri-drag-region><h1>System</h1></div><div class="skel" style={{ height: 120, borderRadius: 12 }} /></div>
  const memPct = s.mem_total ? s.mem_used / s.mem_total : 0
  const diskUsed = s.disk_total ? (s.disk_total - s.disk_free) / s.disk_total : 0
  // The answer first: what, if anything, is straining this computer right now (the worst first).
  const strain = [
    diskUsed >= 0.9 && `Disk almost full: ${gb(s.disk_free)} free`,
    memPct >= 0.9 && `Memory is nearly full${mem[0] ? `: ${mem[0].name} holds ${gb(mem[0].mem)}` : ''}`,
    s.cpu_temp !== null && s.cpu_temp > 85 && `Running hot: ${Math.round(s.cpu_temp)}°`,
    s.cpu >= 85 && `CPU is busy${p[0] ? `: ${p[0].name} at ${Math.round(p[0].cpu)}%` : ''}`,
    s.battery !== null && s.battery < 20 && !s.charging && `Battery at ${Math.round(s.battery)}%`,
  ].filter(Boolean) as string[]
  const full = (v: number) => (v >= 0.9 ? 'var(--c-bad)' : INK_BAR)
  return (
    <div class="page">
      <div class="page-head" data-tauri-drag-region><h1>System</h1><span class="stat-label">Up for {uptime(s.uptime)}</span></div>
      <Card label="Right now" take={strain.length ? strain.join(' · ') : 'Nothing is straining this computer'}>
        <div style={{ display: 'flex', gap: 28, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-around' }}>
          <Ring value={s.cpu / 100} size={84} label="CPU" tone={s.cpu >= 85 ? 'var(--c-bad)' : INK_BAR} />
          <Ring value={memPct} size={84} label="Memory" tone={full(memPct)} />
          <Ring value={diskUsed} size={84} label="Disk used" tone={full(diskUsed)} />
          {s.battery !== null && <Ring value={s.battery / 100} size={84} label={s.charging ? 'Battery, charging' : 'Battery'} tone={s.battery < 20 ? 'var(--c-bad)' : INK_BAR} />}
          {s.cpu_temp !== null && <Ring value={Math.min(1, s.cpu_temp / 100)} size={84} label="CPU temperature" text={`${Math.round(s.cpu_temp)}°`} tone={s.cpu_temp > 85 ? 'var(--c-bad)' : INK_BAR} />}
        </div>
      </Card>
      <div class="grid">
        <Card span={6} label="CPU" take={`${Math.round(s.cpu)}% in use`}>
          <Trend values={h.map((x) => x.cpu)} max={100} label="CPU over the last minutes" height={64} format={(v) => `${Math.round(v)}%`} />
          <RankRows color="color-mix(in srgb, var(--fg) 55%, transparent)" max={100} items={p.slice(0, 5).map((x) => ({ key: x.name, label: x.name, value: x.cpu, text: `${x.cpu.toFixed(1)}%` }))} />
        </Card>
        <Card span={6} label="Memory" take={`${gb(s.mem_used)} of ${gb(s.mem_total)} in use`}>
          <Trend values={h.map((x) => x.mem)} max={100} label="Memory over the last minutes" height={64} color="var(--c-alt)" format={(v) => `${Math.round(v)}%`} />
          <RankRows color="color-mix(in srgb, var(--fg) 55%, transparent)" items={mem.slice(0, 5).map((x) => ({ key: x.name, label: x.name, value: x.mem, text: gb(x.mem) }))} />
        </Card>
        <Card span={8} label={`Network${s.net_iface ? ` · ${s.net_iface}` : ''}`} take={<>↓ {rate(s.net_down)} &nbsp; ↑ {rate(s.net_up)}</>}
          right={<span class="legend"><span><i class="dot" style={{ background: 'var(--c-work)' }} />Down</span><span><i class="dot" style={{ background: 'var(--c-alt)' }} />Up</span></span>}>
          <Mirror up={h.map((x) => x.up)} down={h.map((x) => x.down)} format={rate} height={110} />
        </Card>
        <Card span={4} label="Disk" take={`${gb(s.disk_free)} free`}>
          <div class="strip-stats">
            <Stat value={gb(s.disk_total - s.disk_free)} label="Used" />
            <Stat value={gb(s.disk_total)} label="Total" />
          </div>
          {storage && <button class="btn" style={{ justifySelf: 'start' }} onClick={() => window.dispatchEvent(new CustomEvent('dt:tab', { detail: 'storage' }))}>What's using space</button>}
        </Card>
      </div>
    </div>
  )
}
