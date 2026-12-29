'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button, Icon } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate } from '@/core/lib/format'
import { useEach } from '@/core/lib/use-each'
import type { Mission } from './who'

const FIRST = 4

/**
 * What this person can cross off next, by name: their own things, whom to ask about what, and what still needs someone
 * (Roux, 29 Dec 2026). Each line saves by itself, so nobody waits for one before ticking the next. A ticked line stays,
 * crossed off, until the page is left: a wrong tap is taken back where it was made.
 */
export default function Missions({ me, mine, name, list, people, onLead }: { me: string; mine: boolean; name: string; list: Mission[]; people: { id: string; name: string }[]; onLead: (step: string) => void }) {
  const { run, busy: saving, error } = useEach()
  const [done, setDone] = useState<Map<string, { m: Mission; at: number; was: string }>>(new Map())
  const [all, setAll] = useState(false)

  async function mark(m: Mission, back: boolean) {
    if (!m.work) return
    const task = m.work.id, was = done.get(m.key)?.was ?? m.work.status, at = Math.max(0, lines.findIndex(x => x.key === m.key))
    // Your own task, whatever your role: the same as on Today. A null leaves the notes as they are; the generated types don't know
    if (!await run(m.key, () => createClient().rpc('update_my_task', { p_task: task, p_status: back ? was : 'done', p_notes: null as unknown as string }))) return
    setDone(d => { const n = new Map(d); if (back) n.delete(m.key); else n.set(m.key, { m, was, at }); return n })
  }

  // The page follows the server, which no longer sends what's done: it keeps its place here
  const lines = list.filter(m => !done.has(m.key))
  for (const x of [...done.values()].sort((a, b) => a.at - b.at)) lines.splice(Math.min(x.at, lines.length), 0, x.m)
  const shown = all ? lines : lines.slice(0, FIRST + done.size)
  const who = (m: Mission) => (m.who?.id ? people.find(p => p.id === m.who!.id)?.name : m.who?.name) ?? 'Someone'

  const title = (m: Mission) => m.kind === 'do' ? m.work!.title
    : m.kind === 'ask' ? <>Ask {who(m)} about “{m.work!.title}”</>
      : m.kind === 'find' ? <>Find someone for “{m.work!.title}”</> : <>Choose who leads “{m.step.title}”</>
  const why = (m: Mission) => [
    m.why === 'late' ? `Was due ${fmtDate(m.work!.due!)}` : m.why === 'still' ? 'No change for two weeks' : m.work?.due ? `By ${fmtDate(m.work.due)}` : null,
    m.kind !== 'lead' && `For the step “${m.step.title}”`,
  ].filter(Boolean).join(' · ')

  return (
    <section className="brn-missions" aria-label={mine ? 'Next for you' : `Next for ${name}`}>
      <div className="brn-head"><h2>{lines.length ? (mine ? `${name}, this is next for you` : <>Next for {name}</>) : (mine ? `${name}, you’re all caught up` : `${name} is all caught up`)}</h2></div>
      {lines.length > 0 && (
        <ol className="v4-card">
          {shown.map(m => {
            const off = done.has(m.key), busy = saving(m.key)
            return (
              <li key={m.key} className={off ? 'is-off' : undefined}>
                <span>{m.work ? <Link href={m.work.href} prefetch={false}>{title(m)}</Link> : <b>{title(m)}</b>}<small>{why(m)}</small>
                  {error(m.key) && <small className="brn-error" role="alert">{error(m.key)}</small>}</span>
                {m.kind === 'lead' ? <Button size="sm" variant="secondary" onClick={() => onLead(m.step.id)}>Choose</Button>
                  : off ? <Button size="sm" variant="quiet" disabled={busy} aria-label={`Undo: ${m.work!.title}`} onClick={() => void mark(m, true)}>Undo</Button>
                    : mine && m.kind === 'do' && m.work!.kind === 'task' && m.work!.ownerId === me ? <Button size="sm" variant="secondary" disabled={busy} aria-label={`Done: ${m.work!.title}`} onClick={() => void mark(m, false)}>{busy ? 'Saving…' : 'Done'}</Button>
                      : <Link className="brn-missions__go" href={m.work!.href} prefetch={false} aria-label={`Open “${m.work!.title}”`}><Icon name="right" size={16} /></Link>}
              </li>
            )
          })}
        </ol>
      )}
      {lines.length > shown.length && <Button size="sm" variant="quiet" onClick={() => setAll(true)}>{lines.length - shown.length} more</Button>}
      {!lines.length && mine && <p className="v4-hint">Nothing in the order is waiting for you. Choose “With nobody yet” to take something on.</p>}
    </section>
  )
}
