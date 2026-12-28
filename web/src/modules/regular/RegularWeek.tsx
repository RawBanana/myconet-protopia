'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Button, Chip, ChipRow, EmptyState, Icon, PageHeader, SectionHead } from '@/core/components/v4'
import { ModalShell } from '@/core/components/ModalShell'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate, fmtDateRange } from '@/core/lib/format'
import { useServerState } from '@/core/lib/use-server-state'
import { COMMUNITY_TZ } from '@/modules/m14-events/lib/calendar'
import { addDays, isoDow, mondayOf } from '@/modules/schedule/store'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  COLUMNS, DAYS, DAYS_LONG, dayWords, everyWords, hm, inWeek, KINDS, onlyThisWeek, PARTS, partOf, problem, programs, stretches, timeWords,
  type Draft, type Kind, type Session,
} from './lib'
import './regular.css'

export interface OneOff { id: string; title: string; starts_at: string; all_day: boolean }

const NEW: Draft = {
  name: '', about: null, kind: 'together', days: [], starts_at: '', ends_at: null, every_weeks: 1, place: null, program: null,
  status: 'suggested', is_public: true, starts_on: null, ends_on: null, calendar_names: [],
}

/**
 * The regular week in one picture: a row for each standing thing, in the order of the day, and a bar over the days it
 * happens. Things at the same hour (co-work and natural building) sit under each other, so you see you can choose. It is
 * the same picture on a phone. A day's chip shows that day alone. Suggestions are dashed and only the team gets them.
 */
export function RegularWeek({ sessions: fromServer, events, today, team }: { sessions: Session[]; events: OneOff[]; today: string; team: boolean }) {
  const [sessions, setSessions] = useServerState(fromServer)
  const [program, setProgram] = useState('')
  const [day, setDay] = useState(0)
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null)

  const ahead = programs(sessions, today)
  const picked = ahead.find(p => p.name === program)
  // A program's first whole week: it can start on a Thursday
  const from = picked ? (isoDow(picked.from) === 1 ? picked.from : addDays(mondayOf(picked.from), 7)) : mondayOf(today)
  const now = isoDow(today)
  // Now looks four weeks ahead, so what starts soon is already there with its first day
  const week = inWeek(sessions, from, addDays(from, picked ? 6 : 27)).filter(s => !s.program || s.program === program || (!picked && (s.starts_on ?? '') <= addDays(from, 6)))
  const rows = day ? week.filter(s => s.days.includes(day)) : week
  const once = picked ? [] : onlyThisWeek(events, sessions).filter(e => !day || isoDow(dayOf(e.starts_at)) === day)
  const suggested = week.some(s => s.status === 'suggested')

  return (
    <div className="v4-page rw">
      <PageHeader eyebrow="Calendar" title="The regular week" back={{ href: '/calendar', label: 'Calendar' }}
        subtitle="What happens every week, so you can plan your time around it."
        actions={team ? <Button icon="plus" onClick={() => setEditing({ id: null, draft: { ...NEW, days: day ? [day] : [] } })}>Add</Button> : undefined} />

      {ahead.length > 0 && (
        <div className="rw-when">
          <ChipRow>
            <Chip on={!picked} onClick={() => setProgram('')}>Now</Chip>
            {ahead.map(p => <Chip key={p.name} on={p.name === program} onClick={() => setProgram(p.name)}>{p.name}</Chip>)}
          </ChipRow>
          {picked && <p className="v4-hint">{fmtDateRange(picked.from, picked.to ?? picked.from)}</p>}
        </div>
      )}

      <div className="rw-days" role="group" aria-label="Day">
        <button type="button" aria-pressed={!day} className={day ? '' : 'is-on'} onClick={() => setDay(0)}>All</button>
        {DAYS.map((d, i) => (
          <button key={d} type="button" aria-pressed={day === i + 1} aria-label={DAYS_LONG[i]} className={`${day === i + 1 ? 'is-on' : ''}${!picked && now === i + 1 ? ' is-today' : ''}`}
            onClick={() => setDay(day === i + 1 ? 0 : i + 1)}>{d}</button>
        ))}
      </div>

      {!rows.length ? <EmptyState icon="calendar" title={day ? `Nothing regular on ${DAYS_LONG[day - 1]}s` : 'Nothing regular yet'} text={team ? 'Add what happens every week.' : 'What happens every week will show here.'} /> : (
        <div className="rw-board">
          {PARTS.map(part => {
            const list = rows.filter(s => partOf(s) === part)
            if (!list.length) return null
            return (
              <section key={part} aria-label={part}>
                <div className="rw-row rw-head"><h2 className="rw-part">{part}</h2>
                  {!day && <span className="rw-line" aria-hidden="true">{DAYS.map((d, i) => <span key={d} className={!picked && now === i + 1 ? 'is-today' : undefined}>{d[0]}<i>{d.slice(1)}</i></span>)}</span>}</div>
                {list.map(s => <Row key={s.id} s={s} now={picked ? 0 : now} today={today} oneDay={!!day} inProgram={!!picked && s.program === program}
                  onEdit={team ? () => { const { id, ...draft } = s; setEditing({ id, draft }) } : undefined} />)}
              </section>
            )
          })}
        </div>
      )}

      <div className="rw-key" aria-hidden="true">
        {(Object.keys(KINDS) as Kind[]).filter(k => rows.some(s => s.kind === k)).map(k => <span key={k}><i className={`rw-bar is-${k}`} />{KINDS[k]}</span>)}
        {suggested && <span><i className="rw-bar is-suggested" />Suggested, only the team sees it</span>}
      </div>

      {!picked && (
        <>
          <SectionHead title={day ? `Only this ${DAYS_LONG[day - 1]}` : 'Only this week'} action={{ href: '/calendar', label: 'Calendar →' }} />
          {once.length ? (
            <ul className="rw-once">
              {once.map(e => (
                <li key={e.id}><Link prefetch={false} href={`/calendar?event=${e.id}`}>
                  <span>{fmtDate(e.starts_at, 'dow', { timeZone: COMMUNITY_TZ })}{!e.all_day && ` ${fmtDate(e.starts_at, 'time', { timeZone: COMMUNITY_TZ })}`}</span><b>{e.title}</b>
                </Link></li>
              ))}
            </ul>
          ) : <p className="v4-hint">Nothing besides the regular week.</p>}
        </>
      )}

      {editing && <Edit id={editing.id} initial={editing.draft} programs={ahead.map(p => p.name)} onClose={() => setEditing(null)}
        onSaved={s => { setSessions(list => [...list.filter(x => x.id !== s.id), s]); setEditing(null) }}
        onGone={id => { setSessions(list => list.filter(x => x.id !== id)); setEditing(null) }} />}
    </div>
  )
}

