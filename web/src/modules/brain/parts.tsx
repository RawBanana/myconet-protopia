'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Icon, Result, Tag } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate } from '@/core/lib/format'
import { reach, STATE_LABEL, withUnit, type Check, type Measure, type PathCheck, type PathStep, type Signal, type StepState, type StepWork } from './lib'

// What the order of events (/order) and the living brain (/brain) share

export type Run = (key: string, work: () => PromiseLike<{ error: { message: string } | null }>) => Promise<void>

/** One change at a time; the page then follows the server */
export function useRun() {
  const router = useRouter()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const run: Run = async (key, work) => {
    setBusy(key); setError('')
    const { error: e } = await work()
    if (e) setError(e.message)
    else router.refresh()
    setBusy('')
  }
  return { busy, error, run }
}

const TONE: Partial<Record<StepState, 'good' | 'attention'>> = { done: 'good', running: 'good', holds: 'good', now: 'attention', slipping: 'attention' }

const YES: Record<string, string> = { task: 'Yes, add the task', duty: 'Yes, add the crew', step: 'Yes, add the step', note: 'Yes, keep it', link: 'We’re on it' }

/** One proposal: a yes makes the task, crew, step or note at once */
export function SignalCard({ signal: g, busy, run }: { signal: Signal; busy: string; run: Run }) {
  const decide = (yes: boolean) => void run(g.id, () => (createClient() as unknown as SupabaseClient).rpc('brain_decide', { p_id: g.id, p_yes: yes }))
  return (
    <article className="v4-card brn-signal">
      <b>{g.title}</b>
      {g.why && <p>{g.why}</p>}
      <div className="brn-actions">
        {g.action.kind === 'link' && <Button size="sm" href={g.action.href}>{g.action.label ?? 'Open'}</Button>}
        <Button size="sm" variant={g.action.kind === 'link' ? 'secondary' : 'primary'} disabled={!!busy} onClick={() => decide(true)}>{YES[g.action.kind]}</Button>
        <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => decide(false)}>No</Button>
      </div>
    </article>
  )
}

const MADE: Record<string, { href: string; label: string }> = {
  deliverables: { href: '/operations', label: 'Task added' },
  schedule_duties: { href: '/schedule', label: 'Added to the schedule' },
  brain_steps: { href: '/order', label: 'Step added' },
  brain_notes: { href: '/brain#knows', label: 'Kept' },
}

/** Everything that waits for a yes or a no, in the one place it's answered: the newest open, the rest a tap away, what the numbers set off, then what was answered lately with Undo */
export function Answers({ signals, answered, name, busy, run }: { signals: Signal[]; answered: Signal[]; name: (id: string | null) => string | undefined; busy: string; run: Run }) {
  const more = useRef<HTMLDetailsElement>(null)
  // Someone who came to answer (from Today or the bell) sees them all
  useEffect(() => {
    const open = () => { if (window.location.hash === '#answers' && more.current) more.current.open = true }
    open()
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [])
  // What someone or a talk suggested is a question, and what Today counts (ties_now); what a number set off comes after it
  const asks = signals.filter(g => g.source !== 'rule'), numbers = signals.filter(g => g.source === 'rule')
  const [first, ...rest] = asks
  return (
    <section id="answers" className="brn-answers">
      <div className="brn-head"><h2>Waiting for an answer</h2>{asks.length > 1 && <Tag>{asks.length}</Tag>}</div>
      {first ? <SignalCard signal={first} busy={busy} run={run} /> : <p className="v4-hint">Nothing needs an answer right now.</p>}
      {rest.length > 0 && (
        <details className="brn-more" ref={more}>
          <summary>{rest.length} more</summary>
          <div className="brn-signals">{rest.map(g => <SignalCard key={g.id} signal={g} busy={busy} run={run} />)}</div>
        </details>
      )}
      {numbers.length > 0 && (
        <details className="brn-more">
          <summary>{numbers.length} from the numbers</summary>
          <div className="brn-signals">{numbers.map(g => <SignalCard key={g.id} signal={g} busy={busy} run={run} />)}</div>
        </details>
      )}
      {answered.length > 0 && (
        <details className="brn-more">
          <summary>Answered lately</summary>
          {answered.map(g => (
            <div className="brn-line" key={g.id}>
              <span>{g.title}<small>{g.status === 'yes' ? 'Yes' : 'No'}{name(g.decided_by) ? `, ${name(g.decided_by)}` : ''}{g.decided_at ? `, ${fmtDate(g.decided_at)}` : ''}
                {g.made_table && MADE[g.made_table] && <> · <Link href={MADE[g.made_table].href}>{MADE[g.made_table].label}</Link></>}</small></span>
              <Button size="sm" variant="quiet" disabled={!!busy} aria-label={`Undo the answer to “${g.title}”`} onClick={() => void run(g.id, () => (createClient() as unknown as SupabaseClient).rpc('brain_undo', { p_id: g.id }))}>Undo</Button>
            </div>
          ))}
        </details>
      )}
    </section>
  )
}

/** One step. Now and next are open; the others say one line and open on request */
export function StepCard({ step: s, mark, work, lead, values, busy, onTick, onEdit, onMove, first, last }: {
  step: PathStep; mark: number | 'goal' | 'base'; work?: StepWork; lead?: string; values: Map<string, Measure>; busy: string
  onTick: (c: Check) => void; onEdit: () => void; onMove: (by: number) => void; first: boolean; last: boolean
}) {
  const who = lead ?? work?.lead
  const full = s.state === 'now' || s.state === 'next' || s.state === 'running'
  const tone = TONE[s.state]
  const list = (kind: 'do' | 'result') => s.checks.filter(c => c.kind === kind)
  const more = (
    <div className="brn-parts">
      {list('do').length > 0 && <div className="brn-part"><b>{s.layer === 'base' ? 'What has to hold' : 'To get it going'}</b><Checks list={list('do')} values={values} busy={busy} onTick={onTick} /></div>}
      {!s.checks.length && <p className="v4-hint">Nothing to check yet. Edit this step and say what has to be true.</p>}
      {list('result').length > 0 && <div className="brn-part"><b>How we’ll know it worked</b><Checks list={list('result')} values={values} busy={busy} onTick={onTick} /></div>}
      {work && (
        <div className="brn-part brn-part--work">
          <b>The work: {work.total ? `${work.done} of ${work.total} done` : 'no tasks yet'}{work.until ? `, by ${fmtDate(work.until)}` : ''}</b>
          {work.next.length > 0 && <ul className="brn-tasks">{work.next.map(t => <li key={t.id}><Link href={t.href} prefetch={false}>{t.title}</Link><small>{t.who ?? 'Nobody yet'}</small></li>)}</ul>}
          <Link className="brn-link" href={`/operations/projects/${s.initiative_id}`}>Open “{work.title}” in Operations</Link>
        </div>
      )}
    </div>
  )
  return (
    <li id={`step-${s.id}`} className={`brn-step brn-step--${s.state}`}>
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
        {full && s.unlocks && <p className="brn-unlocks"><Icon name="right" size={16} /> <span>Unlocks: {s.unlocks}</span></p>}
        {full ? more : <details><summary>{s.checks.length ? `${s.checks.length - s.left} of ${s.checks.length} true` : 'What it needs'}{work?.total ? `, ${work.done} of ${work.total} tasks done` : ''}</summary>{more}</details>}
        {!full && s.unlocks && <p className="brn-unlocks"><Icon name="right" size={16} /> <span>Unlocks: {s.unlocks}</span></p>}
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
