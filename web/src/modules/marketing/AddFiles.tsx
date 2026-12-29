'use client'

import { useState } from 'react'
import { ModalShell } from '@/core/components/ModalShell'
import { Button } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { plural } from '@/core/lib/format'
import { byName, MAX_BYTES, sizeWords, type Folder } from './assets'
import AboutFields from './AboutFields'
import { ACCEPT, addFile, addRows } from './files'
import { folderError } from './FolderDialog'

const DROPPED = 'The connection dropped. Try again.'

/** Adds files to a folder, one after another, and says which ones didn't work */
export default function AddFiles({ first, folders, folder, userId, offered, onClose }: {
  /** Dropped on the page */
  first: File[]
  folders: Folder[]
  folder: Folder | null
  userId: string
  /** Reasons to offer */
  offered: string[]
  /** With the folder they went to, when something was added */
  onClose: (to?: string) => void
}) {
  const [files, setFiles] = useState(first)
  const [to, setTo] = useState(folder?.id ?? (folders.length ? '' : 'new'))
  const [name, setName] = useState('')
  const [about, setAbout] = useState<{ reason: string; uses: string[] }>({ reason: '', uses: [] })
  const [at, setAt] = useState<number | null>(null)
  const [wrong, setWrong] = useState<{ name: string; why: string }[]>([])
  const [went, setWent] = useState<string | undefined>()
  const [error, setError] = useState('')
  const busy = at !== null
  const listed = folders.filter(f => !f.parent_id).sort(byName).flatMap(f => [f, ...folders.filter(x => x.parent_id === f.id).sort(byName)])

  async function add() {
    setError(''); setWrong([])
    let target = to
    if (to === 'new') {
      const { data, error: e } = await createClient().from('marketing_folders').insert({ name: name.trim() }).select('id').single()
      if (e) { setError(folderError(e)); return }
      target = data.id
    }
    const bad: { name: string; why: string }[] = [], good: { file: File; row: Exclude<Awaited<ReturnType<typeof addFile>>, string> }[] = []
    for (const [i, f] of files.entries()) {
      setAt(i)
      const row = await addFile(f, target, userId, { reason: about.reason.trim() || null, uses: about.uses }).catch(() => DROPPED)
      if (typeof row === 'string') bad.push({ name: f.name, why: row })
      else good.push({ file: f, row })
    }
    const why = await addRows(good.map(g => g.row)).catch(() => DROPPED)
    const again = files.filter(f => why || !good.some(g => g.file === f))
    if (why) bad.push(...good.map(g => ({ name: g.file.name, why })))
    setAt(null)
    if (!bad.length) { onClose(target); return }
    setWrong(bad); setFiles(again); setTo(target)
    if (again.length < files.length || to === 'new') setWent(target)
  }

  return (
    <ModalShell title="Add files" onClose={() => { if (!busy) onClose(went) }} maxWidth={480}>
      <div className="v4-form v4-modal">
        <label className="mkt-pick">
          <b>{files.length ? `${plural(files.length, 'file')} chosen` : 'Choose files'}</b>
          <small>{files.length ? files.slice(0, 3).map(f => f.name).join(', ') + (files.length > 3 ? '…' : '') : `Pictures, PDFs, MP4 or MOV clips, up to ${sizeWords(MAX_BYTES)} each`}</small>
          <input type="file" multiple accept={ACCEPT} disabled={busy} onChange={e => { setFiles([...(e.target.files ?? [])]); setWrong([]); e.target.value = '' }} />
        </label>
        <label className="v4-field"><span>Folder</span>
          <select className="v4-input" value={to} disabled={busy} onChange={e => setTo(e.target.value)}>
            <option value="" disabled>Choose…</option>
            {went && !folders.some(f => f.id === went) && <option value={went}>{name}</option>}
            {listed.map(f => <option key={f.id} value={f.id}>{f.parent_id ? `${folders.find(x => x.id === f.parent_id)?.name} / ${f.name}` : f.name}</option>)}
            <option value="new">A new folder…</option>
          </select></label>
        {to === 'new' && <label className="v4-field"><span>Its name</span><input className="v4-input" maxLength={60} value={name} disabled={busy} onChange={e => setName(e.target.value)} /></label>}
        <AboutFields {...about} offered={offered} disabled={busy} onChange={setAbout} />
        {error && <p className="v4-error-box" role="alert">{error}</p>}
        {wrong.length > 0 && <div className="v4-error-box" role="alert">{plural(wrong.length, 'file')} didn’t get in:<ul className="mkt-wrong">{wrong.map(w => <li key={w.name}><b>{w.name}</b>: {w.why}</li>)}</ul></div>}
        <div className="v4-modal__foot">
          <span className="mkt-hint" role="status">{busy ? `Adding ${at + 1} of ${files.length}…` : ''}</span>
          <Button disabled={busy || !files.length || !to || (to === 'new' && !name.trim())} onClick={add}>{wrong.length ? 'Try again' : 'Add'}</Button>
        </div>
      </div>
    </ModalShell>
  )
}
