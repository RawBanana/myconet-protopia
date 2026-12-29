'use client'

import Link from 'next/link'
import { useMemo, useState, useTransition } from 'react'
import { useServerState } from '@/core/lib/use-server-state'
import { useRouter } from 'next/navigation'
import { Button, Chip, ChipRow, EmptyState, PageHeader, Result, SectionHead } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import {
  addDays, crewHours, DAY_SHORT, daysLabel, seatsOf, dietLine, dietWords, isOff, SECTION_LABEL, STAY_TYPE_LABEL, STAY_TYPES, weekDays,
  type DayOff, type Duty, type FoodNeed, type Headcount, type PersonOn, type PersonRule, type StayType, type TypeRule, type Here, type Regular, type Section, type Settings, type Slot, type Week, type WeekPlan, type WeekReview, type PlanCrew, type HoursBasis,
} from './store'
import { DayView, DutyName } from './DayView'
import { VoiceBox } from './VoiceBox'
import type { VoiceChange } from './voice'
import './schedule.css'

/**
 * The Schedule tab (the kitchen whiteboard). One week at a time: the meals and the cleaning crew on top, the roles
 * under them, and who is on site each day at the bottom. Everyone reads it; the team (admins, the hospitality lead)
 * taps a cell to change it, rebuilds the week from who is on site, publishes it, and edits the duties and regulars.
 * Writes go through /api/schedule.
 */

const SECTIONS: Section[] = ['meal', 'crew', 'role']
const DAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

