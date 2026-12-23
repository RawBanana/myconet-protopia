'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Chip, ChipRow, EmptyState, Icon, PageHeader, Result, Tag } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate, plural } from '@/core/lib/format'
import {
  change, KIND_LABEL, KINDS_LABEL, reach, SORTED_KINDS, STATE_LABEL, withUnit,
  type Check, type Measure, type Note, type PathCheck, type PathStep, type StepState, type StepWork, type Rule, type Signal, type SortedKind,
} from './lib'
import StepModal from './StepModal'
import { Decided } from './SessionClient'
import type { Chosen, Session } from './session'
import './brain.css'

const db = () => createClient() as unknown as SupabaseClient
type Named = { id: string; name: string }
export interface Dated { id: string; title: string; status: string; starts_on: string; ends_on: string | null }

const TONE: Partial<Record<StepState, 'good' | 'attention'>> = { done: 'good', running: 'good', holds: 'good', now: 'attention', slipping: 'attention' }

const MADE: Record<string, { href: string; label: string }> = {
  deliverables: { href: '/operations', label: 'Task added' },
  schedule_duties: { href: '/schedule', label: 'Added to the schedule' },
  brain_steps: { href: '#path', label: 'Step added' },
  brain_notes: { href: '#knows', label: 'Kept' },
}
const YES: Record<string, string> = { task: 'Yes, add the task', duty: 'Yes, add the crew', step: 'Yes, add the step', note: 'Yes, keep it', link: 'We’re on it' }

