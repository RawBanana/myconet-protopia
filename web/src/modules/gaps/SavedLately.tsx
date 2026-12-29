'use client'
import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import type { Busy, Failed } from '@/core/lib/use-each'
import AnswerField from './AnswerField'
import SortForm from './SortForm'
import type { Field } from './sort'
import { KIND_LABEL, type Capture, type Gap, type Person } from './store'

/** What was filled in lately, on WhatsApp or here, folded away under the gaps: each can be changed where it stands, or taken back */
export default function SavedLately({ captures, done, gaps, everyone, busy, failed, act, onSaved, nameOf }: {
  captures: Capture[]; done: Gap[]; gaps: Gap[]; everyone: Person[]; busy: Busy; failed: Failed
  act: (body: Record<string, unknown>, said?: string) => void; onSaved: (said: string, undo: Record<string, unknown>) => void; nameOf: (id: string | null) => string
}) {
  const [open, setOpen] = useState('')
  // An answer from WhatsApp is one entry, not also a filled-in gap
  const onWhatsApp = new Set(captures.filter(c => c.kind === 'answer').map(c => c.made_id))
  const rows = [
    ...captures.map(c => ({ at: c.created_at, c, g: null as Gap | null })),
    ...done.filter(g => !onWhatsApp.has(g.id)).map(g => ({ at: g.answered_at ?? '', c: null as Capture | null, g: g as Gap | null })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  if (!rows.length) return null

  return (
    <details className="gap-lately">
      <summary>Filled in lately ({rows.length})</summary>
      <div className="v4-list">
        {rows.map(({ c, g }) => {
          const id = (c ?? g)!.id
          const close = () => setOpen('')
          if (g) return (
            <div key={id} className="v4-row gap-saved">
              <span className="v4-row__main">
                <b className="gap-words">{g.about} · {g.kind === 'other' ? g.question : KIND_LABEL[g.kind]}</b>
                <small>{g.status === 'skipped' ? 'Not needed' : g.answer}{g.answered_at ? ` · ${fmtDate(g.answered_at, 'day')}` : ''}{g.via === 'whatsapp' ? ` · ${nameOf(g.answered_by)} on WhatsApp` : ''}</small>
                {failed(id) && <small className="gap-failed" role="alert">{failed(id)}</small>}
              </span>
              {open !== id && <span className="v4-row__trail gap-acts">
                {g.status !== 'skipped' && <Button size="sm" variant="quiet" disabled={busy(id)} onClick={() => setOpen(id)}>Change</Button>}
                <Button size="sm" variant="quiet" disabled={busy(id)} onClick={() => act({ action: g.status === 'skipped' ? 'reopen' : 'undo', id })}>{g.status === 'skipped' ? 'Put back' : 'Undo'}</Button>
              </span>}
              {open === id && <AnswerField change id={id} kind={g.kind} label={`${KIND_LABEL[g.kind]}, ${g.about}`} people={everyone} initial={g.answer ?? ''} onCancel={close} onSaved={() => { close(); onSaved(`${g.about} is changed.`, { action: 'undo', id }) }} />}
            </div>
          )
          const x = c!
          const gap = x.kind === 'answer' ? gaps.find(y => y.id === x.made_id && y.status === 'answered') : undefined
          const field = x.kind === 'correction' ? x.new?.field as Field | undefined : undefined
          const text = x.kind === 'brain' || x.kind === 'feedback'
          return (
            <div key={id} className="v4-row gap-saved">
              <span className="v4-row__main">
                <b className="gap-words">{x.link && x.link !== '/data-gaps' ? <Link href={x.link} prefetch={false}>{x.label}</Link> : x.label}</b>
                <small>{gap?.answer ? `${gap.answer} · ` : ''}{fmtDate(x.created_at, 'day')}{x.place && !gap ? ` · ${x.place}` : ''}</small>
                {failed(id) && <small className="gap-failed" role="alert">{failed(id)}</small>}
              </span>
              {open !== id && <span className="v4-row__trail gap-acts">
                {(gap || field || text) ? <Button size="sm" variant="quiet" disabled={busy(id)} onClick={() => setOpen(id)}>Change</Button> : x.link && x.link !== '/data-gaps' ? <Link className="v4-btn v4-btn--quiet v4-btn--sm" href={x.link} prefetch={false}><span>Open</span></Link> : null}
                <Button size="sm" variant="quiet" disabled={busy(id)} onClick={() => act({ action: 'capture', id, what: 'undo' })}>Undo</Button>
              </span>}
              {open === id && gap && <AnswerField change id={gap.id} kind={gap.kind} label={`${KIND_LABEL[gap.kind]}, ${gap.about}`} people={everyone} initial={gap.answer ?? ''} onCancel={close} onSaved={() => { close(); onSaved(`${gap.about} is changed.`, { action: 'capture', id, what: 'undo' }) }} />}
              {open === id && !gap && <SortForm fixed c={x} gaps={gaps} everyone={everyone} onCancel={close} onDone={(label, made) => { close(); onSaved(`Saved: ${label}.`, { action: 'capture', id: made, what: 'undo' }) }}
                start={field ? { kind: 'correction', person: x.made_id ?? '', field, value: field === 'diet' ? '' : String(x.new?.value ?? '') } : { kind: x.kind as 'brain' | 'feedback', note: x.label.split(' ')[0] }} />}
            </div>
          )
        })}
      </div>
    </details>
  )
}