async function call(body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch('/api/schedule', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const data = res ? await res.json().catch(() => ({})) : { error: 'No connection.' }
  return { ok: !!res?.ok, data }
}

/** The team's parts of the page: the week everyone reads, where its hands go, who does what kind of work, and the board's own rows */
const PARTS = [{ key: 'week', label: 'The week' }, { key: 'plan', label: 'Plan it' }, { key: 'people', label: 'People and days off' }, { key: 'setup', label: 'Set up' }] as const

export default function SchedulePage(props: {
  team: boolean; today: string; thisWeek: string; week: string; settings: Settings
  duties: Duty[]; regulars: Regular[]; slots: Slot[]; status: Week['status'] | null; onSite: Here[]; weeks: Week[]; daysOff: DayOff[]; rules: TypeRule[]; people: PersonOn[]; heads: Headcount[]; food: FoodNeed[]; myAway: DayOff[]; sizes: Record<string, number>; plan: WeekPlan | null; review: WeekReview | null; initialError: string
}) {
  const { team, today, thisWeek, week, onSite } = props
  const router = useRouter()
  const [duties, setDuties] = useServerState(props.duties)
  const [regulars, setRegulars] = useServerState(props.regulars)
  const [slots, setSlots] = useServerState(props.slots)
  const [status, setStatus] = useServerState(props.status)
  const [settings, setSettings] = useServerState(props.settings)
  const [error, setError] = useServerState(props.initialError)
  const [busy, setBusy] = useState('')
  const [daysOff, setDaysOff] = useServerState(props.daysOff)
  const [sizes, setSizes] = useServerState(props.sizes)
  const [plan, setPlan] = useServerState(props.plan)
  const [editing, setEditing] = useState<{ day: string; duty: string } | null>(null)
  const [part, setPart] = useState<(typeof PARTS)[number]['key']>('week')
  const days = weekDays(week)

  // A week button answers at once: it lights up with a spinner and the board dims until that week is in
  const [loadingWeek, startWeek] = useTransition()
  const [going, setGoing] = useState<string | null>(null)

  const weekLinks = useMemo(() => {
    const out: { monday: string; label: string }[] = [{ monday: addDays(thisWeek, -7), label: 'Last week' }, { monday: thisWeek, label: 'This week' }]
    for (let i = 1; i <= settings.weeks_ahead; i++) {
      const m = addDays(thisWeek, 7 * i)
      out.push({ monday: m, label: i === 1 ? 'Next week' : `From ${fmtDate(m, 'day')}` })
    }
    return out
  }, [thisWeek, settings.weeks_ahead])

  const cell = (day: string, dutyId: string) => slots.filter(s => s.day === day && s.duty_id === dutyId)
  const hereOn = (day: string) => onSite.filter(h => h.day === day)
  const active = duties.filter(d => d.active)
  const publishDay = DAY_LONG[settings.publish_dow - 1]
  const offThisWeek = daysOff.filter(o => o.starts_on <= days[6] && o.ends_on >= days[0])

  async function act(label: string, body: Record<string, unknown>) {
    setBusy(label); setError('')
    const { ok, data } = await call(body)
    setBusy('')
    if (!ok) { setError(String(data.error ?? 'Something went wrong.')); return null }
    if (Array.isArray(data.slots)) setSlots(data.slots as Slot[])
    if (typeof data.status === 'string') setStatus(data.status as Week['status'])
    return data
  }

  return (
    <div className={`v4-page sched${loadingWeek ? ' is-loading' : ''}`} aria-busy={loadingWeek || undefined}>
      <PageHeader title="Schedule"
        subtitle={team ? 'Who cooks, cleans and holds which role each day.' : <>Who cooks, cleans and holds which role each day. Next week is up every {publishDay}. Want to change something? Raise it in person with the team.</>} />
      {error && <p className="v4-hint" style={{ color: 'var(--rv-bad, #b91c1c)' }}>{error}</p>}

      {/* The team's own parts, one at a time instead of eight sections under each other (Roux, 28 Dec 2026) */}
      {team && (
        <div className="v4-seg sched-parts" role="group" aria-label="Schedule">
          {PARTS.map(p => <button key={p.key} type="button" className={part === p.key ? 'on' : undefined} aria-pressed={part === p.key} onClick={() => setPart(p.key)}>{p.label}</button>)}
        </div>
      )}

      {(part === 'week' || part === 'plan') && <ChipRow>
        {weekLinks.map(w => (
          <Chip key={w.monday} on={loadingWeek && going ? w.monday === going : w.monday === week}
            onClick={() => { if (w.monday === week && !loadingWeek) return; setGoing(w.monday); startWeek(() => router.push(`/schedule?week=${w.monday}`)) }}>
            {w.label}{going === w.monday && loadingWeek && <span className="sched-spin" aria-hidden="true" />}
          </Chip>
        ))}
      </ChipRow>}

      {part === 'week' && <>

      <div className="sched-bar">
        <div>
          <b>{fmtDate(days[0], 'day')} – {fmtDate(days[6], 'year')}</b>{' '}
          {status === 'published' ? <Result tone="good">Published</Result>
            : slots.length ? <Result tone="attention">Draft: changes as people arrive and leave</Result>
              : <Result tone="neutral">Not planned yet</Result>}
        </div>
        {team && (
          <div className="sched-actions">
            <Button size="sm" variant="secondary" disabled={!!busy}
              onClick={() => act('build', { action: 'build', week })}>{busy === 'build' ? 'Filling…' : slots.length ? 'Fill again from who’s here' : 'Fill from who’s here'}</Button>
            {status === 'published'
              ? <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => act('publish', { action: 'publish', week, published: false })}>Back to draft</Button>
              : <Button size="sm" disabled={!!busy} onClick={() => act('publish', { action: 'publish', week, published: true })}>Publish</Button>}
          </div>
        )}
      </div>
      {props.food.length > 0 && (
        <div className="sched-food">
          <b>For the cooks today:</b>{' '}
          {props.food.map((f, i) => <span key={f.name + i}>{i > 0 && ' · '}<b>{f.name}</b>{dietWords(f) && ` ${dietWords(f)}`}{f.allergies && <> · <span className="sched-allergy">allergic: {f.allergies}</span></>}</span>)}
        </div>
      )}
      {offThisWeek.length > 0 && (
        <p className="v4-hint">Off or away: {offThisWeek.map((o, i) => <span key={o.id}>{i > 0 && ' · '}<b>{o.name}</b> {o.kind === 'away' ? 'away ' : ''}{offLabel(o)}{o.note ? ` (${o.note})` : ''}</span>)}</p>
      )}
      {team && active.length > 0 && (
        <VoiceBox duties={active} busy={!!busy}
          propose={async text => {
            const data = await act('voice', { action: 'voice', week, text })
            return data ? { summary: String(data.summary ?? ''), changes: (data.changes ?? []) as VoiceChange[] } : null
          }}
          apply={async changes => {
            for (const c of changes) {
              const ok = c.kind === 'cell' ? await act('cell', { action: 'cell', day: c.day, duty_id: c.duty_id, names: c.names })
                : c.kind === 'away' ? await act('off', { action: 'off', name: c.name, kind: 'away', starts_on: c.starts_on, ends_on: c.ends_on, note: c.why || null })
                  : await act('hours', { action: 'person_hours', profile_id: c.profile_id, hours: c.hours, week })
              if (!ok) break
            }
            router.refresh()
          }} />
      )}
      {team && status === 'published' && <p className="v4-hint">A published week is only filled again from today on; cells you set by hand stay as they are.</p>}

      {!active.length ? <EmptyState icon="calendar" title="No duties yet" text={team ? 'Add the board’s rows under Set up: meals, crews and roles.' : 'The team hasn’t set up the schedule yet.'} /> : (
        <>
        <DayView team={team} days={days} today={today} duties={active} regulars={regulars} slots={slots} sizes={sizes} onSite={onSite} daysOff={daysOff} heads={props.heads}
          busy={!!busy} onSave={async (day, dutyId, names) => !!(await act('cell', { action: 'cell', day, duty_id: dutyId, names }))} />
        <div className="sched-scroll sched-week">
          <table className="sched-grid">
            <thead>
              <tr>
                <th className="sched-duty" />
                {days.map((d, i) => <th key={d} className={d === today ? 'is-today' : undefined}>{DAY_SHORT[i]}<span>{fmtDate(d, 'day')}</span></th>)}
              </tr>
            </thead>
            {SECTIONS.map(sec => {
              const rows = active.filter(d => d.section === sec)
              if (!rows.length) return null
              return (
                <tbody key={sec}>
                  <tr className="sched-section"><th colSpan={8}>{SECTION_LABEL[sec]}</th></tr>
                  {rows.map((duty, n) => {
                    const regs = regulars.filter(r => r.duty_id === duty.id)
                    const seats = seatsOf(duty, sizes)
                    // a crew put on by name shows its open seats once it has a size for the week
                    const counted = duty.auto_fill || sizes[duty.id] != null
                    return (
                      <tr key={duty.id}>
                        <th className="sched-duty">
                          <b>{sec === 'role' ? `${n + 1}. ` : ''}<DutyName name={duty.name} /></b>
                          {duty.times && <span>{duty.times}</span>}
                          {!duty.days.length && regs.length > 0 && <span>{regs.map(r => r.name).join(', ')}</span>}
                        </th>
                        {days.map((day, i) => {
                          const runs = duty.days.includes(i + 1)
                          const here = cell(day, duty.id)
                          const open = editing?.day === day && editing.duty === duty.id
                          return (
                            <td key={day} className={[runs ? '' : 'is-off', day === today ? 'is-today' : '', here.length < seats && runs && counted ? 'is-short' : ''].join(' ')}>
                              {open ? (
                                <CellEditor initial={here.map(s => s.name)} seats={counted ? Math.max(seats, 1) : 1} names={hereOn(day).filter(h => !isOff(daysOff, day, h.name, h.profile_id)).map(h => h.name)}
                                  onCancel={() => setEditing(null)}
                                  onSave={async names => { if (await act('cell', { action: 'cell', day, duty_id: duty.id, names })) setEditing(null) }} />
                              ) : (
                                <button type="button" className="sched-cell" disabled={!team}
                                  title={team ? 'Change who does this' : undefined}
                                  onClick={() => team && setEditing({ day, duty: duty.id })}>
                                  {here.map(s => <span key={s.id} className={`sched-name is-${s.source}`}>{s.name}</span>)}
                                  {runs && counted && Array.from({ length: Math.max(0, seats - here.length) }, (_, k) => (
                                    <span key={'open' + k} className="sched-name is-open" title="Nobody on this yet">Open</span>
                                  ))}
                                  {!here.length && runs && team && !counted && <span className="sched-empty">+</span>}
                                </button>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              )
            })}
            <tbody>
              <tr className="sched-section"><th colSpan={8}>On site</th></tr>
              <tr className="sched-eat">
                <th className="sched-duty"><b>Eating</b><span>Adults (+ children), diets from people’s profiles</span></th>
                {days.map(day => {
                  const h = props.heads.find(x => x.day === day)
                  return (
                    <td key={day} className={day === today ? 'is-today' : undefined}>
                      {h ? <><b>{h.adults}{h.children ? ` + ${h.children}` : ''}</b>
                        {dietLine(h) && <span>{dietLine(h)}</span>}
                        {h.no_answer > 0 && <span className="sched-muted">{h.no_answer} haven’t said</span>}</> : null}
                    </td>
                  )
                })}
              </tr>
              <tr className="sched-here">
                <th className="sched-duty"><b>Here</b><span>From stays and the team’s word</span></th>
                {days.map(day => {
                  const here = hereOn(day)
                  const before = new Set(hereOn(addDays(day, -1)).map(h => h.profile_id ?? h.name))
                  return (
                    <td key={day} className={day === today ? 'is-today' : undefined}>
                      <b>{here.length}</b>
                      {here.map(h => (
                        <span key={(h.profile_id ?? '') + h.name}
                          className={`sched-name${day !== days[0] && !before.has(h.profile_id ?? h.name) ? ' is-new' : ''}${isOff(daysOff, day, h.name, h.profile_id) ? ' is-off' : ''}`}
                          title={isOff(daysOff, day, h.name, h.profile_id) ? 'Day off' : h.until ? `Until ${fmtDate(h.until, 'day')}` : undefined}>{team && h.profile_id ? <Link prefetch={false} href={`/people/${h.profile_id}`}>{h.name}</Link> : h.name}</span>
                      ))}
                    </td>
                  )
                })}
              </tr>
            </tbody>
          </table>
        </div>
        </>
      )}
      <p className="v4-hint sched-key">
        <span className="sched-name is-regular">Regular</span> standing role · <span className="sched-name is-auto">Rota</span> filled from who’s here ·{' '}
        <span className="sched-name is-hand">Set by hand</span> · <span className="sched-name is-open">Open</span> nobody yet · on site: <span className="sched-name is-new">arrives</span>{' '}
        <span className="sched-name is-off">day off</span>
      </p>

      <MyAway initial={props.myAway} today={today} onError={setError} onChange={() => router.refresh()} />

      </>}

      {team && part === 'plan' && !plan && <p className="v4-hint">This week can’t be planned yet.</p>}
      {team && part === 'plan' && plan && <PlanWeek plan={plan} busy={busy} onSize={async (c, size, step) => {
        const data = await act('crew' + c.duty_id, { action: 'crew_week', week, duty_id: c.duty_id, size, step_id: step, note: c.note })
        if (!data) return
        if (data.plan) setPlan(data.plan as WeekPlan)
        setSizes(s => { const n = { ...s }; if (size == null) delete n[c.duty_id]; else n[c.duty_id] = size; return n })
      }} onHours={async (profileId, hours) => {
        const data = await act('hours', { action: 'person_hours', profile_id: profileId, hours, week })
        if (data?.plan) setPlan(data.plan as WeekPlan)
      }} onBasis={async basis => {
        const data = await act('basis', { action: 'hours_basis', basis, week })
        if (data?.plan) setPlan(data.plan as WeekPlan)
      }} />}

      {team && part === 'plan' && props.review && <LastWeek review={props.review} />}

      {team && part === 'people' && <PeopleAndTypes rules={props.rules} people={props.people} rotaDuties={active.filter(d => d.auto_fill).map(d => d.name)} onError={setError} />}

      {team && part === 'people' && <DaysOff daysOff={daysOff} today={today} onChange={setDaysOff} onError={setError} onSlots={() => router.refresh()} />}

      {team && part === 'setup' && <TeamSetup duties={duties} regulars={regulars} settings={settings} onDuties={setDuties} onRegulars={setRegulars}
        onSettings={setSettings} onError={setError} />}
    </div>
  )
}

/** Anyone: "I'll be away" (a holiday, Carnival). Off the schedule and not counted for meals those days */
const HOURS_FROM: Record<string, string> = { person: 'set for them', stay: 'from the stay', type: 'from the type', none: 'not set' }
const STEP_STATE: Record<string, string> = { now: 'now', next: 'next', running: 'going', later: 'later' }

/**
 * Plan the week: who's here, the hands and hours left after the meals and the cleaning, who comes and goes, and how
 * big each crew is this week (0 to 3 for a push, e.g. the garden crew for one week), pointed at a step in the order of
 * events. The suggestion shares the hours left by where each step is (now counts most); one click takes it.
 */
function PlanWeek({ plan, busy, onSize, onHours, onBasis }: { plan: WeekPlan; busy: string; onSize: (c: PlanCrew, size: number | null, step: string | null) => void; onHours: (profileId: string, hours: number | null) => void; onBasis: (b: HoursBasis) => void }) {
  const days = plan.days
  const moves = days.flatMap(d => [...d.arriving.map(n => `${n} arrives ${fmtDate(d.day, 'day')}`), ...d.leaving.map(n => `${n} leaves ${fmtDate(d.day, 'day')}`)])
  const planned = plan.crews.reduce((t, c) => t + (c.size ? crewHours(c, c.size) : 0), 0)
  const free = days.reduce((t, d) => t + Number(d.free), 0)
  return (
    <section className="sched-plan">
      <SectionHead title="Plan the week" />
      <p className="v4-hint">
        Hours left after the meals and the cleaning: about <b>{plan.free_a_day}</b> a day, <b>{Math.round(free)}</b> this week.
        {planned > 0 && <> Crews below take <b>{Math.round(planned)}</b> of them.</>}
        {plan.status === 'published' && ' This week is published: a new size shows as open seats to fill by name.'}
      </p>
      {plan.people.length > 0 && (
        <details className="sched-hours" open>
          <summary>Hours a week from {plan.people.length} people on the rota ({Math.round(plan.people.reduce((t, p) => t + Number(p.hours), 0))} in all)</summary>
          <p className="v4-hint">
            The rota gives nobody more meal and crew hours than this, and never cooking and cleaning on the same day.{' '}
            <label>Plan people at{' '}
              <select value={plan.hours_basis ?? 'fuller'} disabled={!!busy} onChange={e => onBasis(e.target.value as HoursBasis)}>
                <option value="fuller">the fuller hours: their stay type’s, even if they signed up for less (they can ask for less)</option>
                <option value="signed_up">the hours they signed up for</option>
              </select>
            </label>. A number set for someone below wins. A day gets a seventh.
          </p>
          <ul>
            {plan.people.map(p => (
              <li key={p.profile_id}>
                <span>{p.name}</span> <span className="sched-muted">{STAY_TYPE_LABEL[p.type] ?? p.type} · {HOURS_FROM[p.source]}
                  {p.signed_up != null && Number(p.signed_up) !== Number(p.hours) && <> · signed up for {Number(p.signed_up)}</>}
                  {p.given != null && <> · {Number(p.given)} h on the board</>}</span>{' '}
                <input type="number" min={0} max={60} step={0.5} defaultValue={Number(p.hours)} disabled={!!busy} aria-label={`${p.name}: hours a week`}
                  onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== Number(p.hours)) onHours(p.profile_id, v) }} /> h
                {p.signed_up != null && Number(p.signed_up) < Number(p.hours) && (
                  <button type="button" className="sched-link" disabled={!!busy} onClick={() => onHours(p.profile_id, Number(p.signed_up))}>use {Number(p.signed_up)}</button>
                )}
                {p.source === 'person' && <button type="button" className="sched-link" disabled={!!busy} onClick={() => onHours(p.profile_id, null)}>back to the default</button>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="sched-scroll">
        <table className="sched-grid sched-plan-days">
          <thead><tr><th className="sched-duty" />{days.map((d, i) => <th key={d.day}>{DAY_SHORT[i]}<span>{fmtDate(d.day, 'day')}</span></th>)}</tr></thead>
          <tbody>
            <tr><th className="sched-duty"><b>Here</b><span>on the rota</span></th>{days.map(d => <td key={d.day}><b>{d.here}</b> <span>{d.hands} on rota</span></td>)}</tr>
            <tr><th className="sched-duty"><b>Hours</b><span>meals and cleaning / left</span></th>{days.map(d => <td key={d.day} className={Number(d.free) <= 0 ? 'is-short' : undefined}><span>{Number(d.essential)} h</span> <b>{Number(d.free)} h left</b></td>)}</tr>
          </tbody>
        </table>
      </div>
      {moves.length > 0 && <p className="v4-hint">Coming and going: {moves.join(' · ')}</p>}
      {!plan.crews.length ? <p className="v4-hint">No crews to point yet. Add one under Set up (section Crew, not filled from the rota), or the living brain proposes one for the step that is now.</p> : (
        <ul className="sched-crews">
          {plan.crews.map(c => {
            const size = c.size ?? c.per_day
            return (
              <li key={c.duty_id}>
                <div>
                  <b>{c.name}</b> <span className="sched-muted">{daysLabel(c.days)} · {c.hours} h a seat</span>
                  <div className="sched-crew-for">
                    For{' '}
                    <select value={c.step_id ?? ''} disabled={!!busy} onChange={e => onSize(c, size, e.target.value || null)}>
                      <option value="">nothing in particular</option>
                      {plan.steps.map(s => <option key={s.id} value={s.id}>{s.title}{STEP_STATE[s.state] ? ` (${STEP_STATE[s.state]})` : ''}</option>)}
                    </select>
                    {c.project && <span className="sched-muted"> · project: {c.project}</span>}
                  </div>
                </div>
                <div className="sched-crew-size">
                  {[0, 1, 2, 3].map(n => (
                    <Chip key={n} on={size === n} onClick={() => !busy && onSize(c, n, c.step_id)}>{n}</Chip>
                  ))}
                  <span className="sched-muted">{crewHours(c, size)} h</span>
                  {c.suggested !== size && (
                    <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => onSize(c, c.suggested, c.step_id)}>
                      Use {c.suggested} (suggested)
                    </Button>
                  )}
                  {c.size != null && <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => onSize(c, null, null)}>Usual ({c.per_day})</Button>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Last week: hours each meal and crew got, and what moved on the project a crew worked for */
function LastWeek({ review }: { review: WeekReview }) {
  if (!review.crews.length) return null
  return (
    <section className="sched-plan">
      <SectionHead title={`The week before (from ${fmtDate(review.week, 'day')})`} />
      <table className="sched-review">
        <thead><tr><th>Duty</th><th>Seats filled</th><th>Hours</th><th>For</th><th>Tasks done</th></tr></thead>
        <tbody>
          {review.crews.map(r => (
            <tr key={r.duty_id} className={r.filled < r.seats ? 'is-short' : undefined}>
              <td>{r.name}</td><td>{r.filled} of {r.seats}</td><td>{Number(r.hours)}</td>
              <td>{r.step ?? r.project ?? ''}</td><td>{r.tasks_done ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function MyAway({ initial, today, onError, onChange }: { initial: DayOff[]; today: string; onError: (e: string) => void; onChange: () => void }) {
  const [list, setList] = useState(initial)
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  async function add() {
    setSaving(true); onError('')
    const { ok, data } = await call({ action: 'my_away', from, to: to < from ? from : to, note })
    setSaving(false)
    if (!ok) return onError(String(data.error ?? 'Could not save it.'))
    setList(xs => [...xs, { id: String(data.id), profile_id: null, name: '', kind: 'away', starts_on: from, ends_on: to < from ? from : to, note: note || null }])
    setNote(''); onChange()
  }
  async function remove(id: string) {
    const { ok, data } = await call({ action: 'my_away_cancel', id })
    if (!ok) return onError(String(data.error ?? 'Could not take it back.'))
    setList(xs => xs.filter(x => x.id !== id)); onChange()
  }
  return (
    <>
      <SectionHead title="Away for a while?" />
      <p className="v4-hint">Tell us when you won’t be here, so you’re not on the schedule and the kitchen cooks for the right number.</p>
      <div className="sched-form">
        {list.map(o => (
          <div key={o.id} className="sched-regular">
            Away {offLabel(o)}{o.note ? ` · ${o.note}` : ''} <Button size="sm" variant="quiet" onClick={() => remove(o.id)}>Take back</Button>
          </div>
        ))}
        <div className="sched-regular">
          <input type="date" value={from} min={today} onChange={e => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value) }} aria-label="First day away" />
          <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} aria-label="Last day away" />
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="Where to? (optional)" maxLength={200} />
          <Button size="sm" variant="secondary" onClick={add} disabled={saving}>{saving ? 'Saving…' : 'I’ll be away'}</Button>
        </div>
      </div>
    </>
  )
}

const TYPE_FROM: Record<PersonOn['type_set'], string> = { person: 'set here', stay: 'set on the stay', guessed: 'guessed from the stay', no_stay: 'no stay' }

/**
 * The team: what each stay type does on the rota, and each person on site with their type and own exceptions
 * (Roux, 21 Dec: people stay for different reasons; if they shouldn't be doing things, they shouldn't be).
 * Regulars and cells set by hand aren't touched by these rules.
 */
function PeopleAndTypes({ rules: initialRules, people: initialPeople, rotaDuties, onError }: { rules: TypeRule[]; people: PersonOn[]; rotaDuties: string[]; onError: (e: string) => void }) {
  const [rules, setRules] = useServerState(initialRules)
  const [people, setPeople] = useServerState(initialPeople)
  const [saved, setSaved] = useState('')
  async function saveRule(r: TypeRule) {
    setRules(rs => rs.map(x => x.stay_type === r.stay_type ? r : x))
    const { ok, data } = await call({ action: 'type_rule', rule: r })
    if (!ok) return onError(String(data.error ?? 'Could not save it.'))
    setSaved(`${STAY_TYPE_LABEL[r.stay_type]} saved. Drafts follow tonight, or press Fill again.`)
  }
  async function savePerson(p: PersonOn, change: Partial<Omit<PersonRule, 'profile_id'>>) {
    const next: PersonRule = {
      profile_id: p.profile_id,
      stay_type: 'stay_type' in change ? change.stay_type ?? null : p.type_set === 'person' ? p.stay_type : null,
      in_rota: 'in_rota' in change ? change.in_rota ?? null : p.own_in_rota,
      max_per_week: 'max_per_week' in change ? change.max_per_week ?? null : p.own_max,
      board_name: 'board_name' in change ? change.board_name ?? null : p.board_name,
      light: 'light' in change ? change.light ?? null : p.own_light,
      sections: 'sections' in change ? change.sections ?? null : p.own_sections,
      avoid_duties: 'avoid_duties' in change ? change.avoid_duties ?? null : p.avoid_duties.length ? p.avoid_duties : null,
    }
    const { ok, data } = await call({ action: 'person', person: next })
    if (!ok) return onError(String(data.error ?? 'Could not save it.'))
    setPeople(ps => ps.map(x => x.profile_id !== p.profile_id ? x : {
      ...x, board_name: next.board_name, own_in_rota: next.in_rota, own_max: next.max_per_week,
      own_light: next.light, light: next.light ?? x.light, own_sections: next.sections, sections: next.sections ?? x.sections,
      avoid_duties: next.avoid_duties ?? [],
      stay_type: next.stay_type ?? x.stay_type, type_set: next.stay_type ? 'person' : x.type_set === 'person' ? 'guessed' : x.type_set,
    }))
    setSaved(`${p.name} saved. Drafts follow tonight, or press Fill again.`)
  }
  if (!rules.length && !people.length) return null
  return (
    <>
      <SectionHead title="Stay types and the rota" />
      <p className="v4-hint">What each kind of stay does on the rota. The <b>light rota</b> is used only after everyone else. Always: nobody does two meals in a day, or the same duty two days running; a seat nobody can take stays open. Regulars aren’t touched by these rules.</p>
      <div className="sched-scroll sched-stack">
        <table className="sched-table">
          <thead><tr><th>Type</th><th>On the rota</th><th>Light rota</th><th>Most slots a week</th><th>Hours a week</th><th>Meals</th><th>Crew</th></tr></thead>
          <tbody>
            {rules.map(r => (
              <tr key={r.stay_type}>
                <td>{STAY_TYPE_LABEL[r.stay_type]}</td>
                <td data-label="On the rota"><input type="checkbox" checked={r.in_rota} onChange={e => saveRule({ ...r, in_rota: e.target.checked })} /></td>
                <td data-label="Light rota"><input type="checkbox" checked={r.light} title="Used only after everyone else" onChange={e => saveRule({ ...r, light: e.target.checked })} /></td>
                <td data-label="Most slots a week"><input type="number" min={0} max={50} placeholder="no limit" defaultValue={r.max_per_week ?? ''}
                  onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== r.max_per_week) saveRule({ ...r, max_per_week: v }) }} /></td>
                <td data-label="Hours a week"><input type="number" min={0} max={60} step={0.5} placeholder="0" defaultValue={r.hours_per_week ?? ''} title="For the week plan; a stay's own hours a week win"
                  onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== (r.hours_per_week ?? null)) saveRule({ ...r, hours_per_week: v }) }} /></td>
                {(['meal', 'crew'] as const).map(sec => (
                  <td data-label={sec === 'meal' ? 'Meals' : 'Crew'} key={sec}><input type="checkbox" checked={r.sections.includes(sec)}
                    onChange={e => saveRule({ ...r, sections: e.target.checked ? [...r.sections, sec] : r.sections.filter(x => x !== sec) })} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="v4-hint">Everyone on site, their stay type and their own exceptions. A type set here wins over the stay’s.</p>
      <div className="sched-scroll sched-stack">
        <table className="sched-table">
          <thead><tr><th>Person</th><th>Ongoing</th><th>Stay type</th><th>On the rota</th><th>Light rota</th><th>Most a week</th><th>Meals</th><th>Crew</th><th>Only if nobody else</th><th>Name on the board</th></tr></thead>
          <tbody>
            {people.map(p => (
              <tr key={p.profile_id}>
                <td><b>{p.name}</b>{p.until && <small> {p.ongoing ? 'latest' : 'until'} {fmtDate(p.until, 'day')}</small>}</td>
                <td data-label="Ongoing">{p.has_stay
                  ? <input type="checkbox" checked={p.ongoing} title="No fixed end: the stay’s check-out is the latest they’d leave"
                      onChange={async e => {
                        const on = e.target.checked
                        const { ok, data } = await call({ action: 'ongoing', profile_id: p.profile_id, ongoing: on })
                        if (!ok) return onError(String(data.error ?? 'Could not save it.'))
                        setPeople(ps => ps.map(x => x.profile_id === p.profile_id ? { ...x, ongoing: on } : x))
                      }} />
                  : <small>{p.until ? '' : 'no end set'}</small>}</td>
                <td data-label="Stay type">
                  <select value={p.type_set === 'person' ? p.stay_type : ''} onChange={e => savePerson(p, { stay_type: (e.target.value || null) as StayType | null })}>
                    <option value="">{p.type_set === 'person' ? 'From the stay' : `${STAY_TYPE_LABEL[p.stay_type]} (${TYPE_FROM[p.type_set]})`}</option>
                    {STAY_TYPES.map(t => <option key={t} value={t}>{STAY_TYPE_LABEL[t]}</option>)}
                  </select>
                </td>
                <td data-label="On the rota">
                  <select value={p.own_in_rota === null ? '' : p.own_in_rota ? 'yes' : 'no'}
                    onChange={e => savePerson(p, { in_rota: e.target.value === '' ? null : e.target.value === 'yes' })}>
                    <option value="">As the type ({p.in_rota ? 'yes' : 'no'})</option><option value="yes">Yes</option><option value="no">No</option>
                  </select>
                </td>
                <td data-label="Light rota">
                  <select value={p.own_light === null ? '' : p.own_light ? 'yes' : 'no'}
                    onChange={e => savePerson(p, { light: e.target.value === '' ? null : e.target.value === 'yes' })}>
                    <option value="">As the type ({p.light ? 'yes' : 'no'})</option><option value="yes">Yes</option><option value="no">No</option>
                  </select>
                </td>
                <td data-label="Most a week"><input type="number" min={0} max={50} placeholder={p.max_per_week === null ? 'as the type' : String(p.max_per_week)} defaultValue={p.own_max ?? ''}
                  onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== p.own_max) savePerson(p, { max_per_week: v }) }} /></td>
                {(['meal', 'crew'] as const).map(sec => (
                  <td data-label={sec === 'meal' ? 'Meals' : 'Crew'} key={sec}><input type="checkbox" checked={p.sections.includes(sec)} title={p.own_sections ? 'Set for this person' : 'As the type'}
                    onChange={e => savePerson(p, { sections: e.target.checked ? [...new Set([...p.sections, sec])] : p.sections.filter(x => x !== sec) })} /></td>
                ))}
                <td data-label="Only if nobody else" className="sched-avoid">
                  {rotaDuties.map(n => (
                    <label key={n}><input type="checkbox" checked={p.avoid_duties.includes(n)}
                      onChange={e => savePerson(p, { avoid_duties: e.target.checked ? [...p.avoid_duties, n] : p.avoid_duties.filter(x => x !== n) })} /> {n}</label>
                  ))}
                </td>
                <td data-label="Name on the board"><input defaultValue={p.board_name ?? ''} placeholder={p.name} maxLength={30}
                  onBlur={e => { const v = e.target.value.trim() || null; if (v !== p.board_name) savePerson(p, { board_name: v }) }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {saved && <p className="v4-hint">{saved}</p>}
    </>
  )
}

const offLabel = (o: DayOff) =>
  o.starts_on === o.ends_on ? fmtDate(o.starts_on, 'day') : `${fmtDate(o.starts_on, 'day')} – ${fmtDate(o.ends_on, 'day')}`

/** The team: anyone's days off. Saving one fills the weeks it touches again, so their duties are covered */
function DaysOff({ daysOff, today, onChange, onError, onSlots }: {
  daysOff: DayOff[]; today: string; onChange: (d: DayOff[]) => void; onError: (e: string) => void; onSlots: () => void
}) {
  const [name, setName] = useState('')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [note, setNote] = useState('')
  const [kind, setKind] = useState<'off' | 'away'>('off')
  const [saving, setSaving] = useState(false)
  const upcoming = daysOff.filter(o => o.ends_on >= today)
  async function add() {
    if (!name.trim()) return onError('Who is off?')
    setSaving(true); onError('')
    const { ok, data } = await call({ action: 'off', name, kind, starts_on: from, ends_on: to < from ? from : to, note })
    setSaving(false)
    if (!ok) return onError(String(data.error ?? 'Could not save it.'))
    onChange([...daysOff, data.off as DayOff].sort((a, b) => a.starts_on.localeCompare(b.starts_on)))
    setName(''); setNote(''); onSlots()
  }
  async function remove(id: string) {
    const { ok, data } = await call({ action: 'off_delete', id })
    if (!ok) return onError(String(data.error ?? 'Could not remove it.'))
    onChange(daysOff.filter(o => o.id !== id)); onSlots()
  }
  return (
    <>
      <SectionHead title="Days off and time away" />
      <p className="v4-hint">
        <b>Day off</b>: here, but not on the schedule. <b>Away</b>: not on site at all (Carnival for two weeks), so they don’t count
        as here either. Either way their regular duties (a cook’s meals) and any slot they had go to people on site.
      </p>
      <div className="sched-form">
        {upcoming.map(o => (
          <div key={o.id} className="sched-regular">
            <b>{o.name}</b> {o.kind === 'away' ? 'away' : 'off'} {offLabel(o)}{o.note ? ` · ${o.note}` : ''}{' '}
            <Button size="sm" variant="quiet" onClick={() => remove(o.id)}>Remove</Button>
          </div>
        ))}
        <div className="sched-regular">
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Name" maxLength={60} />
          <select value={kind} onChange={e => setKind(e.target.value as 'off' | 'away')}><option value="off">Day off</option><option value="away">Away</option></select>
          <input type="date" value={from} onChange={e => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value) }} aria-label="First day off" />
          <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} aria-label="Last day off" />
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional)" maxLength={200} />
          <Button size="sm" variant="secondary" onClick={add} disabled={saving}>{saving ? 'Saving…' : 'Add'}</Button>
        </div>
      </div>
    </>
  )
}

function CellEditor({ initial, seats, names, onSave, onCancel }: { initial: string[]; seats: number; names: string[]; onSave: (names: string[]) => void; onCancel: () => void }) {
  // One dropdown per seat, from who's here that day (and anyone already on it); empty seats stay open
  const [picked, setPicked] = useState<string[]>(() => [...initial, ...Array(Math.max(0, seats - initial.length)).fill('')])
  const [saving, setSaving] = useState(false)
  const options = [...new Set([...names, ...initial])].sort((a, b) => a.localeCompare(b))
  const set = (i: number, v: string) => setPicked(p => p.map((x, k) => (k === i ? v : x)))
  return (
    <form className="sched-edit" onSubmit={async e => { e.preventDefault(); setSaving(true); await onSave([...new Set(picked.filter(Boolean))]); setSaving(false) }}
      onKeyDown={e => { if (e.key === 'Escape') onCancel() }}>
      {picked.map((v, i) => (
        <select key={i} autoFocus={i === 0} value={v} onChange={e => set(i, e.target.value)} aria-label={`Person ${i + 1}`}>
          <option value="">Open</option>
          {options.map(n => <option key={n} value={n} disabled={n !== v && picked.includes(n)}>{n}</option>)}
        </select>
      ))}
      <div>
        <Button size="sm" variant="quiet" type="button" onClick={() => setPicked(p => [...p, ''])}>+ Another</Button>{' '}
        <Button size="sm" type="submit" disabled={saving}>Save</Button> <Button size="sm" variant="quiet" type="button" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

// ── The team: the board's rows, standing assignments and when it publishes ──

const BLANK: Omit<Duty, 'id'> = { name: '', section: 'role', times: '', note: '', days: [1, 2, 3, 4, 5, 6, 7], per_day: 1, cover: 1, auto_fill: false, sort: 100, active: true, skills: [] }

function TeamSetup({ duties, regulars, settings, onDuties, onRegulars, onSettings, onError }: {
  duties: Duty[]; regulars: Regular[]; settings: Settings
  onDuties: (d: Duty[]) => void; onRegulars: (r: Regular[]) => void; onSettings: (s: Settings) => void; onError: (e: string) => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <>
      <SectionHead title="Duties and regulars" />
      <p className="v4-hint">
        The rows of the board. <b>Fill from who’s here</b> puts the regulars on their days (when they’re on site), then fills
        rota duties with people on site, fewest slots first, not on the day they arrive. Changes here show on the drafts
        tonight, or straight away with Fill again.
      </p>
      <div className="sched-duties">
        {duties.map(d => (
          <div key={d.id} className={`sched-dutyrow${d.active ? '' : ' is-inactive'}`}>
            <div className="sched-dutyhead" onClick={() => setOpen(open === d.id ? null : d.id)}>
              <b>{d.name}</b>
              <span>{SECTION_LABEL[d.section]} · {daysLabel(d.days)} · {d.auto_fill ? `rota, ${d.per_day} a day` : 'regulars only'}{d.active ? '' : ' · hidden'}</span>
              <span className="sched-regs">{regulars.filter(r => r.duty_id === d.id).map(r => `${r.name} (${daysLabel(r.days)})`).join(' · ')}</span>
            </div>
            {open === d.id && (
              <>
                <DutyForm initial={d} onError={onError} onSaved={x => onDuties(duties.map(y => y.id === x.id ? x : y))}
                  onDeleted={list => { onDuties(list); setOpen(null) }} />
                <Regulars duty={d} regulars={regulars.filter(r => r.duty_id === d.id)} onError={onError}
                  onAdd={r => onRegulars([...regulars, r])} onRemove={id => onRegulars(regulars.filter(r => r.id !== id))} />
              </>
            )}
          </div>
        ))}
        <div className="sched-dutyrow">
          <div className="sched-dutyhead" onClick={() => setOpen(open === 'new' ? null : 'new')}><b>+ Add a duty</b></div>
          {open === 'new' && <DutyForm initial={{ ...BLANK, id: '' }} onError={onError} onSaved={x => { onDuties([...duties, x].sort((a, b) => a.sort - b.sort)); setOpen(x.id) }} />}
        </div>
      </div>
      <SettingsForm settings={settings} onSaved={onSettings} onError={onError} />
    </>
  )
}

function DayPicker({ days, onChange }: { days: number[]; onChange: (d: number[]) => void }) {
  return (
    <span className="sched-days">
      {DAY_SHORT.map((label, i) => {
        const d = i + 1, on = days.includes(d)
        return <button key={d} type="button" className={on ? 'is-on' : undefined}
          onClick={() => onChange(on ? days.filter(x => x !== d) : [...days, d].sort())}>{label}</button>
      })}
    </span>
  )
}

function DutyForm({ initial, onSaved, onDeleted, onError }: {
  initial: Duty; onSaved: (d: Duty) => void; onDeleted?: (list: Duty[]) => void; onError: (e: string) => void
}) {
  const [d, setD] = useState({ ...initial, times: initial.times ?? '', note: initial.note ?? '', skills: initial.skills ?? [] })
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD(x => ({ ...x, [k]: v }))
  async function save() {
    setSaving(true); onError('')
    const { ok, data } = await call({ action: 'duty', duty: d.id ? d : { ...d, id: undefined } })
    setSaving(false)
    if (!ok) return onError(String(data.error ?? 'Could not save it.'))
    onSaved(data.duty as Duty)
  }
  async function remove() {
    if (!onDeleted || !confirmDelete(d.name)) return
    const { ok, data } = await call({ action: 'duty_delete', id: d.id })
    if (!ok) return onError(String(data.error ?? 'Could not remove it.'))
    onDeleted(data.duties as Duty[])
  }
  return (
    <div className="sched-form">
      <label>Name <input value={d.name} onChange={e => set('name', e.target.value)} maxLength={60} /></label>
      <label>Where on the board
        <select value={d.section} onChange={e => set('section', e.target.value as Section)}>
          <option value="meal">Meals</option><option value="crew">Crew</option><option value="role">Roles</option>
        </select>
      </label>
      <label>Times or how often <input value={d.times ?? ''} onChange={e => set('times', e.target.value)} maxLength={60} placeholder="Start 16h · Ready 18h" /></label>
      <label>Days <DayPicker days={d.days} onChange={v => set('days', v)} /> <small>None: as needed</small></label>
      <label className="sched-check"><input type="checkbox" checked={d.auto_fill} onChange={e => set('auto_fill', e.target.checked)} /> Fill from who’s on site (rota)</label>
      <label>People a day <input type="number" min={0} max={20} value={d.per_day} onChange={e => set('per_day', Number(e.target.value))} /></label>
      <label>Stand-ins for each regular who’s off <input type="number" min={0} max={10} value={d.cover} onChange={e => set('cover', Number(e.target.value))} /></label>
      <label>Order <input type="number" value={d.sort} onChange={e => set('sort', Number(e.target.value))} /></label>
      <label>Skills it asks for <input value={d.skills.join(', ')} onChange={e => set('skills', e.target.value.split(',').map(s => s.trim()).filter(Boolean))} placeholder="cooking, gardening" /></label>
      <label>Note <input value={d.note ?? ''} onChange={e => set('note', e.target.value)} maxLength={300} /></label>
      <label className="sched-check"><input type="checkbox" checked={d.active} onChange={e => set('active', e.target.checked)} /> On the board</label>
      <div>
        <Button size="sm" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>{' '}
        {onDeleted && d.id && <Button size="sm" variant="quiet" onClick={remove}>Remove</Button>}
      </div>
    </div>
  )
}

const confirmDelete = (name: string) =>
  typeof window !== 'undefined' && window.confirm(`Remove “${name}” and every week’s slots for it? To keep the past, untick “On the board” instead.`)

function Regulars({ duty, regulars, onAdd, onRemove, onError }: {
  duty: Duty; regulars: Regular[]; onAdd: (r: Regular) => void; onRemove: (id: string) => void; onError: (e: string) => void
}) {
  const [name, setName] = useState('')
  const [days, setDays] = useState<number[]>(duty.days)
  async function add() {
    if (!name.trim()) return
    const { ok, data } = await call({ action: 'regular', duty_id: duty.id, name, days })
    if (!ok) return onError(String(data.error ?? 'Could not add them.'))
    onAdd(data.regular as Regular); setName('')
  }
  async function remove(id: string) {
    const { ok, data } = await call({ action: 'regular_delete', id })
    if (!ok) return onError(String(data.error ?? 'Could not remove them.'))
    onRemove(id)
  }
  return (
    <div className="sched-form">
      <b>Regulars</b>
      {regulars.map(r => (
        <div key={r.id} className="sched-regular">
          {r.name} · {daysLabel(r.days)}{r.profile_id ? '' : ' · no portal profile: always counted'}
          {' '}<Button size="sm" variant="quiet" onClick={() => remove(r.id)}>Remove</Button>
        </div>
      ))}
      <div className="sched-regular">
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Name" maxLength={60} />
        <DayPicker days={days} onChange={setDays} />
        <Button size="sm" variant="secondary" onClick={add}>Add</Button>
      </div>
    </div>
  )
}

function SettingsForm({ settings, onSaved, onError }: { settings: Settings; onSaved: (s: Settings) => void; onError: (e: string) => void }) {
  const [s, setS] = useState(settings)
  async function save() {
    const { ok, data } = await call({ action: 'settings', settings: s })
    if (!ok) return onError(String(data.error ?? 'Could not save it.'))
    onSaved(data.settings as Settings)
  }
  return (
    <>
      <SectionHead title="Publishing" />
      <div className="sched-form">
        <label>Publish next week on
          <select value={s.publish_dow} onChange={e => setS({ ...s, publish_dow: Number(e.target.value) })}>
            {DAY_LONG.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
          </select>
        </label>
        <label>Weeks planned ahead <input type="number" min={1} max={12} value={s.weeks_ahead} onChange={e => setS({ ...s, weeks_ahead: Number(e.target.value) })} /></label>
        <label className="sched-check"><input type="checkbox" checked={s.is_on} onChange={e => setS({ ...s, is_on: e.target.checked })} /> Plan and publish every day by itself</label>
        <div><Button size="sm" onClick={save}>Save</Button></div>
      </div>
    </>
  )
}
