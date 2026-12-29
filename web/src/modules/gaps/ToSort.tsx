'use client'
import { useState } from 'react'
import { Button, Result, SectionHead } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import type { Busy, Failed } from '@/core/lib/use-each'
import SortForm from './SortForm'
import { suggest } from './sort'
import type { Capture, Gap, Person } from './store'

/**
 * What was said on WhatsApp and nobody could place yet (Roux, 23 Dec 2026), to deal with right here (28 Dec): each has the
 * likely next thing as its first button, "Something else" for the rest, and Done or Not needed. Admins only.
 */
export default function ToSort({ captures, gaps, everyone, today, busy, failed, act, onSorted }: {
  captures: Capture[]; gaps: Gap[]; everyone: Person[]; today: string; busy: Busy; failed: Failed
  act: (body: Record<string, unknown>, said?: string) => void; onSorted: (id: string, label: string, made: string) => void
}) {
  const [open, setOpen] = useState<{ id: string; other: boolean } | null>(null)
  const [all, setAll] = useState(false)
  if (!captures.length) return null
  return (
    <section>
      <SectionHead title={`Still to sort from WhatsApp (${captures.length})`} />
      <div className="gap-list">
        {(all ? captures : captures.slice(0, 5)).map(c => {
          const s = suggest(c.said, everyone, today)
          return (
            <article key={c.id} className="gap-card gap-said-card">
              <b className="gap-words">{c.said}</b>
              <small>{fmtDate(c.created_at, 'day')} {c.status === 'confirm' ? <Result tone="attention">Waiting for a yes on WhatsApp</Result> : c.label.startsWith('OK\'d: ') ? <Result tone="attention">Approved, still to do</Result> : null}</small>
              {open?.id === c.id
                ? <SortForm key={String(open.other)} c={c} gaps={gaps} everyone={everyone} start={open.other && s.href === undefined ? { kind: s.kind === 'task' ? 'correction' : 'task' } : { kind: s.kind, ...(s.person ? { person: s.person } : {}), ...(s.field ? { field: s.field } : {}) }}
                    onCancel={() => setOpen(null)} onDone={(label, made) => { setOpen(null); onSorted(c.id, label, made) }} />
                : <div className="gap-acts gap-acts--row">
                    {s.href ? <Button size="sm" href={s.href}>{s.label}</Button> : <Button size="sm" disabled={busy(c.id)} onClick={() => setOpen({ id: c.id, other: false })}>{s.label}</Button>}
                    <Button size="sm" variant="secondary" disabled={busy(c.id)} onClick={() => setOpen({ id: c.id, other: true })}>Something else</Button>
                    <span>
                      <Button size="sm" variant="quiet" disabled={busy(c.id)} onClick={() => act({ action: 'capture', id: c.id, what: 'sorted' }, 'Marked as done.')}>Done</Button>
                      <Button size="sm" variant="quiet" disabled={busy(c.id)} onClick={() => act({ action: 'capture', id: c.id, what: 'drop' }, 'Taken off the list.')}>Not needed</Button>
                    </span>
                  </div>}
              {failed(c.id) && <p className="gap-failed" role="alert">{failed(c.id)}</p>}
            </article>
          )
        })}
      </div>
      {captures.length > 5 && !all && <p className="gap-more"><Button size="sm" variant="secondary" onClick={() => setAll(true)}>{`Show all ${captures.length}`}</Button></p>}
    </section>
  )
}
