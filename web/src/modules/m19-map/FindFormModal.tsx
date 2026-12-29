'use client'

import { useState } from 'react'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, Icon } from '@/core/components/v4'
import { EMOJI_IDEAS, FIND_KINDS, FIND_META, oneEmoji, photoUrl, smallPhoto, type Find, type FindKind } from './lib/finds'

export interface FindPayload { name: string; kind: FindKind; emoji: string | null; note: string | null; hidden?: boolean }

/** Add or change a find: a photo, a name, what it is and its story. Its spot comes next, on the map. */
export default function FindFormModal({ existing, team, canRemove, onClose, onSave, onRemove, onPlace }: {
  existing: Find | null
  /** Admins and circle leads can hide a find */
  team: boolean
  canRemove: boolean
  onClose: () => void
  onSave: (payload: FindPayload, photo: Blob | null | 'remove') => Promise<string | null>
  onRemove: () => void
  onPlace: () => void
}) {
  const [name, setName] = useState(existing?.name ?? '')
  const [kind, setKind] = useState<FindKind>(existing?.kind ?? 'find')
  const [emoji, setEmoji] = useState(existing?.emoji ?? null)
  const [note, setNote] = useState(existing?.note ?? '')
  const [hidden, setHidden] = useState(existing?.hidden ?? false)
  const [photo, setPhoto] = useState<Blob | null | 'remove'>(null)
  const [preview, setPreview] = useState<string | null>(existing?.photo_path ? photoUrl(existing.photo_path) : null)
  const [busy, setBusy] = useState<'photo' | 'save' | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function pick(file: File) {
    setBusy('photo'); setError(null)
    const small = await smallPhoto(file)
    setBusy(null)
    if (!small) { setError('That photo couldn’t be read. Try another one.'); return }
    setPhoto(small)
    setPreview(URL.createObjectURL(small))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) { setError('Give it a name.'); return }
    setBusy('save')
    const err = await onSave({ name: name.trim(), kind, emoji, note: note.trim() || null, ...(team && existing ? { hidden } : {}) }, photo)
    setBusy(null)
    if (err) setError(err)
  }

  return (
    <ModalShell title={existing ? `Edit ${existing.name}` : 'Add a find'} onClose={onClose} maxWidth={520}>
      <form onSubmit={submit} className="v4-form v4-modal fnd-form">
        <div className="v4-field">
          <label className={`fnd-photo${preview ? ' fnd-photo--on' : ''}`}>
            {preview && <img src={preview} alt="" />}
            <span><Icon name="camera" size={20} />{busy === 'photo' ? 'Getting it ready…' : preview ? 'Change the photo' : 'Add a photo'}</span>
            <input type="file" accept="image/*" className="fnd-file" disabled={!!busy} onChange={e => {
              const f = e.target.files?.[0]
              if (f) void pick(f)
              e.target.value = ''
            }} />
          </label>
          {preview && <Button size="sm" variant="quiet" onClick={() => { setPhoto(existing?.photo_path ? 'remove' : null); setPreview(null) }}>Remove the photo</Button>}
        </div>

        <label className="v4-field">
          <span>Name</span>
          <input className="v4-input" value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Mirror in the roots, tiny shrine…" />
        </label>

        <div className="v4-field">
          <span>What it is</span>
          <div className="v4-chiprow">
            {FIND_KINDS.map(k => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`v4-chip${kind === k ? ' v4-chip--on' : ''}`}>{FIND_META[k].label}</button>
            ))}
          </div>
        </div>

        <div className="v4-field">
          <span>Its sign on the map <small>pick one, or type any emoji</small></span>
          <div className="v4-chiprow fnd-emoji">
            <button type="button" aria-pressed={!emoji} aria-label="No emoji, the usual icon" onClick={() => setEmoji(null)} className={`v4-chip${!emoji ? ' v4-chip--on' : ''}`}><Icon name={FIND_META[kind].icon} size={18} /></button>
            {EMOJI_IDEAS.map(e => (
              <button key={e} type="button" aria-pressed={emoji === e} onClick={() => setEmoji(e)} className={`v4-chip${emoji === e ? ' v4-chip--on' : ''}`}>{e}</button>
            ))}
            <input className="v4-input" value={emoji && !EMOJI_IDEAS.includes(emoji) ? emoji : ''} onChange={e => setEmoji(oneEmoji(e.target.value))} placeholder="Yours" aria-label="Type your own emoji" autoComplete="off" />
          </div>
        </div>

        <label className="v4-field">
          <span>Its story <small>who made it, how you found it, what to look for</small></span>
          <textarea className="v4-input" value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={1000} />
        </label>

        {team && existing && (
          <label className="fnd-check"><input type="checkbox" checked={hidden} onChange={e => setHidden(e.target.checked)} />
            <span>Hide it<small>Only the team and whoever added it still see it.</small></span></label>
        )}

        {error && <p className="v4-error-box" role="alert">{error}</p>}

        <div className="v4-modal__foot">
          {existing && canRemove && <Button variant="danger" onClick={onRemove} className="v4-modal__left">Remove</Button>}
          {existing && <Button variant="secondary" onClick={onPlace}>{existing.map_x != null ? 'Move the pin' : 'Put it on the map'}</Button>}
          <Button type="submit" disabled={!!busy}>{busy === 'save' ? 'Saving…' : existing ? 'Save' : 'Next: where it is'}</Button>
        </div>
      </form>
    </ModalShell>
  )
}
