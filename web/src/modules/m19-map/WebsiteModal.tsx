'use client'

import { useState } from 'react'
import { ModalShell } from '@/core/components/ModalShell'

export interface WebsiteRow { table: 'trails' | 'finds' | 'places'; id: string; name: string; on: boolean; note?: string }

const GROUPS = [['trails', 'Trails'], ['finds', 'Finds'], ['places', 'Places']] as const

/** Admins pick, one by one, what the public website's map may show. Saved at each tick. */
export default function WebsiteModal({ rows, onSet, onClose }: {
  rows: WebsiteRow[]
  onSet: (row: WebsiteRow, on: boolean) => Promise<boolean>
  onClose: () => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const count = rows.filter(r => r.on).length
  return (
    <ModalShell title="What the website shows" onClose={onClose} maxWidth={520}>
      <div className="v4-form v4-modal">
        <p className="fnd-lead">Tick what anyone in the world may see: the name, the photo, the story and the exact spot. Names of people who added things are never sent. The picture of the land shows as it is, with everything drawn on it. A trail shows once two of its stops are ticked too. If someone who isn’t an admin changes something ticked, its tick comes off.</p>
        <p className="v4-hint">{count === 0 ? 'Nothing is ticked.' : `${count} ticked.`}</p>
        {error && <p className="v4-error-box" role="alert">{error}</p>}
        {GROUPS.map(([table, label]) => {
          const group = rows.filter(r => r.table === table)
          return group.length > 0 && (
            <fieldset key={table} className="fnd-set">
              <legend>{label}</legend>
              {group.map(r => (
                <label key={r.id} className="fnd-check">
                  <input type="checkbox" checked={r.on} disabled={busy !== null} onChange={async e => {
                    setBusy(r.id); setError(null)
                    if (!await onSet(r, e.target.checked)) setError(`${r.name} didn’t save. Try again.`)
                    setBusy(null)
                  }} />
                  <span>{r.name}{r.note && <small>{r.note}</small>}</span>
                </label>
              ))}
            </fieldset>
          )
        })}
      </div>
    </ModalShell>
  )
}
