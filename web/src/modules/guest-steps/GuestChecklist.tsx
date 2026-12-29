'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Icon } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { useEach } from '@/core/lib/use-each'
import { fmtDate } from '@/core/lib/format'
import { autoWord, PHASES, phaseOf, progress, upNext, type GuestStep } from './lib'
import './guest-steps.css'

const db = () => createClient() as unknown as SupabaseClient
interface Person { id: string; name: string }

/**
 * One guest's checklist, on their page, their stay and the side panel: what happened, what comes next and what is late.
 * The portal ticks its own; the team ticks the rest, gives a step to someone or skips it. `fresh` changes when the page
 * has read the stay again, so an arrival confirmed there shows here. Nothing for anyone who isn't on the hosting team.
 */
export default function GuestChecklist({ stayId, today, fresh }: { stayId: string; today: string; fresh?: unknown }) {
  const [steps, setSteps] = useState<GuestStep[] | null>(null)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState('')
  const [adding, setAdding] = useState(false)
  const { run, busy: saving, error } = useEach({ refresh: false })
  const reads = useRef(0)

  const read = useCallback(async () => {
    const { data } = await db().rpc('guest_checklist', { p_stay: stayId })
    return Array.isArray(data) ? (data as GuestStep[]) : null
  }, [stayId])
  useEffect(() => {
    let live = true
    void read().then(x => { if (live) setSteps(x) })
    return () => { live = false }
  }, [read, fresh])

  const call = (key: string, fn: string, args: object) => run(key, async () => {
    const { error: e } = await db().rpc(fn, args)
    if (e) return { error: e }
    // With two saved at once, the reading that started last knows both
    const n = ++reads.current, now = await read()
    if (n === reads.current) setSteps(now)
    return { error: null }
  })
  const show = (id: string) => {
    setOpen(open === id ? '' : id)
    if (!people) void db().rpc('handover_people').then(({ data }) => setPeople(Array.isArray(data) ? (data as Person[]) : []))
  }

  if (!steps?.length) return null
  const p = progress(steps), next = upNext(steps, today)
  const row = (s: GuestStep) => {
    const busy = saving(s.id)
    const closed = s.state === 'done' || s.state === 'skipped'
    return (
      <li key={s.id} className={`gst-row gst-row--${s.state}`}>
        {s.how === 'person'
          ? <button type="button" className="gst-tick" aria-pressed={s.state === 'done'} aria-label={closed ? `Not done yet: ${s.title}` : `Done: ${s.title}`} disabled={busy} onClick={() => void call(s.id, 'guest_step_mark', { p_stay: stayId, p_step: s.id, p_state: closed ? null : 'done' })}><Icon name="check" size={16} /></button>
          : <span className="gst-auto"><Icon name={closed ? 'check' : s.state === 'late' ? 'alert' : 'clock'} size={16} /></span>}
        <button type="button" className="gst-main" aria-expanded={open === s.id} onClick={() => show(s.id)}>
          <b>{s.title}</b>
          <small>{line(s, today)}</small>
          {error(s.id) && <small className="gst-error" role="alert">{error(s.id)}</small>}
        </button>
        {open === s.id && (
          <div className="gst-more">
            {s.note && <p>{s.note}</p>}
            {s.how !== 'person' && !closed && <p>{autoWord(s.key) === 'Automatic' ? 'The portal ticks this by itself.' : 'Answered on Today, then ticked by itself.'}</p>}
            {s.how === 'person' && !closed && (
              <label>Who does it
                <select className="v4-select" disabled={busy || !people} value={s.owner ?? ''} onChange={e => void call(s.id, 'guest_step_give', { p_stay: stayId, p_step: s.id, p_owner: e.target.value || null })}>
                  <option value="">Whoever welcomes them</option>
                  {s.owner && !people?.some(x => x.id === s.owner) && <option value={s.owner}>{s.owner_name}</option>}
                  {(people ?? []).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </label>
            )}
            <div className="gst-acts">
              {!closed && s.how !== 'person' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void call(s.id, 'guest_step_mark', { p_stay: stayId, p_step: s.id, p_state: 'done' })}>Done another way</Button>}
              {!closed && <Button size="sm" variant="quiet" disabled={busy} onClick={() => void call(s.id, 'guest_step_mark', { p_stay: stayId, p_step: s.id, p_state: 'skipped' })}>Not needed for them</Button>}
              {closed && s.at && s.how !== 'person' && <Button size="sm" variant="quiet" disabled={busy} onClick={() => void call(s.id, 'guest_step_mark', { p_stay: stayId, p_step: s.id, p_state: null })}>Undo</Button>}
              {s.own && <Button size="sm" variant="quiet" disabled={busy} onClick={() => { if (window.confirm(`Remove “${s.title}” from their checklist?`)) void call(s.id, 'guest_step_remove', { p_id: s.id }) }}>Remove</Button>}
            </div>
          </div>
        )}
      </li>
    )
  }

  return (
    <div className="gst">
      <p className="gst-sum"><b>{p.done} of {p.of} done</b>{p.late > 0 && <span className="gst-late">{p.late} late</span>}</p>
      <span className="gst-bar" aria-hidden="true"><i style={{ width: `${p.of ? Math.round((p.done / p.of) * 100) : 0}%` }} /></span>
      {all
        ? PHASES.map(ph => { const list = steps.filter(s => phaseOf(s) === ph.key); return list.length > 0 && <div key={ph.key}><h4>{ph.label}</h4><ul>{list.map(row)}</ul></div> })
        : next.length > 0 ? <ul>{next.map(row)}</ul> : <p className="gst-none">Nothing to do in the next week.</p>}
      {error('new') && <p className="gst-error" role="alert">{error('new')}</p>}
      {adding && <OwnStep stayId={stayId} today={today} busy={saving('new')} onSave={async a => { if (await call('new', 'guest_step_save', { p: a })) { setAdding(false); setAll(true) } }} onClose={() => setAdding(false)} steps={steps} />}
      <div className="gst-acts gst-foot">
        <Button size="sm" variant="secondary" onClick={() => setAll(!all)}>{all ? 'Show what’s next' : `Show all ${steps.length}`}</Button>
        {!adding && <Button size="sm" variant="quiet" icon="plus" onClick={() => setAdding(true)}>Add a step for them</Button>}
        <Link href="/people/checklist">Change for everyone</Link>
      </div>
    </div>
  )
}