/** The community's date of an instant, "2026-12-30" */
const dayOf = (at: string) => new Intl.DateTimeFormat('en-CA', { timeZone: COMMUNITY_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at))

function Row({ s, now, today, oneDay, inProgram, onEdit }: { s: Session; now: number; today: string; oneDay: boolean; inProgram: boolean; onEdit?: () => void }) {
  const notes = [everyWords(s.every_weeks), s.place ?? '', s.starts_on && s.starts_on > today && !inProgram ? `from ${fmtDate(s.starts_on)}` : '', s.ends_on && !inProgram ? `until ${fmtDate(s.ends_on)}` : ''].filter(Boolean).join(' · ')
  const inner = (
    <>
      <span className="rw-what">
        <span className="rw-time">{timeWords(s)}</span>
        <b>{s.name}</b>
        {s.status === 'suggested' && <em>Suggested</em>}
        {notes && <small>{notes}</small>}
        {s.about && (oneDay || s.kind !== 'food') && <small className="rw-about">{s.about}</small>}
      </span>
      {!oneDay && (
        <span className="rw-line" role="img" aria-label={dayWords(s.days)}>
          {DAYS.map((d, i) => <i key={d} className={`rw-cell${now === i + 1 ? ' is-today' : ''}`} style={{ gridColumn: i + 1 }} />)}
          {stretches(s.days).map(([a, b]) => <i key={a} className={`rw-bar is-${s.kind}${s.status === 'suggested' ? ' is-suggested' : ''}`} style={{ gridColumn: `${a} / ${b + 1}` }} />)}
        </span>
      )}
    </>
  )
  const cls = `rw-row is-${s.kind}${oneDay ? ' is-day' : ''}`
  return onEdit
    ? <button type="button" className={cls} onClick={onEdit} title="Change">{inner}{oneDay && <Icon name="pencil" size={16} />}</button>
    : <div className={cls}>{inner}</div>
}

