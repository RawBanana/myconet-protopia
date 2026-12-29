'use client'

import { useState } from 'react'
import { ModalShell } from '@/core/components/ModalShell'
import { Button } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import type { Folder } from './assets'

export const folderError = (e: { code?: string; message: string }) =>
  e.code === '23505' ? 'There is already a folder with that name here.' : e.code === '23503' ? 'It isn’t empty yet.' : e.message

/** A new folder, or another name for one. `onClose(id)` opens that folder, `onClose(null)` the list of all */
export default function FolderDialog({ folder, inside, empty, onClose }: {
  folder: Folder | null
  /** The new one goes in this folder */
  inside: Folder | null
  empty: boolean
  onClose: (to?: string | null) => void
}) {
  const [name, setName] = useState(folder?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const t = createClient().from('marketing_folders')
    const { data, error: err } = folder
      ? await t.update({ name: name.trim() }).eq('id', folder.id).select('id').maybeSingle()
      : await t.insert({ name: name.trim(), parent_id: inside?.id ?? null }).select('id').maybeSingle()
    setBusy(false)
    if (err || !data) { setError(err ? folderError(err) : 'That folder can’t be changed.'); return }
    onClose(data.id)
  }
  async function remove() {
    if (!folder) return
    setBusy(true); setError('')
    const { data, error: err } = await createClient().from('marketing_folders').delete().eq('id', folder.id).select('id')
    setBusy(false)
    if (err || !data?.length) { setError(err ? folderError(err) : 'That folder can’t be removed.'); return }
    onClose(folder.parent_id)
  }

  return (
    <ModalShell title={folder ? 'Change folder' : inside ? `New folder in ${inside.name}` : 'New folder'} onClose={() => onClose()} maxWidth={420}>
      <form onSubmit={save} className="v4-form v4-modal">
        <label className="v4-field"><span>Name</span>
          <input className="v4-input" autoFocus maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
        {error && <p className="v4-error-box" role="alert">{error}</p>}
        <div className="v4-modal__foot">
          {folder && empty && <Button variant="danger" className="v4-modal__left" disabled={busy} onClick={remove}>Remove</Button>}
          <Button type="submit" disabled={busy || !name.trim()}>{folder ? 'Save' : 'Make folder'}</Button>
        </div>
      </form>
    </ModalShell>
  )
}
