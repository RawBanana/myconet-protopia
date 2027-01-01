'use client'

/**
 * What the team changes on someone's own page (Roux, 28 Dec 2026: "there's no way for me to assign his stay, assign his
 * booking, assign his room. I can just see his thing"). Their stay and room use the same windows as the Bookings calendar
 * (m20-stays/admin/RoomPlan.tsx, AddPerson.tsx); food, contact details, duties and tasks change where they stand. The
 * database decides who may: a stay needs an admin, the rest the stays team.
 */
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Icon } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { useEach } from '@/core/lib/use-each'
import { AddPerson } from '@/modules/m20-stays/admin/AddPerson'
import { Inline } from '@/modules/m20-stays/admin/Inline'
import { MoveButton } from '@/modules/m20-stays/admin/RoomPlan'
import { setDetails, undoAdd } from '@/modules/m20-stays/admin/rooms-client'
import { StatusPill } from '@/modules/m20-stays/admin/StatusPill'
import { dates } from '@/modules/m20-stays/lib/show'
import { BOOKED, EARLY } from '@/modules/m20-stays/lib/stages'
import BirthdayEdit from '@/modules/birthdays/BirthdayEdit'
import type { Birthday } from '@/modules/birthdays/birthdays'
import '@/modules/m20-stays/panel.css'
import '@/modules/m20-stays/rooms.css'
import type { BoardDuty, BoardPerson } from './lenses'
import type { PersonStay, PersonTask } from './person-server'
import { agoWords, weekday } from './words'

export interface Who { profileId: string | null; personId: string | null; name: string }
const db = () => createClient() as unknown as SupabaseClient
/** One change at a time, with what went wrong */
function useChange() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(fn: () => Promise<string | null>): Promise<boolean> {
    setBusy(true); setError('')
    const wrong = await fn().catch(e => (e instanceof Error ? e.message : String(e)))
    setBusy(false)
    if (wrong) setError(wrong)
    else router.refresh()
    return !wrong
  }
  return { busy, error, run }
}

/** Every stay with its rooms, and what an admin can do with it */
export function StayList({ who, stays, today, admin, here }: { who: Who; stays: PersonStay[]; today: string; admin: boolean; here: boolean }) {
  const { error, run } = useChange()
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState<{ text: string; stayId: string } | null>(null)
  const open = stays.filter(s => BOOKED.includes(s.stage) || EARLY.includes(s.stage) || s.stage === 'waiting_list')
  return (
    <>
      {stays.length === 0 ? <p className="ppl-none">{here ? 'Lives here: no stay booked.' : 'No stay yet.'}</p> : (
        <ul>{stays.map(s => (
          <li key={s.id} className="ppl-stay">
            <Link href={`/admin/stays/${s.id}`}><b>{dates(s.from, s.to)}</b><small>{[s.rooms.length > 1 ? null : s.place ?? (open.includes(s) ? 'No room yet' : null), s.ref, s.booker ? null : 'booked by someone else'].filter(Boolean).join(' · ')}</small>
              {s.rooms.length > 1 && s.rooms.map(r => <small key={r.from}>{r.name}, {dates(r.from, r.to)}</small>)}</Link>
            <StatusPill status={s.status} />
            {admin && open.includes(s) && s.legs.length > 0 && (
              <div className="ppl-does">
                <MoveButton who={{ stayId: s.id, name: who.name, stage: s.stage, legs: s.legs }} today={today} /> <MoveButton split who={{ stayId: s.id, name: who.name, stage: s.stage, legs: s.legs }} today={today} />
                <MoveButton dates who={{ stayId: s.id, name: who.name, stage: s.stage, legs: s.legs }} today={today} />
              </div>
            )}
            {admin && open.includes(s) && !s.legs.length && <div className="ppl-does"><Button size="sm" variant="secondary" icon="calendar" href={`/admin/stays/${s.id}`}>Pick dates</Button></div>}
          </li>
        ))}</ul>
      )}
      {admin && <div className="ppl-does"><Button size="sm" variant={open.length ? 'secondary' : 'primary'} icon="plus" onClick={() => { setAdded(null); setAdding(true) }}>{stays.length ? 'Add another stay' : 'Give them a stay'}</Button></div>}
      {added && <p className="rp-quiet" role="status">{added.text} <button type="button" className="rp-undo" onClick={() => void run(async () => { const r = await undoAdd(added.stayId); if (r.ok) setAdded(null); return r.ok ? null : r.error })}>Undo</button></p>}
      {error && <p className="rp-bad" role="alert">{error}</p>}
      {adding && <AddDialog who={who} today={today} close={() => setAdding(false)} added={setAdded} />}
    </>
  )
}
function AddDialog({ who, today, close, added }: { who: Who; today: string; close: () => void; added: (d: { text: string; stayId: string }) => void }) {
  const router = useRouter()
  return <AddPerson start={{ person: { profileId: who.profileId, name: who.name } }} today={today} onClose={close} onDone={d => { close(); added(d); router.refresh() }} />
}

