'use client'

import { useState } from 'react'
import { Icon, SectionHead } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import './plan.css'
import {
  crewHours, DAY_SHORT, daysLabel, personWeek, planHours, STAY_TYPE_LABEL,
  type DayOff, type Here, type HoursBasis, type PlanCrew, type PlanHours, type PlanPerson, type WeekPlan, type WeekReview,
} from './store'

/**
 * Plan it: where the week's hours go. First the sum (what people can give, less the meals and the cleaning, less the
 * crews), then the one thing to decide (how many people each crew gets), then what that does to each day, then
 * everyone's own hours. Phone first: one thing per card, nothing scrolls sideways.
 */

const HOURS_FROM: Record<PlanPerson['source'], string> = { person: 'Set for them here', stay: 'From their stay', type: 'The usual for their kind of stay', none: 'Not set yet' }
const STEP_STATE: Record<string, string> = { now: 'now', next: 'next', running: 'going', later: 'later' }
const SIZES = [0, 1, 2, 3]

/** Meals and cleaning, crews and what's free, as one bar. Full width is what people can give, or what's asked if that's more */
function HoursBar({ h }: { h: PlanHours }) {
  const full = Math.max(h.give, h.meals + h.crews, 0.1)
  const pct = (n: number) => `${Math.max(0, n) / full * 100}%`
  return (
    <span className="plan-bar" aria-hidden="true">
      <i className="is-meals" style={{ width: pct(h.meals) }} /><i className="is-crews" style={{ width: pct(h.crews) }} /><i className="is-free" style={{ width: pct(h.left) }} />
    </span>
  )
}

const Left = ({ left }: { left: number }) => left < 0 ? <b className="plan-short">{-left} h short</b> : <b>{left} h free</b>

