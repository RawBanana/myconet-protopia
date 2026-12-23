'use client'

import Link from 'next/link'
import { useState } from 'react'
import { fmtDate } from '@/core/lib/format'
import type { Contact, ContactLabel } from './contacts'

/**
 * The open conversation's contact: the name the team gives them, labels (lists), a note, and any portal application
 * with the same phone number. Saves through /api/admin/whatsapp/contacts.
 */

const chip = (on: boolean, team: boolean): React.CSSProperties => ({
  fontSize: 12, padding: '2px 9px', borderRadius: 999, cursor: 'pointer',
  border: `1px solid ${on ? 'var(--ink-3)' : 'var(--rule)'}`,
  background: on ? 'var(--rule)' : 'transparent', color: on ? 'var(--ink)' : 'var(--ink-3)',
  fontStyle: team ? undefined : 'normal',
})

const dates = (a: string | null, b: string | null) =>
  a ? `${fmtDate(a, 'day')}${b ? ` – ${fmtDate(b, 'day')}` : ''}` : 'no dates yet'

export function LabelChips({ labels }: { labels: string[] }) {
  if (!labels.length) return null
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
      {labels.map(l => <span key={l} style={{ fontSize: 10.5, padding: '0 7px', borderRadius: 999, border: '1px solid var(--rule)', color: 'var(--ink-3)' }}>{l}</span>)}
    </span>
  )
}

export default function ContactCard({ phone, contact, labels, onSaved, inPanel = false }: {
  phone: string
  contact: Contact | null
  labels: ContactLabel[]
  onSaved: (got: { contacts: Contact[]; labels: ContactLabel[] }) => void
  /** In the Inbox's person panel: no frame, and the stays are already listed there */
  inPanel?: boolean
}) {
  const [name, setName] = useState(contact?.name ?? '')
  const [note, setNote] = useState(contact?.note ?? '')
  const [adding, setAdding] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mine = contact?.labels ?? []

  const save = async (patch: Record<string, unknown>) => {
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/admin/whatsapp/contacts', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, ...patch }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) { setError(body.error ?? 'Could not save.'); return }
      onSaved(body)
    } catch {
      setError('Could not reach the portal.')
    } finally {
      setBusy(false)
    }
  }

  const toggle = (l: string) => void save({ labels: mine.includes(l) ? mine.filter(x => x !== l) : [...mine, l] })
  const add = () => {
    const l = adding.replace(/\s+/g, ' ').trim()
    if (!l) return
    setAdding('')
    if (!mine.some(x => x.toLowerCase() === l.toLowerCase())) void save({ labels: [...mine, l] })
  }

  return (
    <div style={{ padding: inPanel ? '10px 0 4px' : '10px 16px', borderBottom: inPanel ? 0 : '1px solid var(--rule)', fontSize: 13, display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ color: 'var(--ink-3)' }} htmlFor="wa-contact-name">Name</label>
        <input id="wa-contact-name" value={name} onChange={e => setName(e.target.value)} disabled={busy}
          onBlur={() => { if (name.trim() !== (contact?.name ?? '')) void save({ name }) }}
          placeholder={contact?.whatsapp_name ?? 'Their name'}
          style={{ flex: '1 1 160px', padding: '4px 8px', borderRadius: 6, border: '1px solid var(--rule)', background: 'transparent', color: 'var(--ink)', fontSize: 13 }} />
        {contact && <span style={{ color: 'var(--ink-3)', fontSize: 12 }}>First wrote {fmtDate(contact.first_seen_at, 'day')} · {contact.messages_in} messages</span>}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} aria-label="Labels">
        {labels.map(l => (
          <button key={l.name} type="button" onClick={() => toggle(l.name)} disabled={busy} aria-pressed={mine.includes(l.name)}
            title={l.by_team ? undefined : 'The AI adds this one when it fits'} style={chip(mine.includes(l.name), l.by_team)}>
            {mine.includes(l.name) ? '✓ ' : ''}{l.name}
          </button>
        ))}
        <input value={adding} onChange={e => setAdding(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} disabled={busy}
          placeholder="New label…" aria-label="New label" maxLength={40}
          style={{ width: 110, padding: '2px 8px', borderRadius: 999, border: '1px dashed var(--rule)', background: 'transparent', color: 'var(--ink)', fontSize: 12 }} />
      </div>

      {!inPanel && contact?.stays.length ? (
        <div>
          <span style={{ color: 'var(--ink-3)' }}>Applied on the portal: </span>
          {contact.stays.map((s, i) => (
            <span key={s.id}>{i ? ', ' : ''}<Link href={`/admin/stays/${s.id}`}>{s.ref}</Link> ({s.name}, {dates(s.check_in, s.check_out)}, {s.stage.replace(/_/g, ' ')})</span>
          ))}
        </div>
      ) : null}

      <textarea value={note} onChange={e => setNote(e.target.value)} disabled={busy} rows={1} placeholder="Note for the team…" aria-label="Note"
        onBlur={() => { if (note.trim() !== (contact?.note ?? '')) void save({ note }) }}
        style={{ width: '100%', resize: 'vertical', padding: '4px 8px', borderRadius: 6, border: '1px solid var(--rule)', background: 'transparent', color: 'var(--ink)', fontSize: 13, fontFamily: 'inherit' }} />

      {error && <div role="alert" style={{ color: 'var(--rv-bad, #b91c1c)' }}>{error}</div>}
    </div>
  )
}
