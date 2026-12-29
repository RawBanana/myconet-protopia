'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, Icon } from '@/core/components/v4'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate, plural } from '@/core/lib/format'
import Lamp from './Lamp'
import History, { type Point } from './History'
import { colorOf, COLOR_LABEL, limitsWrong, limitWords, PARTS, withUnit, type CircleKey, type CircleRow, type Light, type Lit, type Part } from './lib'
import { sideLine } from './words'

const db = () => createClient() as unknown as SupabaseClient
interface Behind { title: string; line: string | null; day: string | null; href: string }
interface Mark { day: string; value: number | null; note: string | null; by_id: string | null }
/** Numbers that brain_behind can take apart. For the others the page they come from shows it */
const APART = new Set(['tasks_late', 'incubator_tasks_late', 'tasks_unowned', 'tasks_stuck', 'tasks_done_7', 'projects_led', 'projects_dated', 'roles_led', 'roles_backed_up',
  'events_unready', 'programs_ahead', 'dates_to_decide', 'requests_waiting', 'arrivals_30', 'circle_late', 'circle_unowned', 'circle_stuck'])
/** What the list is, when the number counts what's fine and the list shows what isn't */
const MISSING: Record<string, string> = { projects_led: 'Without a lead', projects_dated: 'Without an end date', roles_led: 'Without a lead', roles_backed_up: 'Without enough backups' }

/** One light, all the way down: the number, how it moved, what's behind it one by one, what it belongs to, and its limits */
export default function LightModal({ light: l, circle, circles, today, admin, onClose }: { light: Lit; circle?: CircleRow; circles: CircleRow[]; today: string; admin: boolean; onClose: () => void }) {
  const router = useRouter()
  const [points, setPoints] = useState<Point[] | null>(null)
  const [behind, setBehind] = useState<Behind[] | null>(null)
  const [marks, setMarks] = useState<Mark[]>([])
  const [steps, setSteps] = useState<{ id: string; title: string }[]>([])
  const [failed, setFailed] = useState(false)
  const [again, setAgain] = useState(0)
  const byHand = l.how === 'number' || l.how === 'tick'
  const value = circle ? circle[l.key as CircleKey] : l.value
  const color = circle ? colorOf(circle[l.key as CircleKey], l) : l.state.color
  const apart = APART.has(l.measure ?? l.key)

  useEffect(() => {
    let gone = false
    const from = new Date(Date.parse(`${today}T00:00:00Z`) - 90 * 86400000).toISOString().slice(0, 10)
    void Promise.all([
      l.measure ? db().from('brain_readings').select('day, value').eq('measure', l.measure).gte('day', from).order('day') : null,
      byHand ? db().from('brain_light_marks').select('day, value, note, by_id').eq('light', l.key).order('day', { ascending: false }).limit(40) : null,
      apart ? db().rpc('brain_behind', { p_key: l.measure ?? l.key, p_today: today, p_circle: circle?.slug ?? null }) : null,
      l.measure ? db().from('brain_checks').select('brain_steps(id, title)').eq('measure', l.measure) : null,
    ]).then(([r, m, b, s]) => {
      if (gone) return
      setFailed([r, m, b, s].some(x => x?.error))
      const said = (m?.data ?? []) as Mark[]
      setMarks(said)
      setPoints(((r?.data ?? (l.how === 'number' ? [...said].reverse() : [])) as { day: string; value: number | null }[]).filter(p => p.value != null).map(p => ({ day: p.day, value: Number(p.value) })))
      setBehind((b?.data ?? []) as Behind[])
      setSteps([...new Map(((s?.data ?? []) as unknown as { brain_steps: { id: string; title: string } | null }[]).flatMap(x => (x.brain_steps ? [[x.brain_steps.id, x.brain_steps]] : []))).values()])
    })
    return () => { gone = true }
  }, [l.measure, l.key, l.how, byHand, apart, circle?.slug, today, again])

  const changed = () => { setAgain(n => n + 1); router.refresh() }
  return (
    <ModalShell title={circle ? <span className="lgt-title"><CircleSeal slug={circle.slug} size={24} />{circle.name} · {l.label}</span> : l.label} onClose={onClose} maxWidth={640}>
      <div className="lgt-open">
        <div className="lgt-now">
          <Lamp color={color} size={60} quiet />
          <div>
            <b>{l.how === 'tick' ? COLOR_LABEL[color] : value == null ? 'Not measured yet' : l.key === 'circle_led' ? (value ? 'Yes' : 'Nobody yet') : withUnit(value, l.unit)}</b>
            <span>{[l.how !== 'tick' && COLOR_LABEL[color], !circle && !(value == null && l.state.off === 'unmeasured') && sideLine(l)].filter(Boolean).join(' · ')}</span>
          </div>
        </div>
        {l.hint && <p>{l.hint}</p>}
        {failed && <p className="lgt-error" role="alert">Some of this couldn’t be read. Close it and open it again.</p>}

        {byHand && <Say light={l} today={today} marks={marks} onSaid={changed} />}

        {points && points.length > 1 && <section><h3>How it moved</h3><History points={points} light={l} /></section>}

        {apart && (
          <section>
            <h3>{MISSING[l.key] ?? 'What’s behind it'}{behind && behind.length > 0 && ` (${behind.length === 60 ? 'the first 60' : behind.length})`}</h3>
            {!behind ? <p className="v4-hint">Looking…</p> : behind.length ? (
              <ul className="lgt-behind">{behind.map((b, i) => (
                <li key={i}><Link href={b.href} prefetch={false}><span>{b.title}{(b.line || b.day) && <small>{[circles.find(c => c.slug === b.line)?.name ?? b.line, b.day && fmtDate(b.day)].filter(Boolean).join(' · ')}</small>}</span><Icon name="right" size={16} /></Link></li>
              ))}</ul>
            ) : !failed && <p className="v4-hint">{value && !MISSING[l.key] ? 'You can see how many, but not which ones: that’s for whoever looks after them.' : 'Nothing here.'}</p>}
          </section>
        )}

        {(l.link || steps.length > 0 || circle) && (
          <section>
            <h3>Where to work on it</h3>
            <ul className="lgt-behind">
              {steps.map(s => <li key={s.id}><Link href={`/order#step-${s.id}`}><span>{s.title}<small>Order of events</small></span><Icon name="right" size={16} /></Link></li>)}
              {l.link && <li><Link href={l.link}><span>The page this number comes from</span><Icon name="right" size={16} /></Link></li>}
              {circle && <li><Link href={l.key === 'circle_led' ? '/circles' : `/operations?circle=${circle.slug}`}><span>{l.key === 'circle_led' ? 'Circles' : `${circle.name} on the board`}</span><Icon name="right" size={16} /></Link></li>}
            </ul>
          </section>
        )}

        <Limits light={l} circles={circles} admin={admin} onSaved={() => router.refresh()} />
      </div>
    </ModalShell>
  )
}

