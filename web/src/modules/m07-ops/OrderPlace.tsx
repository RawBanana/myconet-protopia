'use client'

import BackLayer from '@/core/components/BackLayer'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button, Icon } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate } from '@/core/lib/format'
import { headParts, placeWords, stepName, type BoardOrder, type Place, type PlaceKind, type Question, type Spot, type Where } from './lib/order'
import { savePlace, type Placing } from './lib/order-data'
import './task-window.css'
import './order.css'

/** What can be moved: a card, and the project it's in */
export interface Target { kind: PlaceKind; id: string; title: string; project?: { id: string; title: string } | null }

const TAG: Record<Where, string> = { first: 'First', step: 'Moved', order: 'Looked at', last: 'Can wait' }

/** On a card someone moved: where, why, who. For the team also the way to change it, which any card has */
export function PlaceTag({ spot, title, onOpen }: { spot: Spot; title: string; /** Only for those who may change it */ onOpen?: () => void }) {
  const p = spot.by && spot.by.place !== 'order' ? spot.by : null
  if (!p) return onOpen ? (
    <button type="button" className="opo-move no-min-height" onClick={onOpen} title="Change its place in the order" aria-label={`Change the place of ${title} in the order`}><Icon name="up" size={16} /><span>Change its place</span></button>
  ) : null
  const words = placeWords(p, fmtDate(p.at, 'day'))
  const inside = <><Icon name={p.agreed ? 'handshake' : 'flag'} size={14} /><span><b>{TAG[p.place]}{p.kind === 'project' ? ' with its project' : ''}</b> {words}</span></>
  return onOpen
    ? <button type="button" className="opo-tag no-min-height" onClick={onOpen} title={words} aria-label={`${title}: ${TAG[p.place]}. ${words}. Change it`}>{inside}</button>
    : <div className="opo-tag" title={words}>{inside}</div>
}

const useSave = () => {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(p: Placing) {
    setBusy(true); setError('')
    const problem = await savePlace(createClient(), p)
    setBusy(false)
    if (problem) { setError(problem); return false }
    router.refresh()
    return true
  }
  return { busy, error, save }
}

type Pick = Where | 'own' | 'lift'

/** Where a task or its whole project goes, and why. It stays until someone changes it here */
export function PlaceDialog({ target, order, why = '', onClose, onSaved }: { target: Target; order: BoardOrder; /** A reason to start from */ why?: string; onClose: () => void; onSaved?: () => void }) {
  const [whole, setWhole] = useState(target.kind === 'project')
  const what = whole && target.project ? { kind: 'project' as const, ...target.project } : target
  const said = (kind: PlaceKind, id: string): Place | undefined => order.places.find(p => p.kind === kind && p.ref === id)
  const current = said(what.kind, what.id)
  const steps = order.steps.filter(s => s.state !== 'done' && s.state !== 'parked')
  const now = (steps.find(s => s.state === 'now') ?? steps[0])?.id ?? ''
  const own = what.kind === 'project' && !order.steps.some(s => s.project === what.id)
  const startAt = (p?: Place): Pick => (p ? (p.place === 'step' && !p.step ? 'step' : p.place) : 'lift')
  const [pick, setPick] = useState<Pick>(() => startAt(said(target.kind, target.id)))
  const [step, setStep] = useState(() => said(target.kind, target.id)?.step ?? now)
  const [reason, setReason] = useState(() => said(target.kind, target.id)?.reason ?? why)
  const [agreed, setAgreed] = useState(() => said(target.kind, target.id)?.agreed ?? false)
  const { busy, error, save } = useSave()
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  function choose(all: boolean) {
    const p = all && target.project ? said('project', target.project.id) : said(target.kind, target.id)
    setWhole(all); setPick(startAt(p)); setStep(p?.step ?? now); setReason(p?.reason ?? why); setAgreed(p?.agreed ?? false)
  }
  const needsWhy = pick !== 'lift' && pick !== 'own'
  const same = pick === 'lift' ? !current : false
  const options: { key: Pick; label: string; hint: string }[] = [
    { key: 'lift', label: 'Where the order puts it', hint: what.kind === 'project' ? 'With the step it belongs to, or after the order' : 'With its project’s step' },
    { key: 'first', label: 'First', hint: 'Before what we do now' },
    ...(steps.length ? [{ key: 'step' as const, label: 'With a step', hint: 'As if it were part of it' }] : []),
    ...(own ? [
      { key: 'own' as const, label: 'A step of its own', hint: 'It joins the order of events, after the step you choose' },
      { key: 'order' as const, label: 'Not part of the order', hint: 'It stays after the steps, and isn’t asked about again' },
    ] : []),
    { key: 'last', label: 'After everything else', hint: 'It can wait' },
  ]

  return (
    <div className="pm-back" onClick={onClose}><BackLayer onBack={onClose} />
      <div role="dialog" aria-modal="true" aria-label={`Place of ${what.title}`} className="pm-dialog opo-dialog" onClick={e => e.stopPropagation()}>
        <div className="pm-head">
          <div className="pj5-label">Its place in the order</div>
          <button type="button" onClick={onClose} aria-label="Close" className="tm5-close"><Icon name="x" size={20} /></button>
        </div>
        <div className="pm-body">
          <h2 className="opo-title">{what.title}</h2>
          {target.project && target.kind !== 'project' && (
            <span className="v4-seg opo-what" role="group" aria-label="What moves">
              <button type="button" aria-pressed={!whole} className={whole ? '' : 'on'} onClick={() => choose(false)}>Only this task</button>
              <button type="button" aria-pressed={whole} className={whole ? 'on' : ''} onClick={() => choose(true)}>Its whole project</button>
            </span>
          )}
          {current && <p className="opo-now">Now: {TAG[current.place].toLowerCase()}. {placeWords(current, fmtDate(current.at, 'day'))}. Saving replaces this.</p>}
          <div role="radiogroup" aria-label="Where it goes" className="opo-options">
            {options.map(o => (
              <label key={o.key} className={pick === o.key ? 'on' : ''}>
                <input type="radio" name="opo-place" checked={pick === o.key} onChange={() => setPick(o.key)} />
                <span><b>{o.label}</b><small>{o.hint}</small></span>
              </label>
            ))}
          </div>
          {(pick === 'step' || pick === 'own') && (
            <select className="v4-input pj5-field" value={step} onChange={e => setStep(e.target.value)} aria-label={pick === 'own' ? 'After which step' : 'Which step'}>
              {steps.map(s => { const [state, title] = headParts(stepName(s)); return <option key={s.id} value={s.id}>{state}{title}</option> })}
            </select>
          )}
          {needsWhy && <>
            <div className="pm-field">
              <label className="pm-label" htmlFor="opo-why">Why</label>
              <input id="opo-why" className="v4-input pj5-field" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} placeholder="Everyone on the board can read this" />
            </div>
            <label className="opo-agreed"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} /> We agreed this together</label>
          </>}
        </div>
        {error && <div className="pj5-error tm5-error" role="alert">{error}</div>}
        <div className="pm-foot">
          <Link href="/order" className="opo-link">Order of events</Link>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={onClose} className="v4-btn v4-btn--secondary v4-btn--sm">Cancel</button>
            <button type="button" disabled={busy || same || (needsWhy && !reason.trim())} className="v4-btn v4-btn--primary v4-btn--sm"
              onClick={async () => { if (await save({ kind: what.kind, id: what.id, place: pick === 'lift' ? null : pick, step: pick === 'step' || pick === 'own' ? step : null, reason: needsWhy ? reason.trim() : undefined, agreed: needsWhy && agreed })) { onSaved?.(); onClose() } }}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