/** Rows come from the server and follow it live (LiveRefresh), so nothing here copies them into state */
export default function BrainClient({ admin, people, projects, steps, work, dates, measures, signals, answered, notes, rules, sessions, chosen }: {
  admin: boolean; people: Named[]; projects: { id: string; title: string }[]; steps: PathStep[]; work: Record<string, StepWork>; dates: Dated[]; measures: Measure[]
  signals: Signal[]; answered: Signal[]; notes: Note[]; rules: Rule[]; sessions: Session[]; chosen: Chosen[]
}) {
  const router = useRouter()
  const [edit, setEdit] = useState<PathStep | 'new' | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const order = steps.filter(s => s.layer !== 'base')
  const base = steps.filter(s => s.layer === 'base')
  const values = new Map(measures.map(m => [m.key, m]))
  const name = (id: string | null) => people.find(p => p.id === id)?.name

  async function run(key: string, work: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(key); setError('')
    const { error: e } = await work()
    if (e) setError(e.message)
    else router.refresh()
    setBusy('')
  }
  const tick = (c: Check) => run(c.id, () => db().from('brain_checks').update({ done_at: c.done_at ? null : new Date().toISOString() }).eq('id', c.id))
  function move(list: PathStep[], i: number, by: number) {
    const ids = list.map(s => s.id)
    ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
    void run('order', () => db().rpc('brain_order', { p_ids: ids }))
  }

  return (
    <div className="v4-page brn">
      <PageHeader title="Living brain"
        subtitle="What we do now, what comes next, and what each step makes possible. Only the team sees this page."
        actions={<><Button href="/brain/session">{sessions[0] && !sessions[0].ended_at ? 'Join the session' : 'Decide together'}</Button><Button variant="secondary" disabled={busy === 'think'} onClick={() => void run('think', () => db().rpc('brain_think_now'))}>{busy === 'think' ? 'Looking…' : 'Look again now'}</Button></>} />
      {error && <p className="brn-error" role="alert">{error}</p>}

      <div className="brn-cols">
        <div className="brn-main">
          <section id="path">
            <div className="brn-head"><h2>The order of events</h2><Button size="sm" variant="secondary" icon="plus" onClick={() => setEdit('new')}>Add a step</Button></div>
            {!steps.length && <EmptyState title="No steps yet" text="Add the first thing that has to be true, then what it makes possible." />}
            <ol className="brn-path">
              {order.map((s, i) => (
                <StepCard key={s.id} step={s} mark={s.layer === 'goal' ? 'goal' : i + 1} work={s.initiative_id ? work[s.initiative_id] : undefined} lead={name(s.lead_id)} values={values} busy={busy} onTick={tick}
                  onEdit={() => setEdit(s)} onMove={by => move(order, i, by)} first={i === 0} last={i === order.length - 1 || order[i + 1].layer !== s.layer} />
              ))}
            </ol>
          </section>
          {base.length > 0 && (
            <section>
              <div className="brn-head"><h2>Underneath, every day</h2></div>
              <p className="v4-hint">These carry everything above. They’re never finished, so they’re watched all the time.</p>
              <ol className="brn-path">
                {base.map((s, i) => (
                  <StepCard key={s.id} step={s} mark="base" work={s.initiative_id ? work[s.initiative_id] : undefined} lead={name(s.lead_id)} values={values} busy={busy} onTick={tick}
                    onEdit={() => setEdit(s)} onMove={by => move(base, i, by)} first={i === 0} last={i === base.length - 1} />
                ))}
              </ol>
            </section>
          )}
        </div>

        <div className="brn-side">
          <Tell />
          <section>
            <div className="brn-head"><h2>What it noticed</h2></div>
            {!signals.length && <p className="v4-hint">Nothing needs an answer right now.</p>}
            <div className="brn-signals">
              {signals.map(g => (
                <article className="v4-card brn-signal" key={g.id}>
                  <b>{g.title}</b>
                  {g.why && <p>{g.why}</p>}
                  <div className="brn-actions">
                    {g.action.kind === 'link' && <Button size="sm" href={g.action.href}>{g.action.label ?? 'Open'}</Button>}
                    <Button size="sm" variant={g.action.kind === 'link' ? 'secondary' : 'primary'} disabled={!!busy} onClick={() => void run(g.id, () => db().rpc('brain_decide', { p_id: g.id, p_yes: true }))}>{YES[g.action.kind]}</Button>
                    <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => void run(g.id, () => db().rpc('brain_decide', { p_id: g.id, p_yes: false }))}>No</Button>
                  </div>
                </article>
              ))}
            </div>
            {answered.length > 0 && (
              <details className="brn-more">
                <summary>Answered lately</summary>
                {answered.map(g => (
                  <div className="brn-line" key={g.id}>
                    <span>{g.title}<small>{g.status === 'yes' ? 'Yes' : 'No'}{name(g.decided_by) ? `, ${name(g.decided_by)}` : ''}{g.decided_at ? `, ${fmtDate(g.decided_at)}` : ''}
                      {g.made_table && MADE[g.made_table] && <> · <Link href={MADE[g.made_table].href}>{MADE[g.made_table].label}</Link></>}</small></span>
                    <Button size="sm" variant="quiet" disabled={!!busy} aria-label={`Undo the answer to “${g.title}”`} onClick={() => void run(g.id, () => db().rpc('brain_undo', { p_id: g.id }))}>Undo</Button>
                  </div>
                ))}
              </details>
            )}
          </section>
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
          {dates.length > 0 && (
            <section>
              <div className="brn-head"><h2>On the timeline</h2><Link className="brn-link" href="/calendar/year">The year</Link></div>
              <div className="v4-card brn-numbers brn-dates">
                {dates.map(d => <Link key={d.id} href="/calendar/year"><span>{d.title}{d.status === 'held' && <small>Dates held, not confirmed</small>}</span><b>{fmtDate(d.starts_on)}</b></Link>)}
              </div>
            </section>
          )}
          <Numbers measures={measures} rules={rules} admin={admin} busy={busy} run={run} />
        </div>
      </div>

      <Knows notes={notes} busy={busy} run={run} />
      {edit && <StepModal step={edit === 'new' ? null : edit} last={Math.max(0, ...steps.map(s => s.sort))} measures={measures} people={people} projects={projects} onClose={() => setEdit(null)} />}
    </div>
  )
}

