'use client'

/**
 * Admins change anything on a stay from its page (Sonia, 9 Dec: "make sure that hours can be added by admins from the
 * admin panel, and anything can be changed there"). One Edit per section: About them (their answers, what they'd like,
 * how they heard), Who's coming (names, emails, phone numbers, children, companions added or taken off) and
 * Work-trade (hours a week, what they'd help with, type and role). Room, dates, status and money had their own editors
 * already. Every save writes one line in the stay's log saying what changed (from → to).
 */
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/core/components/v4'
import { useCircles } from '@/core/components/CirclesProvider'
import { createClient } from '@/core/lib/supabase/client'
import { GUEST_TYPES, GUEST_TYPE_LABEL } from '../lib/guest-type'
import { fullName } from '../lib/show'
import type { StayDetail } from './admin-server'

export type Run = (label: string, fn: () => Promise<{ error: { message: string } | null } | Response>) => Promise<void>
export type ActionError = { at: string; text: string }

/** An action's error, shown where its button is, and scrolled into view if it's off screen */
export function Oops({ error, at }: { error: ActionError | null; at: string[] }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const show = !!error && at.includes(error.at)
  useEffect(() => { if (show) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [show, error])
  return show ? <p ref={ref} className="sty-error" role="alert">{error!.text}</p> : null
}

type Props = { d: StayDetail; busy: string; run: Run; error: ActionError | null }
const fail = (message: string) => ({ error: { message } })
const shown = (v: unknown) => (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) ? 'nothing' : Array.isArray(v) ? v.join(', ') : String(v))
/** "Hours a week: nothing → 20; Role: … → …", or '' when nothing changed */
export const diff = (rows: [string, unknown, unknown][]) => rows
  .filter(([, a, b]) => shown(a) !== shown(b))
  .map(([label, a, b]) => `${label}: ${shown(a)} → ${shown(b)}`).join('; ')

export async function logChange(stayId: string, body: string) {
  return await createClient().from('stay_events').insert({ stay_id: stayId, kind: 'changed', body: body.slice(0, 2000) })
}

/* Work-trade: hours a week (0 takes them off work-trade), what they'd help with (the circles), the type and their role */
export function WorkTradeEditor({ d, busy, run, error }: Props) {
  const s = d.stay
  const circles = useCircles()
  const [open, setOpen] = useState(false)
  const [hours, setHours] = useState(s.hours_per_week?.toString() ?? '')
  const [skills, setSkills] = useState<string[]>(s.skills)
  const [type, setType] = useState(d.staff?.guest_type ?? '')
  const [role, setRole] = useState(d.staff?.role ?? '')
  if (!open) {
    return <>
      <Button size="sm" variant="quiet" onClick={() => setOpen(true)}>{s.hours_per_week ? 'Change hours, type or role' : 'Add hours a week'}</Button>
      <Oops error={error} at={['worktrade']} />
    </>
  }
  const names = [...new Set([...circles.list.map(c => c.name), ...s.skills])]
  const toggle = (x: string) => setSkills(v => v.includes(x) ? v.filter(y => y !== x) : [...v, x])
  return (
    <div className="sty-form">
      <label>Hours a week<input className="v4-input" inputMode="numeric" value={hours} onChange={e => setHours(e.target.value)} placeholder="0 = no work-trade" /></label>
      <label>Type<select className="v4-select" value={type} onChange={e => setType(e.target.value)}>
        <option value="">Worked out from nights and hours</option>{GUEST_TYPES.map(t => <option key={t} value={t}>{GUEST_TYPE_LABEL[t]}</option>)}
      </select></label>
      <label className="sty-wide">Role in the community<input className="v4-input" value={role} onChange={e => setRole(e.target.value)} maxLength={200} placeholder="Kitchen, community manager…" /></label>
      <fieldset className="sty-wide sty-fieldset"><legend>Would help with</legend>
        <span className="sty-row">{names.map(x => (
          <button key={x} type="button" className={`sty-chip${skills.includes(x) ? ' on' : ''}`} aria-pressed={skills.includes(x)} onClick={() => toggle(x)}>{x}</button>
        ))}</span>
      </fieldset>
      <div className="sty-row">
        <Button size="sm" disabled={!!busy} onClick={() => run('worktrade', async () => {
          const n = hours.trim() === '' ? 0 : Number(hours)
          if (!Number.isInteger(n) || n < 0 || n > 80) return fail('Hours a week: a whole number from 0 to 80.')
          const db = createClient()
          const r = await db.from('stays').update({ hours_per_week: n || null, skills }).eq('id', s.id)
          if (r.error) return r
          const st = await db.from('stay_staff').upsert({ stay_id: s.id, guest_type: type || null, role: role.trim() || null }, { onConflict: 'stay_id' })
          if (st.error) return st
          const what = diff([['Hours a week', s.hours_per_week, n || null], ['Would help with', s.skills, skills],
            ['Type', d.staff?.guest_type ? GUEST_TYPE_LABEL[d.staff.guest_type as keyof typeof GUEST_TYPE_LABEL] : null, type ? GUEST_TYPE_LABEL[type as keyof typeof GUEST_TYPE_LABEL] : null],
            ['Role', d.staff?.role, role.trim() || null]])
          if (what) await logChange(s.id, `Work-trade changed. ${what}`)
          setOpen(false)
          return r
        })}>Save</Button>
        <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      <Oops error={error} at={['worktrade']} />
    </div>
  )
}

