'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate } from '@/core/lib/format'
import { applicationOf, fits, knows, type Arrival, type BioRow, type Fit, type StayRow } from './arrivals'
import type { PathStep } from './lib'
import type { Work, World } from './who'

const db = () => createClient() as unknown as SupabaseClient
const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10)

export interface Known { stays: StayRow[]; bios: BioRow[] }
/**
 * What people applied with and what their profiles say, read only when it's asked for. The database decides: only who
 * manages stays gets an application, the others see just what is on a profile. null: still reading
 */
export function useKnown(day: string, on: boolean): Known | null {
  const [got, setGot] = useState<Known | null>(null)
  useEffect(() => {
    if (!on) return
    let left = false
    void Promise.all([
      db().from('stays').select('check_in, hours_per_week, skills, wish, answers, stay_people(profile_id, first_name, is_booker, is_child)')
        .gte('check_out', day).lte('check_in', plus(day, 14)).not('stage', 'in', '(left,not_coming,waiting_list)').order('check_in').limit(200),
      db().from('user_bio').select('user_id, skills, interests').limit(2000),
    ]).then(([s, b]) => { if (!left) setGot({ stays: (s.data ?? []) as unknown as StayRow[], bios: (b.data ?? []) as BioRow[] }) })
    return () => { left = true }
  }, [day, on])
  return got
}

interface Own { step: string; title: string; by: string }
interface Given { title: string; undo: () => PromiseLike<{ error: { message: string } | null }> }

/** Who arrives in the two weeks to come, what they wrote when they applied, and what in the order of events that fits */
export default function ArrivalCards({ world: w, steps, open }: { world: World; steps: PathStep[]; open: Record<string, Work[]> }) {
  const known = useKnown(w.day, true)
  const people = useMemo(() => w.arrivals.map(a => {
    const app = known ? applicationOf(a, known.stays) : null, bio = a.id ? known?.bios.find(b => b.user_id === a.id) : undefined
    return { ...a, app, knows: knows([...(app?.skills ?? []), ...(bio?.skills ?? []), ...(bio?.interests ?? [])], [app?.brings, app?.about, app?.wish]) }
  }), [w.arrivals, known])
  const ideas = useMemo(() => fits(people, steps, open, w), [people, steps, open, w])
  if (!w.arrivals.length) return null
  return (
    <section className="brn-arrivals" aria-label="Arriving in two weeks">
      <div className="brn-head"><h2>What they could do when they arrive</h2></div>
      <p className="v4-hint">From what they wrote when they applied and what their profile says. Nothing is given to anyone until you tap, and no message goes out when you do.</p>
      <ul>{people.map(p => <ArrivalCard key={p.key} person={p} ideas={ideas.get(p.key) ?? []} reading={!known} steps={steps} open={open} />)}</ul>
    </section>
  )
}

