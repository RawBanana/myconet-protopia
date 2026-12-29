'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button, EmptyState, PageHeader } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { useTieCall } from './call'
import { HOLD_LABEL, type Handover, type Held } from './ties'
import './ties.css'

interface Person { id: string; name: string }
const keyOf = (h: Held) => `${h.kind}:${h.id ?? h.title}`

/** What leaving people still hold, one card each: pass it on, put it back for anyone, or say they keep it */
export default function HandoverPage({ board, people, team }: { board: Handover[]; people: Person[]; team: boolean }) {
  const gone = new Set(board.filter(b => b.gone).map(b => b.id))
  return (
    <div className="v4-page">
      <PageHeader back={{ href: '/dashboard', label: 'Today' }} title="Hand over"
        subtitle={team ? 'What’s still in the name of people who left or leave soon. Pass it on, so nothing stops when someone goes.' : 'What’s still in your name. Pass it on before you go, or keep it and help from afar.'}
        actions={team ? <Button size="sm" variant="secondary" icon="key" href="/admin/accounts">Accounts and logins</Button> : undefined} />
      {!board.length && <EmptyState icon="handshake" title="Nothing to hand over" text="When someone leaves with tasks, projects or roles in their name, they show here ten days before." />}
      <div className="tie-cards">
        {board.map(b => <PersonCard key={b.id} person={b} people={people.filter(p => p.id !== b.id && !gone.has(p.id))} />)}
      </div>
    </div>
  )
}

function PersonCard({ person: b, people }: { person: Handover; people: Person[] }) {
  const { call, busy: saving, error } = useTieCall()
  // Passing on, putting back and keeping are about the same things, so they wait for each other; each Undo is its own
  const busy = saving(b.id)
  const can = b.items.filter(i => i.act && i.id), elsewhere = b.items.filter(i => !i.act || !i.id)
  const [off, setOff] = useState<string[]>([])
  const [to, setTo] = useState('')
  const picked = can.filter(i => !off.includes(keyOf(i)))
  const give = async (p_to: string | null) => {
    if (await call(b.id, 'handover_give', { p_from: b.id, p_to, p_items: picked.map(i => ({ kind: i.kind, id: i.id })) })) setTo('')
  }
  return (
    <section className="v4-card tie-card" aria-label={b.name}>
      <header><h2>{b.me ? 'You' : b.name}</h2><small>{b.gone ? 'Left' : b.me ? 'You leave' : 'Leaves'} {fmtDate(b.leaves_on, 'weekday')}</small></header>
      {can.length > 0 && (
        <>
          {can.length > 3 && (
            <div className="tie-other">
              <Button variant="quiet" size="sm" disabled={busy} onClick={() => setOff(picked.length ? can.map(keyOf) : [])}>{picked.length ? 'Select none' : 'Select all'}</Button>
            </div>
          )}
          <ul className="tie-items">
            {can.map(i => (
              <li key={keyOf(i)}>
                <label>
                  <input type="checkbox" checked={!off.includes(keyOf(i))} disabled={busy}
                    onChange={e => setOff(o => (e.target.checked ? o.filter(k => k !== keyOf(i)) : [...o, keyOf(i)]))} />
                  <span><b>{i.title}</b><small>{HOLD_LABEL[i.kind]}{i.due && ` · ${fmtDate(i.due)}`}</small></span>
                </label>
                <Link href={i.href} prefetch={false} aria-label={`Open ${i.title}`}>Open</Link>
              </li>
            ))}
          </ul>
          <div className="tie-give">
            <select className="v4-input" aria-label="Pass on to" value={to} disabled={busy} onChange={e => setTo(e.target.value)}>
              <option value="">Pass on to…</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <Button disabled={busy || !to || !picked.length} onClick={() => give(to)}>Pass on {picked.length}</Button>
          </div>
          <div className="tie-other">
            <Button variant="quiet" size="sm" disabled={busy || !picked.length} onClick={() => give(null)}>Put back for anyone to take</Button>
          </div>
        </>
      )}
      {elsewhere.length > 0 && (
        <div className="tie-elsewhere">
          <small>Changed on their own page</small>
          {elsewhere.map(i => <Link key={keyOf(i)} href={i.href} prefetch={false}>{HOLD_LABEL[i.kind]}: {i.title}</Link>)}
        </div>
      )}
      {b.items.length > 0 && <div className="tie-other"><Button variant="quiet" size="sm" disabled={busy} onClick={() => call(b.id, 'handover_keep', { p_person: b.id })}>{b.me ? 'I’ll keep it and help from afar' : 'They keep it and help from afar'}</Button></div>}
      {b.moved.length > 0 && (
        <div className="tie-moved">
          <small>Passed on</small>
          <ul>{b.moved.map(m => (
            <li key={m.log}><span>{m.title} <em>{m.to ? `to ${m.to}` : 'back for anyone'}</em>{error(m.log) && <small className="tie-error" role="alert">{error(m.log)}</small>}</span>
              <Button variant="quiet" size="sm" disabled={saving(m.log)} aria-label={`Undo ${m.title}`} onClick={() => call(m.log, 'handover_undo', { p_log: m.log })}>Undo</Button></li>
          ))}</ul>
        </div>
      )}
      {error(b.id) && <p className="tie-error" role="alert">{error(b.id)}</p>}
    </section>
  )
}
