'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ModalShell } from '@/core/components/ModalShell'
import { Button } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import type { Check, CheckKind, Layer, Measure, Op, PathStep } from './lib'
import '../year/year.css'

type Line = Pick<Check, 'label' | 'measure' | 'op' | 'done_at' | 'kind'> & { id: string | null; target: string }

/** One step: what it is, why now, and what has to be true */
export default function StepModal({ step, last, measures, people, projects, onClose }: {
  step: PathStep | null; last: number; measures: Measure[]; people: { id: string; name: string }[]; projects: { id: string; title: string }[]; onClose: () => void
}) {
  const router = useRouter()
  const [f, setF] = useState({
    title: step?.title ?? '', why: step?.why ?? '', unlocks: step?.unlocks ?? '',
    layer: step?.layer ?? 'path' as Layer, effort: step?.effort ?? '',
    lead_id: step?.lead_id ?? '', initiative_id: step?.initiative_id ?? '', parked: step?.parked ?? false,
  })
  const [lines, setLines] = useState<Line[]>(step?.checks.map(c => ({ id: c.id, label: c.label, measure: c.measure, op: c.op, target: c.target == null ? '' : String(c.target), done_at: c.done_at, kind: c.kind })) ?? [])
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const line = (n: number, p: Partial<Line>) => setLines(l => l.map((x, i) => (i === n ? { ...x, ...p } : x)))

  async function save() {
    const kept = lines.filter(l => l.label.trim() || l.measure)
    if (!f.title.trim()) return setError('Give the step a name.')
    if (kept.some(l => l.measure && (l.target.trim() === '' || !Number.isFinite(Number(l.target))))) return setError('Give each number the amount you want.')
    setBusy(true); setError('')
    const db = createClient() as unknown as SupabaseClient
    const row = { title: f.title.trim(), why: f.why.trim() || null, unlocks: f.unlocks.trim() || null, layer: f.layer, effort: f.effort.trim() || null, lead_id: f.lead_id || null, initiative_id: f.initiative_id || null, parked: f.parked }
    try {
      const saved = step
        ? await db.from('brain_steps').update(row).eq('id', step.id).select('id').single()
        : await db.from('brain_steps').insert({ ...row, sort: last + 10 }).select('id').single()
      if (saved.error) throw saved.error
      const checks = kept.map((l, i) => ({
        ...(l.id ? { id: l.id } : { id: crypto.randomUUID() }), step_id: saved.data.id as string, sort: (i + 1) * 10,
        label: l.label.trim() || measures.find(m => m.key === l.measure)?.label || 'Check',
        kind: l.kind, measure: l.measure, op: l.op, target: l.measure ? Number(l.target) : null, done_at: l.measure ? null : l.done_at,
      }))
      if (checks.length) { const { error: e } = await db.from('brain_checks').upsert(checks); if (e) throw e }
      const gone = step?.checks.filter(c => !checks.some(x => x.id === c.id)).map(c => c.id) ?? []
      if (gone.length) { const { error: e } = await db.from('brain_checks').delete().in('id', gone); if (e) throw e }
      router.refresh(); onClose()
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  async function remove() {
    setBusy(true)
    const { error: e } = await (createClient() as unknown as SupabaseClient).from('brain_steps').delete().eq('id', step!.id)
    if (e) { setError(e.message); setBusy(false) } else { router.refresh(); onClose() }
  }

  return (
    <ModalShell title={step ? 'Edit step' : 'Add a step'} onClose={onClose} maxWidth={620}>
      <div className="yr-form brn-form">
        <label className="yr-wide">Step<input className="v4-input" maxLength={120} autoFocus={!step} value={f.title} onChange={e => set({ title: e.target.value })} /></label>
        <label className="yr-wide">Why this comes here<textarea className="v4-input" rows={2} maxLength={600} value={f.why} onChange={e => set({ why: e.target.value })} /></label>
        <label className="yr-wide">What it makes possible<input className="v4-input" maxLength={300} value={f.unlocks} onChange={e => set({ unlocks: e.target.value })} /></label>
        <label>Lead<select className="v4-input" value={f.lead_id} onChange={e => set({ lead_id: e.target.value })}><option value="">Nobody yet</option>{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Project<select className="v4-input" value={f.initiative_id} onChange={e => set({ initiative_id: e.target.value })}><option value="">None</option>{projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
        <label>Where it belongs<select className="v4-input" value={f.layer} onChange={e => set({ layer: e.target.value as Layer })}><option value="path">In the order: one after another</option><option value="base">Underneath: always has to hold</option><option value="goal">Where it all leads</option></select></label>
        <label>How much work<input className="v4-input" maxLength={60} placeholder="About a day" value={f.effort} onChange={e => set({ effort: e.target.value })} /></label>
        <div className="yr-wide brn-lines">
          <b>What has to be true</b>
          <small className="v4-hint">When everything to do is true, the next step begins. Results are followed from then on.</small>
          {lines.map((l, n) => (
            <div className="brn-edit" key={l.id ?? `new-${n}`}>
              <select className="v4-input brn-edit__op" aria-label="To do or a result" value={l.kind} onChange={e => line(n, { kind: e.target.value as CheckKind })}><option value="do">To do</option><option value="result">Result</option></select>
              <select className="v4-input brn-edit__how" aria-label="How it’s checked" value={l.measure ?? ''} onChange={e => line(n, { measure: e.target.value || null, op: measures.find(m => m.key === e.target.value)?.better === 'down' ? '<=' : '>=' })}>
                <option value="">Ticked by hand</option>
                {measures.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
              </select>
              {l.measure && <>
                <select className="v4-input brn-edit__op" aria-label="At least or at most" value={l.op} onChange={e => line(n, { op: e.target.value as Op })}><option value=">=">at least</option><option value="<=">at most</option></select>
                <input className="v4-input brn-edit__n" type="number" aria-label="Amount wanted" value={l.target} onChange={e => line(n, { target: e.target.value })} />
              </>}
              <input className="v4-input brn-edit__label" aria-label="In words" placeholder="In words" maxLength={160} value={l.label} onChange={e => line(n, { label: e.target.value })} />
              <button type="button" className="yr-link" onClick={() => setLines(x => x.filter((_, i) => i !== n))}>Remove</button>
            </div>
          ))}
          <Button size="sm" variant="secondary" icon="plus" onClick={() => setLines(x => [...x, { id: null, label: '', measure: null, op: '>=', target: '', done_at: null, kind: 'do' }])}>Add a check</Button>
        </div>
        <label className="yr-check yr-wide"><input type="checkbox" checked={f.parked} onChange={e => set({ parked: e.target.checked })} /> Parked: pass over it for now</label>
        {error && <p className="yr-error yr-wide" role="alert">{error}</p>}
        <div className="yr-wide yr-actions">
          <Button disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
          <Button variant="quiet" disabled={busy} onClick={onClose}>Cancel</Button>
          {step && (sure ? <Button variant="danger" disabled={busy} onClick={() => void remove()}>Delete for good</Button> : <Button variant="quiet" disabled={busy} onClick={() => setSure(true)}>Delete</Button>)}
        </div>
      </div>
    </ModalShell>
  )
}
