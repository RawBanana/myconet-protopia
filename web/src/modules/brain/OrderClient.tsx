'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, EmptyState, Icon, PageHeader } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate, plural } from '@/core/lib/format'
import { STATE_LABEL, type Check, type Measure, type PathStep, type Signal, type StepWork } from './lib'
import { SignalCard, StepCard, useRun } from './parts'
import StepModal from './StepModal'
import { Decided } from './SessionClient'
import type { Chosen, Session } from './session'
import './brain.css'

const db = () => createClient() as unknown as SupabaseClient
export interface Dated { id: string; title: string; status: string; starts_on: string; ends_on: string | null }

/** Rows come from the server and follow it live (LiveRefresh), so nothing here copies them into state */
export default function OrderClient({ people, projects, steps, work, dates, measures, signal, waiting, sessions, chosen }: {
  people: { id: string; name: string }[]; projects: { id: string; title: string }[]; steps: PathStep[]; work: Record<string, StepWork>; dates: Dated[]
  measures: Measure[]; signal: Signal | null; waiting: number; sessions: Session[]; chosen: Chosen[]
}) {
  const { busy, error, run } = useRun()
  const [edit, setEdit] = useState<PathStep | 'new' | null>(null)
  const order = steps.filter(s => s.layer !== 'base')
  const base = steps.filter(s => s.layer === 'base')
  // What's under way comes after what's now and next: nobody has to scroll past it
  const front = order.filter(s => s.state === 'now' || s.state === 'next')
  const rest = order.filter(s => !front.includes(s))
  const values = new Map(measures.map(m => [m.key, m]))
  const name = (id: string | null) => people.find(p => p.id === id)?.name
  const mark = (s: PathStep) => (s.layer === 'goal' ? 'goal' as const : s.layer === 'base' ? 'base' as const : order.indexOf(s) + 1)
  const tick = (c: Check) => void run(c.id, () => db().from('brain_checks').update({ done_at: c.done_at ? null : new Date().toISOString() }).eq('id', c.id))

  function card(s: PathStep, list: PathStep[]) {
    const i = list.indexOf(s)
    const move = (by: number) => {
      const ids = list.map(x => x.id)
      ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
      void run('order', () => db().rpc('brain_order', { p_ids: ids }))
    }
    return (
      <StepCard key={s.id} step={s} mark={mark(s)} work={s.initiative_id ? work[s.initiative_id] : undefined} lead={name(s.lead_id)} values={values} busy={busy} onTick={tick}
        onEdit={() => setEdit(s)} onMove={move} first={i === 0 || list[i - 1].layer !== s.layer} last={i === list.length - 1 || list[i + 1].layer !== s.layer} />
    )
  }

  return (
    <div className="v4-page brn">
      <PageHeader title="Order of events"
        subtitle="What we do now, what it unlocks, and how we’ll know it worked. Only the team sees this page."
        actions={<><Button href="/order/session">{sessions[0] && !sessions[0].ended_at ? 'Join the session' : 'Decide together'}</Button><Button variant="secondary" icon="plus" onClick={() => setEdit('new')}>Add a step</Button></>} />
      {error && <p className="brn-error" role="alert">{error}</p>}
      {!order.length && <EmptyState title="No steps yet" text="Add the first thing that has to be true, then what it makes possible." />}

      {order.length > 1 && (
        <nav className="brn-rail" aria-label="The whole order">
          <ol>
            {order.map(s => (
              <li key={s.id} className={`brn-rail__${s.state}`}>
                <a href={`#step-${s.id}`}>
                  <span aria-hidden>{s.state === 'done' || s.state === 'running' ? <Icon name="check" size={14} /> : s.layer === 'goal' ? <Icon name="star" size={14} /> : mark(s)}</span>
                  <b>{s.title}</b>
                  <small>{s.layer === 'goal' ? 'Where it leads' : STATE_LABEL[s.state]}</small>
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}

      <div className="brn-cols brn-order">
        <div>{front.length > 0 && <section><ol className="brn-path">{front.map(s => card(s, order))}</ol></section>}</div>

        <div className="brn-beside">
          {signal && (
            <section>
              <div className="brn-head"><h2>Waiting for one answer</h2>{waiting > 1 && <Link className="brn-link" href="/brain">All {waiting}</Link>}</div>
              <SignalCard signal={signal} busy={busy} run={run} />
            </section>
          )}
          {dates.length > 0 && (
            <section>
              <div className="brn-head"><h2>On the timeline</h2><Link className="brn-link" href="/calendar/year">The year</Link></div>
              <div className="v4-card brn-numbers brn-dates">
                {dates.map(d => <Link key={d.id} href="/calendar/year"><span>{d.title}{d.status === 'held' && <small>Dates held, not confirmed</small>}</span><b>{fmtDate(d.starts_on)}</b></Link>)}
              </div>
            </section>
          )}
          {sessions.some(s => s.ended_at) && (
            <section>
              <div className="brn-head"><h2>What we decided together</h2></div>
              {sessions.filter(s => s.ended_at).map(s => {
                const mine = chosen.filter(c => c.session_id === s.id)
                return (
                  <details className="brn-more" key={s.id}>
                    <summary>{fmtDate(s.started_at)}: {plural(mine.length, 'decision')}</summary>
                    <p className="v4-hint">With {s.present.map(id => name(id)).filter(Boolean).join(', ') || 'nobody noted'}</p>
                    {mine.length > 0 && <Decided chosen={mine} name={name} />}
                  </details>
                )
              })}
            </section>
          )}
          <section>
            <div className="brn-head"><h2>What feeds it</h2></div>
            <p className="v4-hint">The <Link href="/brain">living brain</Link> counts the numbers every hour, and suggests what to do when one of them needs it. Tell it something and it sorts the rest.</p>
          </section>
        </div>

        <div>
          {rest.length > 0 && (
            <section>
              <div className="brn-head"><h2>The rest of the order</h2></div>
              <ol className="brn-path">{rest.map(s => card(s, order))}</ol>
            </section>
          )}
          {base.length > 0 && (
            <section>
              <div className="brn-head"><h2>Underneath, every day</h2></div>
              <p className="v4-hint">These carry everything above. They’re never finished, so they’re watched all the time.</p>
              <ol className="brn-path">{base.map(s => card(s, base))}</ol>
            </section>
          )}
        </div>
      </div>
      {edit && <StepModal step={edit === 'new' ? null : edit} last={Math.max(0, ...steps.map(s => s.sort))} measures={measures} people={people} projects={projects} onClose={() => setEdit(null)} />}
    </div>
  )
}