/** One step. Now and next are open; the others say one line and open on request */
function StepCard({ step: s, mark, work, lead, values, busy, onTick, onEdit, onMove, first, last }: {
  step: PathStep; mark: number | 'goal' | 'base'; work?: StepWork; lead?: string; values: Map<string, Measure>; busy: string
  onTick: (c: Check) => void; onEdit: () => void; onMove: (by: number) => void; first: boolean; last: boolean
}) {
  const who = lead ?? work?.lead
  const full = s.state === 'now' || s.state === 'next' || s.state === 'running'
  const tone = TONE[s.state]
  const list = (kind: 'do' | 'result') => s.checks.filter(c => c.kind === kind)
  const more = (
    <>
      {list('do').length > 0 && <div className="brn-part"><b>{s.layer === 'base' ? 'What has to hold' : 'To get it going'}</b><Checks list={list('do')} values={values} busy={busy} onTick={onTick} /></div>}
      {!s.checks.length && <p className="v4-hint">Nothing to check yet. Edit this step and say what has to be true.</p>}
      {work && (
        <div className="brn-part">
          <b>The work: {work.total ? `${work.done} of ${work.total} done` : 'no tasks yet'}{work.until ? `, by ${fmtDate(work.until)}` : ''}</b>
          {work.next.length > 0 && <ul className="brn-tasks">{work.next.map(t => <li key={t.id}><span>{t.title}</span><small>{t.who ?? 'Nobody yet'}</small></li>)}</ul>}
          <Link className="brn-link" href={`/operations/projects/${s.initiative_id}`}>Open “{work.title}” in Operations</Link>
        </div>
      )}
      {list('result').length > 0 && <div className="brn-part"><b>How we’ll know it worked</b><Checks list={list('result')} values={values} busy={busy} onTick={onTick} /></div>}
    </>
  )
  return (
    <li className={`brn-step brn-step--${s.state}`}>
      <span className="brn-dot" aria-hidden>{s.state === 'done' || s.state === 'running' || s.state === 'holds' ? <Icon name="check" size={16} /> : mark === 'goal' ? <Icon name="star" size={16} /> : mark === 'base' ? '!' : mark}</span>
      <div className="v4-card brn-step__card">
        <div className="brn-step__top">
          <h3>{s.title}</h3>
          <span className="brn-step__tools">
            <button type="button" aria-label={`Move “${s.title}” earlier`} disabled={first || !!busy} onClick={() => onMove(-1)}><Icon name="left" size={16} /></button>
            <button type="button" aria-label={`Move “${s.title}” later`} disabled={last || !!busy} onClick={() => onMove(1)}><Icon name="right" size={16} /></button>
            <Button size="sm" variant="quiet" aria-label={`Edit “${s.title}”`} onClick={onEdit}>Edit</Button>
          </span>
        </div>
        <div className="brn-tags">
          {tone ? <Result tone={tone} icon={tone === 'attention' ? null : undefined}>{STATE_LABEL[s.state]}</Result> : <Tag>{mark === 'goal' ? 'Where it leads' : STATE_LABEL[s.state]}</Tag>}
          {s.effort && <Tag icon="clock">{s.effort}</Tag>}
          {who ? <Tag icon="users">{who}</Tag> : full && <Button size="sm" variant="secondary" onClick={onEdit}>Choose who leads it</Button>}
        </div>
        {s.why && <p>{s.why}</p>}
        {full ? more : <details><summary>{s.checks.length ? `${s.checks.length - s.left} of ${s.checks.length} true` : 'What it needs'}{work?.total ? `, ${work.done} of ${work.total} tasks done` : ''}</summary>{more}</details>}
        {s.unlocks && <p className="brn-unlocks"><Icon name="right" size={16} /> <span>Unlocks: {s.unlocks}</span></p>}
      </div>
    </li>
  )
}

function Checks({ list, values, busy, onTick }: { list: PathCheck[]; values: Map<string, Measure>; busy: string; onTick: (c: Check) => void }) {
  return (
    <ul className="brn-checks">
      {list.map(c => {
        const m = c.measure ? values.get(c.measure) : undefined
        const far = reach(c, values)
        // A yes or no in the database (open: 1) says enough with its circle
        const yesNo = c.op === '>=' && c.target === 1
        const words = <>{c.label}{c.measure && !yesNo && <small>{m?.value != null ? `${withUnit(m.value, m.unit)} now` : 'No number yet'}, {c.op === '>=' ? 'at least' : 'at most'} {withUnit(c.target ?? 0, m?.unit ?? '')} wanted</small>}
          {far != null && <span className="brn-bar" aria-hidden><i style={{ width: `${far}%` }} /></span>}</>
        return (
          <li key={c.id} className={c.met ? 'is-met' : undefined}>
            {c.measure
              ? <><span className="brn-box brn-box--auto" role="img" aria-label={c.met ? 'True' : 'Not yet'}>{c.met && <Icon name="check" size={16} />}</span><span>{m?.link ? <Link href={m.link}>{words}</Link> : words}</span></>
              : <label><input type="checkbox" checked={c.met} disabled={!!busy} onChange={() => onTick(c)} /><span>{words}</span></label>}
          </li>
        )
      })}
    </ul>
  )
}