const DIETS = [{ value: 'vegetarian', label: 'Vegetarian' }, { value: 'vegan', label: 'Vegan' }, { value: 'gluten_free', label: 'Gluten-free' }, { value: 'dairy_free', label: 'Dairy-free' }]

export function ContactEdit({ who, contact, birthday }: { who: Who; contact: NonNullable<BoardPerson['contact']>; birthday: Birthday | null }) {
  const router = useRouter()
  const save = (d: Parameters<typeof setDetails>[1]) => async () => { const r = await setDetails(who, d); if (r.ok) router.refresh(); return r.ok ? null : r.error }
  return (
    <dl className="pp-dl ppl-edits">
      <Inline label="Phone" kind="tel" value={contact.phone ?? ''} show={contact.phone ? `${contact.phone}${contact.noWhatsapp ? ' (no WhatsApp)' : ''}` : null} placeholder="Add, like +506 8888 0000" can save={v => save({ phone: v })()} />
      <Inline label="Email" kind="email" value={contact.email ?? ''} placeholder="Add" can save={v => save({ email: v })()} />
      <BirthdayEdit who={who} birthday={birthday} />
    </dl>
  )
}

export function FoodEdit({ who, food }: { who: Who; food: NonNullable<BoardPerson['food']> }) {
  const { busy, error, run } = useChange()
  const router = useRouter()
  const save = async (d: Parameters<typeof setDetails>[1]) => { const r = await setDetails(who, d); if (r.ok) router.refresh(); return r.ok ? null : r.error }
  // 'none' is an answer too: they eat everything. A diet in their own words is stored as 'other' (user_food)
  const pick = (list: string[]) => run(() => save({ diet: list.length ? list : ['none'] }))
  const on = (v: string) => food.diet.includes(v)
  return (
    <>
      <div className="ppl-chips" role="group" aria-label="What they eat">
        <button type="button" aria-pressed={food.answered && food.diet.length === 0} disabled={busy} onClick={() => void pick([])}>Everything</button>
        {DIETS.map(d => <button key={d.value} type="button" aria-pressed={on(d.value)} disabled={busy} onClick={() => void pick(on(d.value) ? food.diet.filter(x => x !== d.value) : [...food.diet, d.value])}>{d.label}</button>)}
      </div>
      <dl className="pp-dl ppl-edits">
        <Inline label="Also" value={food.other ?? ''} placeholder="No onions, eats fish…" can max={200}
          save={v => save({ dietOther: v, diet: v ? [...new Set([...food.diet, 'other'])] : food.diet.filter(x => x !== 'other').length ? food.diet.filter(x => x !== 'other') : ['none'] })} />
        <Inline label="Allergies" value={food.allergies ?? ''} placeholder="None known" can max={500} save={v => save({ allergies: v })} />
      </dl>
      {error && <p className="rp-bad" role="alert">{error}</p>}
    </>
  )
}

