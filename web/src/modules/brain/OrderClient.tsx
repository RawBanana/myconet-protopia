'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, EmptyState, Icon, PageHeader, Result } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate, plural } from '@/core/lib/format'
import { STATE_LABEL, type Check, type Measure, type PathStep, type Signal, type StepWork } from './lib'
import { Answers, StepCard, useRun } from './parts'
import StepModal from './StepModal'
import ArrivalCards from './ArrivalCards'
import Missions from './Missions'
import WhoFilter, { useWho, WhoHas, WhoStep } from './WhoFilter'
import { isOn, missions, offered, seen, type Filter, type LeadOf, type Work, type World } from './who'
import { Decided } from './SessionClient'
import type { Chosen, Session } from './session'
import type { OrderPost } from '@/modules/marketing/plan/order'
import { PLATFORM_NAMES, STAND } from '@/modules/marketing/plan/lib'
import './brain.css'

const db = () => createClient() as unknown as SupabaseClient
export interface Dated { id: string; title: string; status: string; starts_on: string; ends_on: string | null }

/** Rows come from the server and follow it live (LiveRefresh), so nothing here copies them into state */
export default function OrderClient({ me, admin, today, world, open, first, projects, steps, work, dates, measures, signals, answered, sessions, chosen, posts }: {
  me: string; admin: boolean; today: string; world: World; open: Record<string, Work[]>; first: Filter; projects: { id: string; title: string; lead_user_id: string | null }[]; steps: PathStep[]; work: Record<string, StepWork>; dates: Dated[]
  measures: Measure[]; signals: Signal[]; answered: Signal[]; sessions: Session[]; chosen: Chosen[]
  /** What goes out in the next days; null while there is no posting plan */
  posts: { list: OrderPost[]; ready: number; of: number } | null
}) {
  const { busy, error, run } = useRun()
  const who = useWho(first, today, world.day)
  const people = world.people
  const [edit, setEdit] = useState<PathStep | 'new' | null>(null)
  const order = steps.filter(s => s.layer !== 'base')
  const base = steps.filter(s => s.layer === 'base')
  // What's under way comes after what's now and next: nobody has to scroll past it
  const front = order.filter(s => s.state === 'now' || s.state === 'next')
  const rest = order.filter(s => !front.includes(s))
  const values = new Map(measures.map(m => [m.key, m]))
  const name = (id: string | null) => people.find(p => p.id === id)?.name
  const mark = (s: PathStep) => (s.layer === 'goal' ? 'goal' as const : s.layer === 'base' ? 'base' as const : order.indexOf(s) + 1)
  const leadOf: LeadOf = s => s.lead_id ?? projects.find(p => p.id === s.initiative_id)?.lead_user_id ?? null
  const on = isOn(who.filter)
  const theirs = on ? seen(who.filter, world, steps, open, leadOf) : null
  const things = theirs ? new Set([...theirs.values()].flatMap(x => x.work.map(w => w.id))).size : 0
  // Your own list, or the one person's you picked: the same person sees the same thing everywhere
  const only = who.filter.picks.length === 1 && who.filter.picks[0].startsWith('p:') && !who.filter.here ? who.filter.picks[0].slice(2) : null
  const forWhom = only ?? (on ? null : me)
  const list = forWhom ? missions(forWhom, world, steps, open, leadOf, today, admin && forWhom === me) : []
  // Nobody who arrives has anything yet: what they could do says more than an empty list
  const onlySoon = world.arrivals.length > 0 && who.filter.picks.join() === 'soon' && !who.filter.here
  const tick = (c: Check) => void run(c.id, () => db().from('brain_checks').update({ done_at: c.done_at ? null : new Date().toISOString() }).eq('id', c.id))

  function card(s: PathStep, list: PathStep[]) {
    const i = list.indexOf(s)
    const move = (by: number) => {
      const ids = list.map(x => x.id)
      ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
      void run('order', () => db().rpc('brain_order', { p_ids: ids }))
    }
    return (
      <StepCard key={s.id} step={s} mark={mark(s)} work={s.initiative_id ? work[s.initiative_id] : undefined} lead={name(s.lead_id)} values={values} busy={busy} error={error} onTick={tick}
        onEdit={() => setEdit(s)} onMove={move} first={i === 0 || list[i - 1].layer !== s.layer} last={i === list.length - 1 || list[i + 1].layer !== s.layer} />
    )
  }

  return (
    <div className="v4-page brn">
      <PageHeader title="Order of events"
        subtitle="What we do now, what it unlocks, and how we’ll know it worked. Only the team sees this page."
        actions={<><Button variant="secondary" href="/order/scenarios">Scenarios</Button><Button href="/order/session">{sessions[0] && !sessions[0].ended_at ? 'Join the session' : 'Decide together'}</Button><Button variant="secondary" icon="plus" onClick={() => setEdit('new')}>Add a step</Button></>} />
      {error('order') && <p className="brn-error" role="alert">{error('order')}</p>}
      {!order.length && <EmptyState title="No steps yet" text="Add the first thing that has to be true, then what it makes possible." />}

      {steps.length > 0 && <WhoFilter me={me} world={world} today={today} filter={who.filter} set={who.set} setDay={who.setDay} />}

      {forWhom && <Missions key={forWhom} me={me} mine={forWhom === me} name={name(forWhom)?.split(' ')[0] ?? ''} list={list} people={people} onLead={id => setEdit(steps.find(s => s.id === id) ?? null)} />}

      {order.length > 1 && (
        <nav className="brn-rail" aria-label="The whole order">
          <ol>
            {order.map(s => (
              <li key={s.id} className={`brn-rail__${s.state}${theirs && !theirs.has(s.id) ? ' is-other' : ''}`}>
                <a href={`#step-${s.id}`}>
                  <span aria-hidden>{s.state === 'done' || s.state === 'running' ? <Icon name="check" size={14} /> : s.layer === 'goal' ? <Icon name="star" size={14} /> : mark(s)}</span>
                  <b>{s.title}</b>
                  <small>{s.layer === 'goal' ? 'Where it leads' : STATE_LABEL[s.state]}{theirs?.get(s.id)?.work.length ? `, ${theirs.get(s.id)!.work.length} to do` : ''}</small>
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}

      {who.filter.picks.includes('soon') && !who.filter.here && <ArrivalCards key={world.day} world={world} steps={steps} open={open} />}

      {theirs && !theirs.size && onlySoon ? null : theirs ? (
        <div className="brn-cols">
          <section>
            <div className="brn-head"><h2 role="status">{theirs.size ? `${plural(things, 'thing')} to do in ${plural(theirs.size, 'step')}` : 'Nothing in the order for this choice'}</h2></div>
            {theirs.size > 0
              ? <ol className="brn-path">{steps.filter(s => theirs.has(s.id)).map(s => <WhoStep key={s.id} step={s} mark={mark(s)} seen={theirs.get(s.id)!} lead={name(leadOf(s))} world={world} />)}</ol>
              : <p className="v4-hint">Nobody you chose has an open task or leads a step. Give them one from Everything, or choose someone else.</p>}
          </section>
          <div className="brn-beside"><WhoHas world={world} filter={who.filter} set={who.set} steps={steps} open={open} leadOf={leadOf} /></div>
        </div>
      ) : (
      <div className="brn-cols brn-order">
        <div>{front.length > 0 && <section><ol className="brn-path">{front.map(s => card(s, order))}</ol></section>}</div>

        <div className="brn-beside">
          {(signals.length > 0 || answered.length > 0) && <Answers signals={signals} answered={answered} name={name} busy={busy} error={error} run={run} />}
          {dates.length > 0 && (
            <section>
              <div className="brn-head"><h2>On the timeline</h2><Link className="brn-link" href="/calendar/year">The year</Link></div>
              <div className="v4-card brn-numbers brn-dates">
                {dates.map(d => <Link key={d.id} href="/calendar/year"><span>{d.title}{d.status === 'held' && <small>Dates held, not confirmed</small>}</span><b>{fmtDate(d.starts_on)}</b></Link>)}
              </div>
            </section>
          )}
          {posts && (
            <section>
              <div className="brn-head"><h2>What we post</h2><Link className="brn-link" href="/marketing/plan" prefetch={false}>{posts.ready} of {posts.of} ready this week</Link></div>
              <div className="v4-card brn-numbers brn-dates">
                {posts.list.map(p => <Link key={p.key} href={`/marketing/plan?week=${p.day}`} prefetch={false}><span>{p.title ?? p.slot}<small>{fmtDate(p.day, 'weekday')}, {p.at} · {p.places.map(x => PLATFORM_NAMES[x]).join(', ')}</small>{p.step && <small>Helps: {p.step}</small>}</span><Result tone={STAND[p.stand].tone} icon={null}>{STAND[p.stand].label}</Result></Link>)}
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
      )}
      {edit && <StepModal step={edit === 'new' ? null : edit} last={Math.max(0, ...steps.map(s => s.sort))} measures={measures} people={offered(people, edit === 'new' ? null : edit.lead_id)} projects={projects} onClose={() => setEdit(null)} />}
    </div>
  )
}