/** Tick it, or type the number in. One a day: today's can be changed or taken back */
function Say({ light: l, today, marks, onSaid }: { light: Light; today: string; marks: Mark[]; onSaid: () => void }) {
  const [value, setValue] = useState('')
  const [day, setDay] = useState(today)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tick = l.how === 'tick'
  async function run(work: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true); setError('')
    const { error: e } = await work()
    setBusy(false)
    if (e) return setError(e.message)
    setValue(''); setNote(''); onSaid()
  }
  const save = () => {
    if (!tick && (value.trim() === '' || !Number.isFinite(Number(value)))) return setError('Type the number.')
    if (!day || day > today) return setError('Choose today or a day before.')
    void run(() => db().from('brain_light_marks').upsert({ light: l.key, day, value: tick ? null : Number(value), note: note.trim() || null }))
  }
  return (
    <section>
      <h3>{tick ? 'Tick it off' : 'Type the number in'}</h3>
      <div className="lgt-form">
        {!tick && <label>Number{l.unit && ` (${l.unit})`}<input className="v4-input" type="number" step="any" inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} /></label>}
        <label>{tick ? 'Done on' : 'As of'}<input className="v4-input" type="date" max={today} value={day} onChange={e => setDay(e.target.value)} /></label>
        <label className="lgt-wide">Note<input className="v4-input" maxLength={300} placeholder="Optional" value={note} onChange={e => setNote(e.target.value)} /></label>
        <Button disabled={busy} icon={tick ? 'check' : undefined} onClick={save}>{busy ? 'Saving…' : tick ? 'Done' : 'Save'}</Button>
      </div>
      {error && <p className="lgt-error" role="alert">{error}</p>}
      {marks.length > 0 && (
        <details className="lgt-more"><summary>{plural(marks.length, tick ? 'tick' : 'number')} so far</summary>
          <ul className="lgt-marks">{marks.map(m => (
            <li key={m.day}><span>{fmtDate(m.day)}{m.value != null && <b> {withUnit(Number(m.value), l.unit)}</b>}{m.note && <small>{m.note}</small>}</span>
              <Button size="sm" variant="quiet" disabled={busy} aria-label={`Take back ${fmtDate(m.day)}`} onClick={() => void run(() => db().from('brain_light_marks').delete().eq('light', l.key).eq('day', m.day))}>Take back</Button></li>
          ))}</ul>
        </details>
      )}
    </section>
  )
}

