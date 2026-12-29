'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ModalShell } from '@/core/components/ModalShell'
import { Button } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { CircleTicks } from './LightModal'
import { limitsWrong, PARTS, type CircleRow, type Light, type Part } from './lib'

const db = () => createClient() as unknown as SupabaseClient
interface Free { key: string; label: string; unit: string; better: 'up' | 'down'; admin_only: boolean }

/** A number the portal counts already, one the team types in, or something to tick off every so often */
export default function AddLight({ lights, circles, admin, onClose }: { lights: Light[]; circles: CircleRow[]; today: string; admin: boolean; onClose: () => void }) {
  const router = useRouter()
  const [free, setFree] = useState<Free[]>([])
  const [f, setF] = useState({ how: 'tick' as 'counted' | 'number' | 'tick', measure: '', label: '', unit: '', better: 'up' as 'up' | 'down', green: '', amber: '', every: '7', part: 'daily' as Part, circles: [] as string[], admin_only: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  useEffect(() => {
    let gone = false
    void db().from('brain_measures').select('key, label, unit, better, admin_only').order('sort').then(({ data }) => { if (!gone) setFree(((data ?? []) as Free[]).filter(m => !lights.some(l => l.measure === m.key))) })
    return () => { gone = true }
  }, [lights])
  const m = free.find(x => x.key === f.measure)
  const better = f.how === 'counted' ? m?.better ?? 'up' : f.better

  async function save() {
    const n = (s: string) => (s.trim() === '' ? null : Number(s))
    const green = n(f.green), amber = n(f.amber), every = n(f.every)
    if (f.how === 'counted' ? !m : !f.label.trim()) return setError(f.how === 'counted' ? 'Choose a number.' : 'Give it a name.')
    if (f.how === 'tick' && !(every && Number.isInteger(every) && every >= 1 && every <= 400)) return setError('Say after how many days it’s due again.')
    const wrong = f.how === 'tick' ? null : limitsWrong(green, amber, better)
    if (wrong) return setError(wrong)
    setBusy(true); setError('')
    const { error: e } = await db().from('brain_lights').insert({
      how: f.how, part: f.part, circles: f.circles,
      ...(f.how === 'counted' ? { measure: m!.key, admin_only: m!.admin_only } : { label: f.label.trim(), admin_only: admin && f.admin_only }),
      ...(f.how === 'tick' ? { every_days: every } : { green, amber }), ...(f.how === 'number' ? { unit: f.unit.trim(), better: f.better, every_days: 31 } : {}),
    })
    if (e) { setError(e.message); setBusy(false) } else { router.refresh(); onClose() }
  }

  return (
    <ModalShell title="Add a light" onClose={onClose} maxWidth={560}>
      <div className="lgt lgt-form">
        <label className="lgt-wide">What kind<select className="v4-input" value={f.how} onChange={e => set({ how: e.target.value as typeof f.how })}>
          <option value="tick">Something to tick off every so often</option><option value="number">A number we type in</option>{free.length > 0 && <option value="counted">A number the portal counts already</option>}
        </select></label>
        {f.how === 'counted'
          ? <label className="lgt-wide">Number<select className="v4-input" value={f.measure} onChange={e => set({ measure: e.target.value })}><option value="">Choose one</option>{free.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
          : <label className="lgt-wide">Name<input className="v4-input" maxLength={80} value={f.label} onChange={e => set({ label: e.target.value })} /></label>}
        {f.how === 'tick' && <label>Due again after (days)<input className="v4-input" type="number" min={1} max={400} value={f.every} onChange={e => set({ every: e.target.value })} /></label>}
        {f.how === 'number' && <>
          <label>Unit<input className="v4-input" maxLength={12} placeholder="%, hours, or empty" value={f.unit} onChange={e => set({ unit: e.target.value })} /></label>
          <label>Better when it’s<select className="v4-input" value={f.better} onChange={e => set({ better: e.target.value as 'up' | 'down' })}><option value="up">higher</option><option value="down">lower</option></select></label>
        </>}
        {f.how !== 'tick' && <>
          <label>{better === 'up' ? 'Green from' : 'Green up to'}<input className="v4-input" type="number" step="any" value={f.green} onChange={e => set({ green: e.target.value })} /></label>
          <label>{better === 'up' ? 'Amber from' : 'Amber up to'}<input className="v4-input" type="number" step="any" value={f.amber} onChange={e => set({ amber: e.target.value })} /></label>
        </>}
        <label>Part<select className="v4-input" value={f.part} onChange={e => set({ part: e.target.value as Part })}>{PARTS.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}</select></label>
        <CircleTicks circles={circles} value={f.circles} onChange={c => set({ circles: c })} />
        {admin && f.how !== 'counted' && <label className="lgt-tick lgt-wide"><input type="checkbox" checked={f.admin_only} onChange={e => set({ admin_only: e.target.checked })} /> Only admins see it</label>}
        {error && <p className="lgt-error lgt-wide" role="alert">{error}</p>}
        <div className="lgt-wide lgt-actions"><Button disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Add it'}</Button><Button variant="quiet" onClick={onClose}>Cancel</Button></div>
      </div>
    </ModalShell>
  )
}