const quoted = (s: { title: string | null; state: string }) => `It belongs with “${s.title ?? s.state}”`
const upper = (s: string) => s[0].toUpperCase() + s.slice(1)

/** What the order can't settle by itself, one at a time. An answer moves the cards at once and is kept as someone's decision */
export function OrderQuestions({ list, order, onOpenTask, onPlace }: { list: Question[]; order: BoardOrder; onOpenTask: (q: Question) => void; onPlace: (t: Target, why: string) => void }) {
  const [skipped, setSkipped] = useState<string[]>([])
  const [last, setLast] = useState<{ q: Question; said: string } | null>(null)
  const { busy, error, save } = useSave()
  const key = (q: Question) => `${q.kind}:${q.id}`
  const left = list.filter(q => !skipped.includes(key(q)) && (!last || key(last.q) !== key(q)))
  const q = left[0]
  async function answer(said: string, place: Where | null, step: string | null, reason: string) {
    if (await save({ kind: q.kind, id: q.id, place, step, reason })) setLast({ q, said })
  }
  async function undo() {
    if (last && await save({ kind: last.q.kind, id: last.q.id, place: null })) setLast(null)
  }
  const near = order.steps.filter(s => s.state === 'now' || s.state === 'next')
  return (
    <section className="opo-ask" aria-label="Questions about the order">
      {last && <p className="opo-done" role="status"><Icon name="check" size={16} /><span>“{last.q.title}”: {last.said}</span><button type="button" className="opo-link no-min-height" disabled={busy} onClick={undo}>Undo</button></p>}
      {q ? <>
        <p className="opo-q">{q.ask}</p>
        <div className="opo-answers">
          {q.why === 'soon' ? <>
            <Button size="sm" disabled={busy} onClick={() => answer('first', 'first', null, upper(q.because))}>Do it first</Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => answer('stays in its order', 'order', null, `It can wait for its turn, though ${q.because}`)}>Leave it in its order</Button>
          </> : <>
            {near.map(s => <Button key={s.id} size="sm" variant="secondary" disabled={busy} onClick={() => answer(`it now belongs with “${s.title ?? s.state}”`, 'step', s.id, 'Answered: it helps this step')}>{quoted(s)}</Button>)}
            {q.why === 'project' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => answer('not part of the order', 'order', null, 'Answered: not part of the order')}>Not part of the order</Button>}
            {q.why === 'task' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => answer('after everything else', 'last', null, 'Answered: it can wait')}>It can wait</Button>}
            {q.why === 'gone' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => answer('back where the order puts it', null, null, '')}>Where the order puts it</Button>}
          </>}
          <Button size="sm" variant="quiet" disabled={busy} onClick={() => onPlace({ kind: q.kind, id: q.id, title: q.title }, q.why === 'soon' ? upper(q.because) : '')}>Somewhere else</Button>
          {q.kind !== 'project' && <Button size="sm" variant="quiet" onClick={() => onOpenTask(q)}>{q.why === 'soon' ? 'Change the task' : 'Open the task'}</Button>}
          <Button size="sm" variant="quiet" onClick={() => setSkipped(s => [...s, key(q)])}>Not now</Button>
        </div>
      </> : <p className="opo-q">{list.length > (last ? 1 : 0) ? 'That’s all for now. What you skipped comes back next time.' : 'No more questions. Everything has its place.'}</p>}
      {error && <p className="opo-error" role="alert">{error}</p>}
    </section>
  )
}