function Tell() {
  const router = useRouter()
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'busy'>('idle')
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  async function send() {
    setState('busy'); setSaid(null)
    try {
      const res = await fetch('/api/brain/tell', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
      const r = await res.json() as { error?: string; sorted?: boolean; notes?: number; proposals?: number }
      if (!res.ok) throw new Error(r.error)
      setText('')
      const got = [r.notes && `${r.notes} to remember`, r.proposals && `${r.proposals} to answer`].filter(Boolean).join(', ')
      setSaid({ ok: true, text: !r.sorted ? 'Saved. It will be sorted tomorrow morning.' : got ? `Sorted: ${got}.` : 'Read. There was nothing new in it.' })
      router.refresh()
    } catch (e) { setSaid({ ok: false, text: e instanceof TypeError || !(e as Error).message ? 'That didn’t send. Your words are still here: try again.' : (e as Error).message }) }
    setState('idle')
  }
  return (
    <section className="v4-card brn-tell">
      <label htmlFor="brn-tell"><b>Tell it something</b><small>A decision, something that went wrong, an idea, notes from a talk. It sorts the rest. Leave out private things about people.</small></label>
      <textarea id="brn-tell" className="v4-input" rows={4} maxLength={12000} value={text} onChange={e => setText(e.target.value)} />
      <div className="brn-actions">
        <Button size="sm" disabled={state === 'busy' || !text.trim()} onClick={() => void send()}>{state === 'busy' ? 'Sorting…' : 'Tell it'}</Button>
        {said && <span className={said.ok ? 'v4-hint' : 'brn-error'} role="status">{said.text}</span>}
      </div>
    </section>
  )
}

type Run = (key: string, work: () => PromiseLike<{ error: { message: string } | null }>) => Promise<void>

function Numbers({ measures, rules, admin, busy, run }: { measures: Measure[]; rules: Rule[]; admin: boolean; busy: string; run: Run }) {
  const known = measures.filter(m => m.value != null)
  return (
    <section>
      <div className="brn-head"><h2>The numbers</h2></div>
      <div className="v4-card brn-numbers">
        {known.map(m => {
          const c = change(m)
          const body = <><span>{m.label}{c && <small className={c.good ? 'is-good' : 'is-bad'}>{c.text} on {fmtDate(m.before_day!)}</small>}</span><b>{withUnit(m.value!, m.unit)}</b></>
          return m.link ? <Link key={m.key} href={m.link} title={m.hint ?? undefined}>{body}</Link> : <div key={m.key} title={m.hint ?? undefined}>{body}</div>
        })}
      </div>
      {admin && rules.length > 0 && (
        <details className="brn-more">
          <summary>What it watches for</summary>
          <p className="v4-hint">It speaks up when a number crosses the line. Each “No” makes it wait longer before it asks again.</p>
          {rules.map(r => {
            const m = measures.find(x => x.key === r.measure)
            const quiet = r.quiet_until && r.quiet_until > new Date().toISOString() ? r.quiet_until : null
            return (
              <div className="brn-rule" key={r.key}>
                <label><input type="checkbox" checked={r.is_on} disabled={!!busy} onChange={() => void run(r.key, () => db().from('brain_rules').update({ is_on: !r.is_on }).eq('key', r.key))} /> {m?.label ?? r.measure}</label>
                <span>at
                  <input className="v4-input" type="number" aria-label={`${m?.label ?? r.measure}: the line`} defaultValue={r.threshold} disabled={!!busy}
                    onBlur={e => { const n = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(n) && n !== r.threshold) void run(r.key, () => db().from('brain_rules').update({ threshold: n }).eq('key', r.key)) }} />
                  {m?.unit} or {r.op === '>=' ? 'more' : 'less'}</span>
                <small>{r.said_yes} yes, {r.said_no} no{quiet ? `, quiet until ${fmtDate(quiet)}` : ''}</small>
              </div>
            )
          })}
        </details>
      )}
    </section>
  )
}

