'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/core/components/v4'
import { ComboBox } from '@/core/components/v4/ComboBox'
import { gapCall, ValueInput } from './AnswerField'
import { FIELDS, NOTE_KINDS, SORT_KINDS, toItem, type Draft, type Field, type SortKind } from './sort'
import { KIND_LABEL, OPEN, type Capture, type Gap, type Person } from './store'

/**
 * Something said on WhatsApp, put where it belongs without leaving the page. Also for something saved wrongly (`fixed`: what
 * it is stays, only what was saved changes): it's taken back and saved again in one go.
 */
export default function SortForm({ c, start, gaps, everyone, fixed, onDone, onCancel }: {
  c: Capture; start: Partial<Draft> & { kind: SortKind }; gaps: Gap[]; everyone: Person[]; fixed?: boolean
  onDone: (label: string, made: string) => void; onCancel: () => void
}) {
  const router = useRouter()
  const [d, setD] = useState<Draft>({ person: '', field: 'diet', value: '', gap: '', title: c.said.length <= 120 ? c.said : '', text: c.said, due: '', quantity: '', note: 'fact', bug: false, ...start })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (x: Partial<Draft>) => { setError(''); setD(all => ({ ...all, ...x })) }
  const open = gaps.filter(g => OPEN.includes(g.status))
  const asked = open.find(g => g.id === d.gap)
  const people = everyone.map(p => ({ value: p.id, label: p.name }))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    const item = toItem(d, open)
    if (typeof item === 'string') return setError(item)
    setBusy(true); setError('')
    const r = await gapCall({ action: 'sort', id: c.id, item })
    setBusy(false)
    if (r.error || !r.made) return setError(r.error ?? 'Something went wrong.')
    onDone(r.label ?? 'it', r.made)
    router.refresh()
  }

  return (
    <form className="gap-sort" onSubmit={save}>
      {!fixed && <label>What is it?
        <select value={d.kind} disabled={busy} onChange={e => set({ kind: e.target.value as SortKind })}>{SORT_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
      </label>}

      {d.kind === 'correction' && <>
        {!fixed && <div className="gap-f"><span>Who</span><ComboBox className="gap-who" options={people} value={d.person} onChange={person => set({ person })} label="Choose a person" searchLabel="Search people" disabled={busy} /></div>}
        {!fixed && <label>Which detail
          <select value={d.field} disabled={busy} onChange={e => set({ field: e.target.value as Field, value: '' })}>{FIELDS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}</select>
        </label>}
        <label>{FIELDS.find(f => f.value === d.field)!.label}
          {d.field === 'allergies' || d.field === 'name'
            ? <input value={d.value} disabled={busy} placeholder={d.field === 'name' ? 'First name' : 'Shrimp, nuts, or none'} onChange={e => set({ value: e.target.value })} />
            : <ValueInput kind={d.field} value={d.value} onChange={value => set({ value })} label={FIELDS.find(f => f.value === d.field)!.label} disabled={busy} />}
        </label>
      </>}

      {d.kind === 'answer' && <>
        <div className="gap-f"><span>Which question</span><ComboBox className="gap-who" value={d.gap} onChange={gap => set({ gap, value: '' })} label="Choose a question" searchLabel="Search questions" disabled={busy}
          options={open.map(g => ({ value: g.id, label: g.kind === 'other' ? `${g.about}: ${g.question}` : `${g.about}: ${KIND_LABEL[g.kind]}` }))} /></div>
        {asked && <div className="gap-f"><span>Answer</span><ValueInput kind={asked.kind} value={d.value} onChange={value => set({ value })} label="Answer" people={everyone} more disabled={busy} /></div>}
      </>}

      {(d.kind === 'task' || d.kind === 'shop_add') && <label className="gap-wide">{d.kind === 'task' ? 'Task' : 'What to buy'}
        <input value={d.title} maxLength={d.kind === 'task' ? 200 : 120} disabled={busy} placeholder={d.kind === 'task' ? 'Start with a verb: Fix the tap' : 'Tomatoes'} onChange={e => set({ title: e.target.value })} /></label>}
      {d.kind === 'task' && <>
        <div className="gap-f"><span>Who does it</span><ComboBox className="gap-who" options={[{ value: '', label: 'Nobody yet' }, ...people]} value={d.person} onChange={person => set({ person })} label="Nobody yet" searchLabel="Search people" disabled={busy} /></div>
        <label>By when<input type="date" value={d.due} disabled={busy} onChange={e => set({ due: e.target.value })} /></label>
      </>}
      {d.kind === 'shop_add' && <label>How much<input value={d.quantity} maxLength={60} disabled={busy} placeholder="3 kg" onChange={e => set({ quantity: e.target.value })} /></label>}

      {d.kind === 'brain' && !fixed && <label>What kind
        <select value={d.note} disabled={busy} onChange={e => set({ note: e.target.value })}>{NOTE_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>}
      {(d.kind === 'brain' || d.kind === 'feedback') && <label className="gap-wide">In words<textarea rows={3} maxLength={2000} value={d.text} disabled={busy} onChange={e => set({ text: e.target.value })} /></label>}
      {d.kind === 'feedback' && !fixed && <label className="gap-tick"><input type="checkbox" checked={d.bug} disabled={busy} onChange={e => set({ bug: e.target.checked })} />Something is broken</label>}

      <div className="gap-sort__end">
        <Button size="sm" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button size="sm" variant="quiet" disabled={busy} onClick={onCancel}>Cancel</Button>
        {error && <small role="alert">{error}</small>}
      </div>
    </form>
  )
}
