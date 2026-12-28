'use client'

import { useState } from 'react'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, Icon } from '@/core/components/v4'
import type { MapSetup } from './lib/finds'
import { markError } from './lib/geo'

const PICTURES = [
  { key: 'aerial_url', label: 'Picture from the air', text: 'What people here see. The same view as the drawn map, so every pin stays where it is.' },
  { key: 'website_url', label: 'Picture for the website', text: 'Anyone can see it. The same view too, with nothing on it that shouldn’t be public.' },
] as const
export type PictureKey = (typeof PICTURES)[number]['key']

/** Admins add the pictures from the air and line them up with GPS, one spot at a time. */
export default function SetupModal({ setup, ratio, onPicture, onMark, onRemoveMark, onClose }: {
  setup: MapSetup
  /** Width over height of the picture; null while it loads */
  ratio: number | null
  onPicture: (key: PictureKey, file: File | null) => Promise<string | null>
  onMark: () => void
  onRemoveMark: (at: number) => Promise<string | null>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (what: () => Promise<string | null>) => { setBusy(true); setError(null); setError(await what()); setBusy(false) }
  const { marks, fit } = setup
  return (
    <ModalShell title="Set up the map" onClose={onClose} maxWidth={520}>
      <div className="v4-form v4-modal fnd-form">
        {PICTURES.map(p => (
          <div key={p.key} className="v4-field">
            <span>{p.label} <small>{p.text}</small></span>
            <label className={`fnd-photo${setup[p.key] ? ' fnd-photo--on' : ''}`}>
              {setup[p.key] && <img src={setup[p.key]!} alt="" />}
              <span><Icon name="camera" size={20} />{setup[p.key] ? 'Change it' : 'Choose a picture'}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="fnd-file" disabled={busy} onChange={e => {
                const f = e.target.files?.[0]
                if (f) void run(() => onPicture(p.key, f))
                e.target.value = ''
              }} />
            </label>
            {setup[p.key] && <Button size="sm" variant="quiet" disabled={busy} onClick={() => void run(() => onPicture(p.key, null))}>Take it off</Button>}
          </div>
        ))}

        <div className="v4-field">
          <span>Line it up with GPS <small>stand where you can recognise the spot in the picture, like the corner of a roof or a bend in the road, and mark it. Do that at two or more spots far from each other, with open sky.</small></span>
          <p className="v4-hint">{fit ? `Lined up from ${marks.length} spots. Phones can show where they are, and walked trails show.`
            : marks.length > 1 ? 'These spots are too close together. Mark one farther away.' : marks.length === 1 ? 'One spot marked. One more to go.' : 'Not lined up yet.'}</p>
          {marks.length > 0 && (
            <ol className="fnd-stops">
              {marks.map((m, i) => (
                <li key={`${m.lat},${m.lng},${i}`}><div className="fnd-stops__head">
                  <b>Spot {i + 1}{fit && ratio && marks.length > 2 ? `: ${Math.round(markError(fit, m, ratio))} m off` : ''}</b>
                  <button type="button" aria-label={`Remove spot ${i + 1}`} disabled={busy} onClick={() => void run(() => onRemoveMark(i))}><Icon name="x" size={16} /></button>
                </div></li>
              ))}
            </ol>
          )}
          <Button variant="secondary" icon="pin" onClick={onMark} disabled={busy || !ratio || marks.length >= 20}>Mark where I’m standing</Button>
        </div>
        {error && <p className="v4-error-box" role="alert">{error}</p>}
      </div>
    </ModalShell>
  )
}
