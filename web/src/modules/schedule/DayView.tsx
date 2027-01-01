'use client'

import Link from 'next/link'
import { useState } from 'react'
import { fmtDate } from '@/core/lib/format'
import { Icon } from '@/core/components/v4'
import { cardFor } from '@/modules/info/lib'
import { DAY_SHORT, dietLine, isOff, isWeekly, seatsOf, SECTION_LABEL, type DayOff, type Duty, type Headcount, type Here, type Regular, type Section, type Slot } from './store'

const SECTIONS: Section[] = ['meal', 'crew', 'role']

/**
 * The week on a phone: one day at a time, a card per duty and a dropdown per seat (the grid is a computer's: seven
 * columns don't fit a phone). Choosing a name saves it. It opens on today. Same rules as the grid's cell editor: who's
 * here that day and not off, and anyone already on it.
 */
export function DayView({ team, week, signUp, days, today, duties, regulars, slots, sizes, onSite, daysOff, heads, busy, onSave }: {
  team: boolean; week: string; signUp: (d: Duty) => React.ReactNode; days: string[]; today: string; duties: Duty[]; regulars: Regular[]; slots: Slot[]; sizes: Record<string, number>
  onSite: Here[]; daysOff: DayOff[]; heads: Headcount[]; busy: boolean; onSave: (day: string, dutyId: string, names: string[]) => Promise<boolean>
}) {
  const [picked, setPicked] = useState('')
  const day = days.includes(picked) ? picked : days.includes(today) ? today : days[0]
  // "+ Another" opens a seat over the duty's size, until it's filled or the day changes
  const [extra, setExtra] = useState('')
  const [saving, setSaving] = useState<{ duty: string; names: string[] } | null>(null)
  const dow = days.indexOf(day) + 1
  const here = onSite.filter(h => h.day === day)
  const free = here.filter(h => !isOff(daysOff, day, h.name, h.profile_id)).map(h => h.name)
  const head = heads.find(h => h.day === day)

  async function save(duty: string, names: string[]) {
    const list = [...new Set(names.filter(Boolean))]
    setSaving({ duty, names: list }); setExtra('')
    await onSave(day, duty, list)
    setSaving(null)
  }

  return (
    <div className="sched-day">
      <div className="sched-daypick" role="group" aria-label="Day">
        {days.map((d, i) => (
          <button key={d} type="button" aria-pressed={d === day} className={[d === day ? 'is-on' : '', d === today ? 'is-today' : ''].join(' ')}
            aria-label={`${fmtDate(d, 'weekday')}${d === today ? ', today' : ''}`} onClick={() => { setPicked(d); setExtra('') }}>
            <span>{DAY_SHORT[i]}</span><b>{Number(d.slice(8))}</b>
          </button>
        ))}
      </div>
      {SECTIONS.map(sec => {
        const all = duties.filter(d => d.section === sec)
        // A duty that doesn't run this day shows only when someone is on it anyway
        const rows = all.filter(d => !d.days.length || d.days.includes(dow) || slots.some(s => s.day === day && s.duty_id === d.id))
        if (!rows.length) return null
        return (
          <section key={sec}>
            <h3 className="sched-day__sec">{SECTION_LABEL[sec]}</h3>
            {rows.map(duty => {
              const runs = duty.days.includes(dow)
              const counted = duty.auto_fill || sizes[duty.id] != null || isWeekly(duty, week)
              const on = saving?.duty === duty.id ? saving.names : slots.filter(s => s.day === day && s.duty_id === duty.id).map(s => s.name)
              const open = runs && counted ? Math.max(0, seatsOf(duty, sizes) - on.length) : 0
              const seats = [...on, ...Array<string>(Math.max(open, extra === duty.id ? open + 1 : 0, team && !on.length ? 1 : 0)).fill('')]
              const options = [...new Set([...free, ...on])].sort((a, b) => a.localeCompare(b))
              const regs = regulars.filter(r => r.duty_id === duty.id).map(r => r.name).join(', ')
              return (
                <div key={duty.id} className="sched-duty-card">
                  <div className="sched-duty-card__head">
                    <div><b><DutyName name={duty.name} /></b>{(duty.times || (!duty.days.length && regs)) && <span>{duty.times || regs}</span>}</div>
                    {team && on.length > 0 && <button type="button" className="sched-more" disabled={busy || extra === duty.id} onClick={() => setExtra(duty.id)} aria-label={`Add someone to ${duty.name}`}><Icon name="plus" size={16} />Add</button>}
                  </div>
                  {team ? seats.map((v, i) => (
                    <select key={i} value={v} disabled={busy} aria-label={`${duty.name}, person ${i + 1}`} className={!v && i < on.length + open ? 'is-open' : undefined}
                      onChange={e => save(duty.id, seats.map((x, k) => (k === i ? e.target.value : x)))}>
                      <option value="">{v ? 'Nobody (take off)' : i < on.length + open ? 'Open: choose someone' : 'Choose someone'}</option>
                      {options.map(n => <option key={n} value={n} disabled={n !== v && on.includes(n)}>{n}</option>)}
                    </select>
                  )) : (
                    <p className="sched-duty-card__names">
                      {on.map(n => <span key={n} className="sched-name">{n}</span>)}
                      {Array.from({ length: open }, (_, k) => <span key={k} className="sched-name is-open">Open</span>)}
                      {!on.length && !open && <span className="sched-muted">Nobody yet</span>}
                    </p>
                  )}
                  {signUp(duty)}
                </div>
              )
            })}
          </section>
        )
      })}
      <section>
        <h3 className="sched-day__sec">On site</h3>
        <div className="sched-duty-card">
          {head && <p className="sched-day__eat"><b>{head.adults}{head.children ? ` + ${head.children}` : ''} eating</b>{dietLine(head) && <span>{dietLine(head)}</span>}{head.no_answer > 0 && <span className="sched-muted">{head.no_answer} haven’t said what they eat</span>}</p>}
          <p className="sched-duty-card__names">
            {here.map(h => {
              const cls = `sched-name${isOff(daysOff, day, h.name, h.profile_id) ? ' is-off' : ''}`
              return team && h.profile_id
                ? <Link key={h.profile_id} prefetch={false} href={`/people/${h.profile_id}`} className={cls}>{h.name}</Link>
                : <span key={(h.profile_id ?? '') + h.name} className={cls}>{h.name}</span>
            })}
          </p>
        </div>
      </section>
    </div>
  )
}

/** A duty's name; with a role card, a link to what it asks for */
export function DutyName({ name }: { name: string }) {
  const card = cardFor(name)
  return card ? <Link href={`/playbook/${card}`} prefetch={false} className="sched-card" title="What this role does">{name}<Icon name="info" size={16} /></Link> : <>{name}</>
}