/** A step only this guest has, on a day of its own */
function OwnStep({ stayId, today, steps, busy, onSave, onClose }: { stayId: string; today: string; steps: GuestStep[]; busy: boolean; onSave: (p: object) => void; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [day, setDay] = useState(today)
  // The day they arrive, from a step that hangs on it as planned (one done after it was due may have moved)
  const at = steps.find(s => s.anchor === 'arrival' && s.days >= 0)
  const arrival = at ? Date.parse(`${at.due}T00:00:00Z`) - at.days * 864e5 : Date.parse(`${today}T00:00:00Z`)
  return (
    <form className="gst-form" onSubmit={e => { e.preventDefault(); onSave({ stay: stayId, title, anchor: 'arrival', days: Math.round((Date.parse(`${day}T00:00:00Z`) - arrival) / 864e5) }) }}>
      <label>What needs to happen<input className="v4-input" autoFocus required minLength={2} maxLength={120} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label>On<input className="v4-input" type="date" required min={today} value={day} onChange={e => setDay(e.target.value)} /></label>
      <div className="gst-acts"><Button size="sm" type="submit" disabled={busy}>Add</Button><Button size="sm" variant="quiet" type="button" onClick={onClose}>Cancel</Button></div>
    </form>
  )
}

/** "Ada · by Sat 2 Jan", "Automatic · No phone number on file" */
function line(s: GuestStep, today: string): string {
  const who = s.how === 'person' ? (s.mine ? 'You' : s.owner_name ?? 'Nobody yet') : autoWord(s.key)
  if (s.state === 'skipped') return `Not needed${s.by ? `, says ${s.by}` : ''}`
  if (s.state === 'done') return s.by ? `Done by ${s.by}` : s.how === 'person' ? 'Done' : autoWord(s.key)
  const day = s.due === today ? 'today' : fmtDate(s.due, 'weekday')
  return [who, s.why, s.state === 'late' ? `was due ${day}` : day].filter(Boolean).join(' · ')
}