const text = (n: number | null) => (n == null ? '' : String(n))
const number = (s: string) => (s.trim() === '' ? null : Number(s))

/** From where it's green and amber, whose circles it is, and whether it's on the board */
function Limits({ light: l, circles, admin, onSaved }: { light: Light; circles: CircleRow[]; admin: boolean; onSaved: () => void }) {
  const [f, setF] = useState({ green: text(l.green), amber: text(l.amber), every: text(l.every_days), part: l.part, circles: l.circles, main: l.main })
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle')
  const [error, setError] = useState('')
  const set = (p: Partial<typeof f>) => { setF(x => ({ ...x, ...p })); setState('idle') }
  const tick = l.how === 'tick', each = l.how === 'circle'
  async function save(row: Record<string, unknown>) {
    setState('busy'); setError('')
    const { data, error: e } = await db().from('brain_lights').update(row).eq('key', l.key).select('key')
    if (e || !data?.length) { setError(e?.message ?? 'That didn’t save. Try again.'); setState('idle') } else { setState('saved'); onSaved() }
  }
  function submit() {
    const green = number(f.green), amber = number(f.amber), every = number(f.every)
    if ([green, amber, every].some(n => n != null && !Number.isFinite(n))) return setError('Use numbers only.')
    const wrong = tick ? (every && every >= 1 && every <= 400 && Number.isInteger(every) ? null : 'Say after how many days it’s due again.') : limitsWrong(green, amber, l.better)
    if (wrong) return setError(wrong)
    void save({ ...(tick ? { every_days: every } : { green, amber }), ...(each ? {} : { part: f.part, circles: f.circles, main: f.main }), suggested: false })
  }
  return (
    <details className="lgt-more">
      <summary>Limits{each ? ' for every circle' : ' and circles'}: {limitWords(l)}{l.suggested && ' (suggested)'}</summary>
      <div className="lgt-form">
        {tick ? <label>Due again after (days)<input className="v4-input" type="number" min={1} max={400} value={f.every} onChange={e => set({ every: e.target.value })} /></label> : <>
          <label>{l.better === 'up' ? 'Green from' : 'Green up to'}{l.unit && ` (${l.unit})`}<input className="v4-input" type="number" step="any" value={f.green} onChange={e => set({ green: e.target.value })} /></label>
          <label>{l.better === 'up' ? 'Amber from' : 'Amber up to'}{l.unit && ` (${l.unit})`}<input className="v4-input" type="number" step="any" value={f.amber} onChange={e => set({ amber: e.target.value })} /></label>
        </>}
        {!each && <>
          <label>Part<select className="v4-input" value={f.part} onChange={e => set({ part: e.target.value as Part })}>{PARTS.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}</select></label>
          <CircleTicks circles={circles} value={f.circles} onChange={c => set({ circles: c })} />
          <label className="lgt-tick lgt-wide"><input type="checkbox" checked={f.main} onChange={e => set({ main: e.target.checked })} /> A main one: it decides the colour of its part</label>
        </>}
        <div className="lgt-wide lgt-actions">
          <Button size="sm" disabled={state === 'busy'} onClick={submit}>{state === 'busy' ? 'Saving…' : l.suggested ? 'Keep these limits' : 'Save'}</Button>
          {!each && <Button size="sm" variant="quiet" disabled={state === 'busy'} onClick={() => void save({ is_on: !l.is_on })}>{l.is_on ? 'Take it off the board' : 'Put it back on the board'}</Button>}
          {state === 'saved' && <span className="v4-hint" role="status">Saved</span>}
        </div>
        {error && <p className="lgt-error lgt-wide" role="alert">{error}</p>}
        {admin && l.admin_only && <p className="v4-hint lgt-wide">Only admins see this one.</p>}
      </div>
    </details>
  )
}

export function CircleTicks({ circles, value, onChange }: { circles: CircleRow[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="lgt-wide lgt-ticks"><legend>Circles</legend>
      {circles.map(c => <label key={c.slug} className="lgt-tick"><input type="checkbox" checked={value.includes(c.slug)} onChange={e => onChange(e.target.checked ? [...value, c.slug] : value.filter(x => x !== c.slug))} /><CircleSeal slug={c.slug} size={16} />{c.name}</label>)}
    </fieldset>
  )
}