function Edit({ id, initial, programs: names, onClose, onSaved, onGone }: {
  id: string | null; initial: Draft; programs: string[]; onClose: () => void; onSaved: (s: Session) => void; onGone: (id: string) => void
}) {
  const [d, setD] = useState<Draft>({ ...initial, starts_at: hm(initial.starts_at), ends_at: initial.ends_at ? hm(initial.ends_at) : null })
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')
  const set = (x: Partial<Draft>) => setD(v => ({ ...v, ...x }))
  const table = () => (createClient() as unknown as SupabaseClient).from('regular_sessions')
  const words = (m: string, code?: string) => code === '42501' ? 'Only admins and the hospitality lead can change the regular week.' : m

  async function save() {
    const wrong = problem(d)
    if (wrong) return setError(wrong)
    setBusy(true); setError('')
    const row = { ...d, name: d.name.trim(), about: d.about?.trim() || null, place: d.place?.trim() || null, program: d.program?.trim() || null }
    const q = id ? table().update(row).eq('id', id) : table().insert(row)
    const { data, error: e } = await q.select(COLUMNS)
    setBusy(false)
    if (e) return setError(words(e.message, e.code))
    if (!data?.length) return setError(words('', '42501'))
    onSaved(data[0] as unknown as Session)
  }
  async function remove() {
    if (!id) return
    if (!sure) return setSure(true)
    setBusy(true); setError('')
    const { data, error: e } = await table().delete().eq('id', id).select('id')
    setBusy(false)
    if (e || !data?.length) return setError(e ? words(e.message, e.code) : words('', '42501'))
    onGone(id)
  }

  return (
    <ModalShell title={id ? initial.name : 'Add to the regular week'} onClose={onClose}>
      <form className="rw-form" onSubmit={e => { e.preventDefault(); save() }}>
        <label className="v4-field rw-wide"><span>Name</span><input className="v4-input" value={d.name} maxLength={60} onChange={e => set({ name: e.target.value })} /></label>
        <div className="v4-field rw-wide"><span>Days</span>
          <div className="rw-days">
            {DAYS.map((n, i) => {
              const on = d.days.includes(i + 1)
              return <button key={n} type="button" aria-pressed={on} aria-label={DAYS_LONG[i]} className={on ? 'is-on' : ''} onClick={() => set({ days: on ? d.days.filter(x => x !== i + 1) : [...d.days, i + 1].sort() })}>{n}</button>
            })}
          </div>
        </div>
        <label className="v4-field"><span>Starts</span><input className="v4-input" type="time" value={d.starts_at} onChange={e => set({ starts_at: e.target.value })} /></label>
        <label className="v4-field"><span>Ends</span><input className="v4-input" type="time" value={d.ends_at ?? ''} onChange={e => set({ ends_at: e.target.value || null })} /></label>
        <label className="v4-field"><span>What it is</span>
          <select className="v4-input" value={d.kind} onChange={e => set({ kind: e.target.value as Kind })}>{Object.entries(KINDS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label className="v4-field"><span>How often</span>
          <select className="v4-input" value={d.every_weeks} onChange={e => set({ every_weeks: Number(e.target.value) })}>
            {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n === 1 ? 'Every week' : everyWords(n).replace(/^e/, 'E')}</option>)}</select></label>
        <label className="v4-field rw-wide"><span>One line about it</span><input className="v4-input" value={d.about ?? ''} maxLength={240} onChange={e => set({ about: e.target.value })} /></label>
        <label className="v4-field rw-wide"><span>Where</span><input className="v4-input" value={d.place ?? ''} maxLength={80} onChange={e => set({ place: e.target.value })} /></label>
        <details className="rw-wide rw-more" open={!!(d.starts_on || d.ends_on || d.program)}>
          <summary>Only for a while</summary>
          <div className="rw-form">
            <label className="v4-field"><span>First day</span><input className="v4-input" type="date" value={d.starts_on ?? ''} onChange={e => set({ starts_on: e.target.value || null })} /></label>
            <label className="v4-field"><span>Last day</span><input className="v4-input" type="date" value={d.ends_on ?? ''} onChange={e => set({ ends_on: e.target.value || null })} /></label>
            <label className="v4-field rw-wide"><span>Part of a program</span><input className="v4-input" list="rw-programs" value={d.program ?? ''} maxLength={40} placeholder="Incubator" onChange={e => set({ program: e.target.value })} /></label>
            <datalist id="rw-programs">{names.map(n => <option key={n} value={n} />)}</datalist>
          </div>
        </details>
        <label className="rw-check rw-wide"><input type="checkbox" checked={d.status === 'regular'} onChange={e => set({ status: e.target.checked ? 'regular' : 'suggested' })} />It’s settled: show it to everyone (off: only the team sees it, as a suggestion)</label>
        <label className="rw-check rw-wide"><input type="checkbox" checked={d.is_public} onChange={e => set({ is_public: e.target.checked })} />Visitors see it too</label>
        {error && <p className="rw-error rw-wide" role="alert">{error}</p>}
        <div className="rw-actions rw-wide">
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          {id && <Button variant="danger" disabled={busy} onClick={remove}>{sure ? 'Yes, take it off' : 'Take it off'}</Button>}
        </div>
      </form>
    </ModalShell>
  )
}