/* About them: their answers (what they do, what brings them), what they'd like, and how they heard */
export function AboutEditor({ d, busy, run, error }: Props) {
  const s = d.stay
  const a = (s.answers ?? {}) as Record<string, unknown>
  const [open, setOpen] = useState(false)
  const [about, setAbout] = useState(String(a.about ?? ''))
  const [brings, setBrings] = useState(String(a.what_brings_you ?? ''))
  const [wish, setWish] = useState(s.wish ?? '')
  const [heard, setHeard] = useState(s.source_note ?? '')
  if (!open) return <><Button size="sm" variant="quiet" onClick={() => setOpen(true)}>Edit</Button><Oops error={error} at={['about']} /></>
  return (
    <div className="sty-form">
      <label className="sty-wide">What they&apos;re doing in life<textarea className="v4-input" rows={2} value={about} onChange={e => setAbout(e.target.value)} maxLength={1000} /></label>
      <label className="sty-wide">What brings them<textarea className="v4-input" rows={2} value={brings} onChange={e => setBrings(e.target.value)} maxLength={1000} /></label>
      <label className="sty-wide">They&apos;d like (room, dates, anything)<input className="v4-input" value={wish} onChange={e => setWish(e.target.value)} maxLength={500} /></label>
      <label className="sty-wide">How they heard, in your words<input className="v4-input" value={heard} onChange={e => setHeard(e.target.value)} maxLength={200} placeholder="Shared by Alban, Instagram…" /></label>
      <div className="sty-row">
        <Button size="sm" disabled={!!busy} onClick={() => run('about', async () => {
          const answers = { ...a, about: about.trim() || undefined, what_brings_you: brings.trim() || undefined }
          const r = await createClient().from('stays').update({ answers: JSON.parse(JSON.stringify(answers)), wish: wish.trim() || null, source_note: heard.trim() || null }).eq('id', s.id)
          if (r.error) return r
          const what = diff([['What they do', a.about, about.trim()], ['What brings them', a.what_brings_you, brings.trim()], ['They\'d like', s.wish, wish.trim()], ['How they heard', s.source_note, heard.trim()]])
          if (what) await logChange(s.id, `About them changed. ${what}`)
          setOpen(false)
          return r
        })}>Save</Button>
        <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      <Oops error={error} at={['about']} />
    </div>
  )
}

