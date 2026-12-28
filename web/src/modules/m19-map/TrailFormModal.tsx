'use client'

import { useState } from 'react'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, Icon } from '@/core/components/v4'
import { moved, stopFromPin, stopPin, type Trail, type TrailStop } from './lib/finds'

/** A spot a trail can stop at: a find or a place that's on the map */
export interface Spot { pin: string; name: string; group: 'Finds' | 'Places' }

/** Make or change a trail: a name, a line about it, and its stops in order, each with a clue. */
export default function TrailFormModal({ existing, spots, onClose, onSave, onRemove }: {
  existing: Trail | null
  spots: Spot[]
  onClose: () => void
  onSave: (t: { name: string; note: string; stops: TrailStop[] }) => Promise<string | null>
  onRemove: () => void
}) {
  const nameOf = new Map(spots.map(s => [s.pin, s.name]))
  const [name, setName] = useState(existing?.name ?? '')
  const [note, setNote] = useState(existing?.note ?? '')
  const [stops, setStops] = useState(() => (existing?.stops ?? []).map(s => ({ pin: stopPin(s), clue: s.clue ?? '' })))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const left = spots.filter(s => !stops.some(x => x.pin === s.pin))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) { setError('Give the trail a name.'); return }
    if (stops.length < 2) { setError('Add at least two stops.'); return }
    setSaving(true)
    const err = await onSave({ name: name.trim(), note: note.trim(), stops: stops.map(s => ({ ...stopFromPin(s.pin), clue: s.clue.trim() || null })) })
    setSaving(false)
    if (err) setError(err)
  }

  return (
    <ModalShell title={existing ? `Edit ${existing.name}` : 'Make a trail'} onClose={onClose} maxWidth={560}>
      <form onSubmit={submit} className="v4-form v4-modal fnd-form">
        <label className="v4-field">
          <span>Name</span>
          <input className="v4-input" value={name} onChange={e => setName(e.target.value)} maxLength={80} />
        </label>
        <label className="v4-field">
          <span>What it’s about</span>
          <textarea className="v4-input" value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={1000} />
        </label>

        <div className="v4-field">
          <span>Stops <small>the first one shows right away; the others show their clue first</small></span>
          {stops.length > 0 && (
            <ol className="fnd-stops">
              {stops.map((s, i) => (
                <li key={s.pin}>
                  <div className="fnd-stops__head">
                    <b>{i + 1}. {nameOf.get(s.pin) ?? 'Hidden or off the map'}</b>
                    <button type="button" aria-label={`Move stop ${i + 1} up`} disabled={i === 0} onClick={() => setStops(moved(stops, i, -1))}><Icon name="up" size={16} /></button>
                    <button type="button" aria-label={`Move stop ${i + 1} down`} disabled={i === stops.length - 1} onClick={() => setStops(moved(stops, i, 1))}><Icon name="down" size={16} /></button>
                    <button type="button" aria-label={`Take stop ${i + 1} off`} onClick={() => setStops(stops.filter(x => x.pin !== s.pin))}><Icon name="x" size={16} /></button>
                  </div>
                  {i > 0 && <input className="v4-input" value={s.clue} maxLength={300} placeholder="Clue, for example: listen for water" aria-label={`Clue for stop ${i + 1}`}
                    onChange={e => setStops(stops.map(x => x.pin === s.pin ? { ...x, clue: e.target.value } : x))} />}
                </li>
              ))}
            </ol>
          )}
          {left.length > 0 && stops.length < 30 && (
            <select className="v4-input" value="" aria-label="Add a stop" onChange={e => { if (e.target.value) setStops([...stops, { pin: e.target.value, clue: '' }]) }}>
              <option value="">Add a stop…</option>
              {(['Finds', 'Places'] as const).map(g => left.some(s => s.group === g) && (
                <optgroup key={g} label={g}>{left.filter(s => s.group === g).map(s => <option key={s.pin} value={s.pin}>{s.name}</option>)}</optgroup>
              ))}
            </select>
          )}
        </div>

        {error && <p className="v4-error-box" role="alert">{error}</p>}

        <div className="v4-modal__foot">
          {existing && <Button variant="danger" onClick={onRemove} className="v4-modal__left">Remove</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </ModalShell>
  )
}