export function PlanWeek({ plan, onSite, daysOff, busy, onSize, onHours, onBasis }: {
  plan: WeekPlan; onSite: Here[]; daysOff: DayOff[]; busy: string
  onSize: (c: PlanCrew, size: number | null, step: string | null) => void
  onHours: (profileId: string, hours: number | null) => void
  onBasis: (b: HoursBasis) => void
}) {
  const t = planHours(plan)
  const short = plan.days.filter((_, i) => t.days[i].left < 0)
  const [open, setOpen] = useState<string | null>(null)
  const days = plan.days.map(d => d.day)
  const basis = plan.hours_basis ?? 'fuller'

  return (
    <div className="plan">
      <section>
        <SectionHead title="The week’s hours" />
        <div className="plan-card plan-sum">
          <p className="plan-sum__left">{t.left < 0 ? <><b className="plan-short">{-t.left} h</b> too many planned</> : <><b>{t.left} h</b> still free</>}</p>
          <HoursBar h={t} />
          <dl>
            <div><dt>People can give</dt><dd>{t.give} h</dd></div>
            <div><dt><i className="plan-dot is-meals" />Meals and cleaning</dt><dd>{t.meals} h</dd></div>
            <div><dt><i className="plan-dot is-crews" />Crews</dt><dd>{t.crews} h</dd></div>
          </dl>
          {short.length > 0 && <p className="plan-note">Too few hours on {short.map(d => DAY_SHORT[days.indexOf(d.day)]).join(', ')}. Put fewer people on a crew that works then.</p>}
        </div>
      </section>

      <section>
        <SectionHead title="How many people on each crew?" />
        {!plan.crews.length ? <p className="v4-hint">No crews yet. Add one under Set up.</p> : <>
          <p className="v4-hint">For each day the crew works.{plan.status === 'published' && ' This week is published, so new places show as Open on the board until you put someone in.'}</p>
          <ul className="plan-crews">
            {plan.crews.map(c => <Crew key={c.duty_id} crew={c} plan={plan} busy={busy} onSize={onSize} />)}
          </ul>
        </>}
      </section>

      <section>
        <SectionHead title="Day by day" />
        <ul className="plan-card plan-days">
          {plan.days.map((d, i) => (
            <li key={d.day}>
              <span className="plan-days__day"><b>{DAY_SHORT[i]}</b> {fmtDate(d.day, 'day')}</span>
              <HoursBar h={t.days[i]} />
              <span className="plan-days__left"><Left left={t.days[i].left} /></span>
              <span className="plan-days__who">
                <span>{d.here} here, {d.hands} on the rota</span>
                {d.arriving.length > 0 && <span>Arriving: <b>{d.arriving.join(', ')}</b></span>}
                {d.leaving.length > 0 && <span>Leaving: <b>{d.leaving.join(', ')}</b></span>}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {plan.people.length > 0 && (
        <section>
          <SectionHead title="Hours per person" />
          <p className="v4-hint">Planned on meals, cleaning and crews, out of what they give in the days they’re here. Tap someone to change their hours.</p>
          <ul className="plan-card plan-people">
            {plan.people.map(p => (
              <Person key={p.profile_id} p={p} week={personWeek(p, days, onSite, daysOff)} busy={busy}
                open={open === p.profile_id} onToggle={() => setOpen(o => o === p.profile_id ? null : p.profile_id)} onHours={onHours} />
            ))}
          </ul>
          <div className="plan-card plan-basis">
            <p id="plan-basis"><b>If someone signed up for fewer hours than usual</b></p>
            <div className="plan-pick" role="group" aria-labelledby="plan-basis">
              <button type="button" className={basis === 'fuller' ? 'on' : undefined} aria-pressed={basis === 'fuller'} disabled={!!busy} onClick={() => basis !== 'fuller' && onBasis('fuller')}>Plan the usual hours</button>
              <button type="button" className={basis === 'signed_up' ? 'on' : undefined} aria-pressed={basis === 'signed_up'} disabled={!!busy} onClick={() => basis !== 'signed_up' && onBasis('signed_up')}>Plan what they signed up for</button>
            </div>
            <p className="v4-hint">Hours you set for one person always count first.</p>
          </div>
        </section>
      )}
    </div>
  )
}

function Crew({ crew: c, plan, busy, onSize }: { crew: PlanCrew; plan: WeekPlan; busy: string; onSize: (c: PlanCrew, size: number | null, step: string | null) => void }) {
  const size = c.size ?? c.per_day
  const [asked, setAsked] = useState<number | null>(null)
  const saving = busy === 'crew' + c.duty_id
  const shown = saving && asked != null ? asked : size
  const pick = (n: number) => { if (busy || n === size) return; setAsked(n); onSize(c, n, c.step_id) }
  return (
    <li className="plan-card">
      <div className="plan-crew__head">
        <span><b>{c.name}</b><span>{daysLabel(c.days)}, {c.hours} h each</span></span>
        <span className="plan-crew__hours" aria-live="polite">{saving ? <span className="sched-spin" aria-label="Saving" /> : <>{crewHours(c, size)} h</>}</span>
      </div>
      <div className="plan-pick" role="group" aria-label={`${c.name}: people a day`}>
        {(SIZES.includes(size) ? SIZES : [...SIZES, size]).map(n => (
          <button key={n} type="button" className={shown === n ? 'on' : undefined} aria-pressed={shown === n} disabled={!!busy && !saving} onClick={() => pick(n)}>
            <span>{n === 0 ? 'None' : n}</span>
            {n === c.suggested && <small>suggested</small>}
          </button>
        ))}
      </div>
      <label className="plan-crew__for">
        <span>Working on</span>
        <select value={c.step_id ?? ''} disabled={!!busy} onChange={e => { setAsked(null); onSize(c, size, e.target.value || null) }}>
          <option value="">Anything that’s needed</option>
          {plan.steps.map(s => <option key={s.id} value={s.id}>{s.title}{STEP_STATE[s.state] ? ` (${STEP_STATE[s.state]})` : ''}</option>)}
        </select>
      </label>
      {c.project && <p className="v4-hint">Project: {c.project}</p>}
      {c.size != null && c.size !== c.per_day && (
        <button type="button" className="sched-link" disabled={!!busy} onClick={() => { setAsked(c.per_day); onSize(c, null, null) }}>{c.per_day ? <>Back to the usual {c.per_day}</> : 'Back to the usual: none'}</button>
      )}
    </li>
  )
}

function Person({ p, week: w, busy, open, onToggle, onHours }: {
  p: PlanPerson; week: ReturnType<typeof personWeek>; busy: string; open: boolean; onToggle: () => void; onHours: (profileId: string, hours: number | null) => void
}) {
  const full = Number(p.hours), signed = p.signed_up == null ? null : Number(p.signed_up)
  const id = `plan-${p.profile_id}`
  return (
    <li className={open ? 'is-open' : undefined}>
      <button type="button" className="plan-person" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="plan-person__who"><b>{p.name}</b>
          <span>{STAY_TYPE_LABEL[p.type] ?? p.type}</span>
          {w.days < 7 && <span>{w.days === 1 ? 'here 1 day' : `here ${w.days} days`}</span>}
          {signed != null && signed !== full && <span>signed up for {signed} h</span>}
        </span>
        <span className="plan-bar" aria-hidden="true"><i className={w.over ? 'is-over' : 'is-meals'} style={{ width: `${Math.min(100, w.hours ? w.given / w.hours * 100 : w.given ? 100 : 0)}%` }} /></span>
        <span className="plan-person__h"><b>{w.given}</b> of {w.hours} h{w.over > 0 && <small className="plan-short">{w.over} h over</small>}</span>
        <Icon name="right" size={16} />
      </button>
      {open && (
        <div className="plan-person__edit" id={id}>
          <label><span>Hours in a full week</span>
            <input type="number" inputMode="decimal" min={0} max={60} step={0.5} key={full} defaultValue={full} disabled={!!busy}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
              onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== full) onHours(p.profile_id, v) }} />
          </label>
          <p className="v4-hint">{busy === 'hours' ? 'Saving…' : HOURS_FROM[p.source]}</p>
          {signed != null && signed < full && <button type="button" className="sched-link" disabled={!!busy} onClick={() => onHours(p.profile_id, signed)}>Use the {signed} h they signed up for</button>}
          {p.source === 'person' && <button type="button" className="sched-link" disabled={!!busy} onClick={() => onHours(p.profile_id, null)}>Back to their usual hours</button>}
        </div>
      )}
    </li>
  )
}

/** Last week: hours each meal and crew got, and what moved on the project a crew worked for */
export function LastWeek({ review }: { review: WeekReview }) {
  if (!review.crews.length) return null
  return (
    <section className="plan">
      <SectionHead title={`The week before (from ${fmtDate(review.week, 'day')})`} />
      <ul className="plan-card plan-last">
        {review.crews.map(r => (
          <li key={r.duty_id}>
            <span><b>{r.name}</b>{(r.step ?? r.project) && <span>{r.step ?? r.project}</span>}{r.tasks_done ? <span>{r.tasks_done === 1 ? '1 task done' : `${r.tasks_done} tasks done`}</span> : null}</span>
            <span className={r.filled < r.seats ? 'plan-short' : undefined}>{r.filled} of {r.seats} places filled</span>
            <span>{Number(r.hours)} h</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