/** This week's duties: take one away, or give one on a day */
export function DutyList({ who, duties, today, rotaOff }: { who: Who; duties: BoardDuty[]; today: string; rotaOff: boolean }) {
  const { busy, error, run } = useEach()
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState<{ id: string; name: string }[] | null>(null)
  const [duty, setDuty] = useState('')
  const [on, setOn] = useState(today)
  useEffect(() => {
    if (!open || all) return
    void db().from('schedule_duties').select('id, name').eq('active', true).order('sort').then(({ data }) => setAll(data ?? []))
  }, [open, all])
  /** The names in that duty on that day, with this person in or out (the board keeps a duty as a list of names) */
  const keyOf = (dutyId: string, day: string) => `${dutyId} ${day}`
  const change = (dutyId: string, day: string, put: boolean) => run(keyOf(dutyId, day), async () => {
    const [{ data: now, error: e1 }, { data: people, error: e2 }] = await Promise.all([
      db().from('schedule_slots').select('profile_id, name').eq('day', day).eq('duty_id', dutyId),
      db().rpc('schedule_people_on', { p_day: day }),
    ])
    if (e1 || e2) return { error: e1 ?? e2 }
    const others = (now ?? []).filter(s => s.profile_id !== who.profileId).map(s => s.name as string)
    const me = ((people ?? []) as { profile_id: string | null; name: string }[]).find(p => p.profile_id === who.profileId)
    if (put && !me) return { error: { message: `${who.name} isn’t here on that day.` } }
    return db().rpc('schedule_set_cell', { p_day: day, p_duty: dutyId, p_names: put ? [...others, me!.name] : others })
  })
  return (
    <>
      {duties.length === 0 ? <p className="ppl-none">{rotaOff ? 'Not on the rota.' : 'Nothing on the schedule in the next 7 days.'}</p>
        : <ul>{duties.map((d, i) => (
          <li key={i}><b>{d.name}</b><span>{d.day === today ? 'Today' : weekday(d.day)}{d.dutyId && <button type="button" className="ppl-x" disabled={busy(keyOf(d.dutyId, d.day))} aria-label={`Take ${who.name} off ${d.name}, ${weekday(d.day)}`} onClick={() => void change(d.dutyId!, d.day, false)}><Icon name="x" size={14} /></button>}</span>{d.dutyId && error(keyOf(d.dutyId, d.day)) && <small className="rp-bad" role="alert">{error(keyOf(d.dutyId, d.day))}</small>}</li>
        ))}</ul>}
      {who.profileId && (open ? (
        <div className="ppl-form">
          <select className="v4-select" aria-label="Duty" value={duty} onChange={e => setDuty(e.target.value)}><option value="">{all ? 'Which duty' : 'Loading…'}</option>{all?.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <input className="v4-input" type="date" aria-label="Day" value={on} min={today} onChange={e => setOn(e.target.value)} />
          <Button size="sm" disabled={busy(keyOf(duty, on)) || !duty || !on} onClick={() => void change(duty, on, true).then(ok => { if (ok) { setOpen(false); setDuty('') } })}>Give</Button>
          <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
      ) : <div className="ppl-does"><Button size="sm" variant="secondary" icon="plus" onClick={() => setOpen(true)}>Give a duty</Button></div>)}
      {open && error(keyOf(duty, on)) && <p className="rp-bad" role="alert">{error(keyOf(duty, on))}</p>}
    </>
  )
}

export function TaskList({ who, tasks, today }: { who: Who; tasks: PersonTask[]; today: string }) {
  const { busy, error, run } = useEach()
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [open, setOpen] = useState(false)
  const change = (id: string, values: Record<string, unknown>) => run(id, async () => {
    // The database leaves out a row you may not change without saying so
    const { data, error: e } = await db().from('deliverables').update(values).eq('id', id).select('id')
    return { error: e ?? (data?.length ? null : { message: 'You can’t change this task.' }) }
  })
  return (
    <>
      {tasks.length === 0 ? <p className="ppl-none">No open tasks.</p> : (
        <ul>{tasks.slice(0, 6).map(t => (
          <li key={t.id}>
            <button type="button" className="ppl-tick" disabled={busy(t.id)} aria-label={`Done: ${t.title}`} title="Mark as done" onClick={() => void change(t.id, { status: 'done' })}><Icon name="check" size={14} /></button>
            <Link className="ppl-task" href={t.projectId ? `/operations/${t.projectId}?task=${t.id}` : `/operations?task=${t.id}`}><b>{t.title}</b>{t.due && <small className={t.due < today ? 'ppl-late' : undefined}>{agoWords(t.due, today)}</small>}</Link>
            {error(t.id) && <small className="rp-bad" role="alert">{error(t.id)}</small>}
          </li>
        ))}</ul>
      )}
      {tasks.length > 6 && <p className="ppl-none">and {tasks.length - 6} more</p>}
      {who.profileId && (open ? (
        <form className="ppl-form" onSubmit={e => {
          e.preventDefault()
          if (!title.trim()) return
          void run('new', () => db().from('deliverables').insert({ title: title.trim(), assignee_id: who.profileId, due_date: due || null, status: 'backlog', progress: 0 })).then(ok => { if (ok) { setTitle(''); setDue(''); setOpen(false) } })
        }}>
          <input className="v4-input ppl-form__all" autoFocus aria-label="Task" placeholder="What should they do?" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
          <input className="v4-input" type="date" aria-label="By when" value={due} onChange={e => setDue(e.target.value)} />
          <Button size="sm" type="submit" disabled={busy('new') || !title.trim()}>Add</Button>
          <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
        </form>
      ) : <div className="ppl-does"><Button size="sm" variant="secondary" icon="plus" onClick={() => setOpen(true)}>Give a task</Button></div>)}
      {error('new') && <p className="rp-bad" role="alert">{error('new')}</p>}
    </>
  )
}