type PersonDraft = { id: string | null; first: string; last: string; email: string; phone: string; child: boolean; age: string; booker: boolean; remove: boolean }
export const PHONE = /^\+[1-9][0-9]{6,14}$/
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/* Who's coming: everyone's name, email and phone; children and their age; a companion added or taken off */
export function PeopleEditor({ d, busy, run, error }: Props) {
  const s = d.stay
  const phoneOf = (id: string) => d.contacts.find(c => c.person_id === id)?.phone ?? ''
  const start = (): PersonDraft[] => d.people.map(p => ({
    id: p.id, first: p.first_name, last: p.last_name ?? '', email: p.email ?? '', phone: phoneOf(p.id),
    child: p.is_child, age: p.age?.toString() ?? '', booker: p.is_booker, remove: false,
  }))
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<PersonDraft[]>(start)
  const set = (i: number, patch: Partial<PersonDraft>) => setRows(v => v.map((x, j) => j === i ? { ...x, ...patch } : x))
  if (!open) return <><Button size="sm" variant="quiet" onClick={() => { setRows(start()); setOpen(true) }}>Edit names, emails and phones</Button><Oops error={error} at={['people']} /></>
  return (
    <div className="sty-form">
      {rows.map((p, i) => (
        <fieldset key={p.id ?? `new-${i}`} className="sty-wide sty-fieldset" disabled={p.remove}>
          <legend>{p.booker ? 'Booker' : p.id ? 'With them' : 'New companion'}{p.remove ? ' (taken off on Save)' : ''}</legend>
          <span className="sty-row">
            <label>First name<input className="v4-input" value={p.first} onChange={e => set(i, { first: e.target.value })} maxLength={80} /></label>
            <label>Last name<input className="v4-input" value={p.last} onChange={e => set(i, { last: e.target.value })} maxLength={80} /></label>
          </span>
          {!p.child && <span className="sty-row">
            <label>Email<input className="v4-input" type="email" value={p.email} onChange={e => set(i, { email: e.target.value })} /></label>
            <label>Phone (+country code)<input className="v4-input" inputMode="tel" value={p.phone} onChange={e => set(i, { phone: e.target.value })} placeholder="+506…" /></label>
          </span>}
          {!p.booker && <span className="sty-row">
            <label className="sty-check"><input type="checkbox" checked={p.child} onChange={e => set(i, { child: e.target.checked })} /> A child</label>
            {p.child && <label>Age<input className="v4-input" inputMode="numeric" value={p.age} onChange={e => set(i, { age: e.target.value })} /></label>}
          </span>}
          {!p.booker && <Button size="sm" variant="quiet" onClick={() => p.id ? set(i, { remove: !p.remove }) : setRows(v => v.filter((_, j) => j !== i))}>{p.remove ? 'Keep' : 'Take off this stay'}</Button>}
        </fieldset>
      ))}
      <div className="sty-row">
        <Button size="sm" variant="secondary" onClick={() => setRows(v => [...v, { id: null, first: '', last: '', email: '', phone: '', child: false, age: '', booker: false, remove: false }])}>+ Add someone</Button>
      </div>
      <div className="sty-row">
        <Button size="sm" disabled={!!busy} onClick={() => run('people', async () => {
          const keep = rows.filter(p => !p.remove)
          for (const p of keep) {
            const who = p.first.trim() || 'Someone'
            if (!p.first.trim()) return fail('Each person needs a first name.')
            if (!p.child && p.email.trim() && !EMAIL.test(p.email.trim())) return fail(`${who}: that email doesn't look right.`)
            const ph = p.phone.replace(/[\s()-]/g, '')
            if (!p.child && ph && !PHONE.test(ph)) return fail(`${who}: the phone needs its country code, like +506 8888 8888.`)
            if (p.child && !(Number(p.age) >= 0 && Number(p.age) <= 17 && p.age.trim() !== '')) return fail(`${who}: a child's age, 0 to 17.`)
          }
          const db = createClient()
          const changes: string[] = []
          for (const p of rows.filter(x => x.remove && x.id)) {
            const was = d.people.find(x => x.id === p.id)
            const r = await db.from('stay_people').delete().eq('id', p.id!)
            if (r.error) return r
            changes.push(`${was ? fullName(was) : 'Someone'} taken off`)
          }
          for (const [n, p] of keep.entries()) {
            const row = {
              first_name: p.first.trim(), last_name: p.last.trim() || null, email: p.child ? null : p.email.trim().toLowerCase() || null,
              is_child: p.child, age: p.child ? Number(p.age) : null,
            }
            const ph = p.child ? '' : p.phone.replace(/[\s()-]/g, '')
            let id = p.id
            if (id) {
              const was = d.people.find(x => x.id === id)!
              const r = await db.from('stay_people').update(row).eq('id', id)
              if (r.error) return r
              const what = diff([['first name', was.first_name, row.first_name], ['last name', was.last_name, row.last_name], ['email', was.email, row.email],
                ['child', was.is_child ? 'yes' : 'no', row.is_child ? 'yes' : 'no'], ['age', was.age, row.age], ['phone', phoneOf(id), ph || null]])
              if (what) changes.push(`${fullName(was)}: ${what}`)
            } else {
              const r = await db.from('stay_people').insert({ ...row, stay_id: s.id, is_booker: false, sort_order: d.people.length + n }).select('id').single()
              if (r.error) return r
              id = r.data.id
              changes.push(`${row.first_name} added`)
            }
            if (ph !== (p.id ? phoneOf(p.id) : '')) {
              const r = ph
                ? await db.from('stay_contacts').upsert({ person_id: id, phone: ph }, { onConflict: 'person_id' })
                : await db.from('stay_contacts').update({ phone: null }).eq('person_id', id)
              if (r.error) return r
            }
          }
          if (changes.length) await logChange(s.id, `Who's coming changed. ${changes.join('; ')}`)
          setOpen(false)
          return { error: null }
        })}>Save</Button>
        <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      <Oops error={error} at={['people']} />
    </div>
  )
}
