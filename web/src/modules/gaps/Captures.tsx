'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button, Result, SectionHead } from '@/core/components/v4'
import { useServerState } from '@/core/lib/use-server-state'
import { fmtDate } from '@/core/lib/format'
import { gapCall } from './AnswerField'
import type { Capture } from './store'

/**
 * What was said on WhatsApp by people who may say anything there (Roux, 23 Dec 2026): first what nobody could place yet,
 * then where the rest went, each with an undo. Admins only; the database decides (whatsapp_captures).
 */
export default function Captures(props: { captures: Capture[] }) {
  const router = useRouter()
  const [captures] = useServerState(props.captures)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const sort = captures.filter(c => c.status === 'to_sort' || c.status === 'confirm')
  const saved = captures.filter(c => c.status === 'saved')

  async function act(id: string, action: string) {
    setBusy(id); setError('')
    const r = await gapCall({ action: 'capture', id, what: action })
    setBusy('')
    if (r.error) return setError(r.error)
    router.refresh()
  }
  if (!sort.length && !saved.length) return null
  return (
    <section>
      {error && <p className="gap-error" role="alert">{error}</p>}
      {sort.length > 0 && <>
        <SectionHead title="Still to sort from WhatsApp" />
        <div className="v4-list">
          {sort.map(c => (
            <div key={c.id} className="v4-row">
              <span className="v4-row__main">
                <b className="gap-words">{c.said}</b>
                <small>{fmtDate(c.created_at, 'day')} {c.status === 'confirm' ? <Result tone="attention">Waiting for a yes on WhatsApp</Result> : c.label.startsWith('OK\'d: ') ? <Result tone="attention">Approved, still to do</Result> : null}</small>
              </span>
              <span className="v4-row__trail gap-acts">
                <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => act(c.id, 'sorted')}>Done</Button>
                <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => act(c.id, 'drop')}>Not needed</Button>
              </span>
            </div>
          ))}
        </div>
      </>}
      {saved.length > 0 && <>
        <SectionHead title="Saved from WhatsApp" />
        <div className="v4-list">
          {saved.map(c => (
            <div key={c.id} className="v4-row">
              <span className="v4-row__main">
                <b className="gap-words">{c.link ? <Link href={c.link} prefetch={false}>{c.label}</Link> : c.label}</b>
                <small>{fmtDate(c.created_at, 'day')}{c.place ? ` · ${c.place}` : ''}</small>
              </span>
              <span className="v4-row__trail"><Button size="sm" variant="quiet" disabled={!!busy} onClick={() => act(c.id, 'undo')}>Undo</Button></span>
            </div>
          ))}
        </div>
      </>}
    </section>
  )
}