function Knows({ notes, busy, run }: { notes: Note[]; busy: string; run: Run }) {
  const router = useRouter()
  const [kind, setKind] = useState<SortedKind | 'all'>('all')
  const [open, setOpen] = useState<{ id: string; body: string; kind: SortedKind } | null>(null)
  const [all, setAll] = useState(false)
  const told = notes.filter(n => n.kind === 'told')
  const sorted = notes.filter(n => n.kind !== 'told')
  const list = kind === 'all' ? sorted : sorted.filter(n => n.kind === kind)
  const shown = all ? list : list.slice(0, 12)
  return (
    <section id="knows">
      <div className="brn-head"><h2>What it knows</h2></div>
      {told.map(n => (
        <div className="v4-card brn-told" key={n.id}>
          <p>{n.body.length > 240 ? `${n.body.slice(0, 240)}…` : n.body}</p>
          <div className="brn-actions">
            <Tag>Not sorted yet</Tag>
            <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => void run(n.id, async () => {
              const res = await fetch('/api/brain/tell', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: n.id }) })
              const r = await res.json().catch(() => ({})) as { error?: string; sorted?: boolean }
              return { error: res.ok && r.sorted ? null : { message: r.error ?? 'It couldn’t be sorted just now. It tries again tomorrow morning.' } }
            })}>{busy === n.id ? 'Sorting…' : 'Sort it now'}</Button>
          </div>
        </div>
      ))}
      <ChipRow>
        <Chip on={kind === 'all'} onClick={() => setKind('all')} count={sorted.length}>All</Chip>
        {SORTED_KINDS.filter(k => sorted.some(n => n.kind === k)).map(k => <Chip key={k} on={kind === k} onClick={() => setKind(k)} count={sorted.filter(n => n.kind === k).length}>{KINDS_LABEL[k]}</Chip>)}
      </ChipRow>
      {!sorted.length && <EmptyState title="It doesn’t know anything yet" text="Tell it something above." />}
      <div className="brn-notes">
        {shown.map(n => (
          <article className="v4-card brn-note" key={n.id}>
            {open?.id === n.id ? (
              <>
                <select className="v4-input" aria-label="Kind" value={open.kind} onChange={e => setOpen({ ...open, kind: e.target.value as SortedKind })}>{SORTED_KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
                <textarea className="v4-input" aria-label="Note" rows={4} maxLength={2000} value={open.body} onChange={e => setOpen({ ...open, body: e.target.value })} />
                <div className="brn-actions">
                  <Button size="sm" disabled={!!busy || !open.body.trim()} onClick={() => void run(n.id, () => db().from('brain_notes').update({ body: open.body.trim(), kind: open.kind }).eq('id', n.id)).then(() => { setOpen(null); router.refresh() })}>Save</Button>
                  <Button size="sm" variant="quiet" onClick={() => setOpen(null)}>Cancel</Button>
                  <Button size="sm" variant="danger" disabled={!!busy} onClick={() => void run(n.id, () => db().from('brain_notes').update({ status: 'dropped' }).eq('id', n.id)).then(() => setOpen(null))}>Forget</Button>
                </div>
              </>
            ) : (
              <>
                <div className="brn-note__top"><Tag>{KIND_LABEL[n.kind]}</Tag><Button size="sm" variant="quiet" aria-label={`Edit: ${n.body.slice(0, 60)}`} onClick={() => setOpen({ id: n.id, body: n.body, kind: n.kind as SortedKind })}>Edit</Button></div>
                <p>{n.body}</p>
                <small>{{ person: 'Told by the team', talk: 'From a conversation', meeting: 'From a meeting', brain: 'Learned by itself' }[n.source]}, {fmtDate(n.created_at)}</small>
              </>
            )}
          </article>
        ))}
      </div>
      {list.length > shown.length && <Button variant="secondary" size="sm" onClick={() => setAll(true)}>Show all {list.length}</Button>}
    </section>
  )
}