function ArrivalCard({ person: p, ideas, reading, steps, open }: { person: Arrival & { app: ReturnType<typeof applicationOf> }; ideas: Fit[]; reading: boolean; steps: PathStep[]; open: Record<string, Work[]> }) {
  const [own, setOwn] = useState<Own | null>(null)
  const [given, setGiven] = useState<Given | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const first = p.name.split(' ')[0]
  const places = steps.filter(s => s.initiative_id && s.state !== 'done' && s.state !== 'parked')
  // Two steps can share a project
  const has = [...new Map(steps.flatMap(s => (s.initiative_id ? open[s.initiative_id] ?? [] : [])).filter(x => (p.id ? x.ownerId === p.id || x.others.includes(p.id) : x.ownerName === p.name) && x.title !== given?.title).map(x => [x.id, x])).values()]
  const said = [p.app?.brings, p.app?.about, p.app?.wish].filter(Boolean) as string[]

  async function go(title: string, make: () => Promise<{ error?: string; undo?: Given['undo'] }>) {
    setBusy(true); setError('')
    const r = await make()
    setBusy(false)
    if (r.error || !r.undo) return setError(r.error ?? 'That didn’t work. Try again.')
    setGiven({ title, undo: r.undo }); setOwn(null)
  }
  /** Only while nobody has it: two people of the team can be giving things out at once */
  const give = (x: Work) => go(x.title, async () => {
    const card = x.kind === 'card'
    const to = card ? { lead_user_id: p.id } : p.id ? { assignee_id: p.id, assignee_name: null } : { assignee_id: null, assignee_name: p.name }
    const none = card ? { lead_user_id: null } : { assignee_id: null, assignee_name: null }
    const from = () => db().from(card ? 'projects' : 'deliverables')
    let q = from().update(to).eq('id', x.id).is(card ? 'lead_user_id' : 'assignee_id', null)
    if (!card) q = q.is('assignee_name', null)
    const { data, error: e } = await q.select('id')
    if (e) return { error: e.message }
    if (!data?.length) return { error: 'Someone else has it by now, or you can’t give this out.' }
    return { undo: () => from().update(none).eq('id', x.id) }
  })
  const make = (o: Own) => go(o.title.trim(), async () => {
    const step = places.find(s => s.id === o.step)
    if (!step) return { error: 'Choose the step it belongs to.' }
    const { data, error: e } = await db().from('deliverables').insert({
      title: o.title.trim(), initiative_id: step.initiative_id, status: 'backlog', progress: 0, due_date: o.by || null, ...(p.id ? { assignee_id: p.id } : { assignee_name: p.name }),
    }).select('id').single()
    return e ? { error: e.message } : { undo: () => db().from('deliverables').delete().eq('id', data.id) }
  })
  const undo = async () => {
    if (!given) return
    setBusy(true); setError('')
    const { error: e } = await given.undo()
    setBusy(false)
    if (e) setError(e.message); else setGiven(null)
  }

  return (
    <li className="v4-card brn-arrival">
      <div>
        <h3 translate="no">{p.name}</h3>
        <p className="v4-hint">Arrives on {fmtDate(p.day)}{p.app?.hours ? <>, offers {p.app.hours} hours a week</> : null}</p>
      </div>
      {said[0] && <blockquote translate="no">{said[0].length > 170 ? `${said[0].slice(0, 160).trimEnd()}…` : said[0]}</blockquote>}
      {(said.length > 1 || (said[0]?.length ?? 0) > 170) && <details><summary>All they wrote</summary>{said.map((t, i) => <p key={i} translate="no">{t}</p>)}</details>}
      {has.length > 0 && <ul className="brn-tasks" aria-label="Has already">{has.map(x => <li key={x.id}><span><Link href={x.href} prefetch={false}>{x.title}</Link></span><small>Has it already</small></li>)}</ul>}
      {given && <p className="brn-arrival__given" role="status"><span>{first} now has “{given.title}”.</span><Button size="sm" variant="quiet" disabled={busy} onClick={() => void undo()}>Undo</Button></p>}
      {reading
        ? <p className="v4-hint">Reading what they wrote…</p>
        : ideas.length > 0
          ? <ul className="brn-arrival__ideas">{ideas.map(f => (
              <li key={`${f.step.id}-${f.work?.id}`}>
                <span>{f.work ? f.work.title : <>Something of their own in “{f.step.title}”</>}<small>{f.work && <>Part of “{f.step.title}”. </>}{f.parent && <>It belongs to the task “{f.parent}”. </>}{f.circle && <>For the circle {f.circle}. </>}{f.as === 'skill' ? <>They’re good at or curious about “{f.word}”.</> : <>In their own words: “{f.word}”.</>}</small></span>
                {f.work
                  ? <Button size="sm" variant="secondary" disabled={busy} aria-label={`Give “${f.work.title}” to ${p.name}`} onClick={() => void give(f.work!)}>Give it to {first}</Button>
                  : <Button size="sm" variant="secondary" disabled={busy} aria-label={`Write something for ${p.name} in “${f.step.title}”`} onClick={() => setOwn({ step: f.step.id, title: '', by: '' })}>Write it down</Button>}
              </li>
            ))}</ul>
          : !has.length && !given && <p className="v4-hint">{said.length || p.app?.skills.length ? 'Nothing that’s still free fits what they wrote. You can give them something of their own.' : 'There’s no application to read here. You can still give them something.'}</p>}
      {own ? (
        <form className="brn-arrival__own" onSubmit={e => { e.preventDefault(); if (own.title.trim()) void make(own) }}>
          <label>What they’d do<input className="v4-input" autoFocus maxLength={200} value={own.title} onChange={e => setOwn({ ...own, title: e.target.value })} /></label>
          <label>For which step<select className="v4-input" value={own.step} onChange={e => setOwn({ ...own, step: e.target.value })}>{places.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
          <label>Done by (if there’s a date)<input type="date" className="v4-input" min={p.day} value={own.by} onChange={e => setOwn({ ...own, by: e.target.value })} /></label>
          <div className="brn-actions"><Button size="sm" type="submit" disabled={busy || !own.title.trim()}>{busy ? 'One moment…' : <>Give it to {first}</>}</Button><Button size="sm" variant="quiet" onClick={() => setOwn(null)}>Cancel</Button></div>
        </form>
      ) : !reading && places.length > 0 && <div><Button size="sm" variant="quiet" icon="plus" onClick={() => setOwn({ step: ideas[0]?.step.id ?? places[0].id, title: '', by: '' })}>Something of their own</Button></div>}
      {error && <p className="brn-error" role="alert">{error}</p>}
    </li>
  )
}
