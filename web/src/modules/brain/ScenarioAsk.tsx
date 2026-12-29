'use client'

import { useState } from 'react'
import { Button } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { dropExtra, finishing, first, leadIn, type Changes, type Plan } from './scenario'
import { loads, offered } from './who'

export type Question = 'leave' | 'come' | 'first' | 'done'
const ASK: { key: Question; title: string; text: string; pick: string }[] = [
  { key: 'leave', title: 'Someone leaves', text: 'See what stops without them, and who could take it.', pick: 'Who leaves?' },
  { key: 'come', title: 'Someone arrives', text: 'See what they could take off our hands.', pick: 'Who arrives?' },
  { key: 'first', title: 'Something else goes first', text: 'See what we’d do now, and what has to wait.', pick: 'What goes first?' },
  { key: 'done', title: 'Something gets finished', text: 'See what comes next, and whether we’re ready for it.', pick: 'What gets finished?' },
]
const NEW = 'new'
const cut = (s: string) => (s.length > 45 ? `${s.slice(0, 44).trimEnd()}…` : s)

/** A scenario starts with a question, never with an empty form: choose one, choose who or what, and see what it does */
export default function ScenarioAsk({ plan, played, c, busy, go, label, onStart }: { plan: Plan; /** The plan with the changes already made */ played: Plan; c: Changes; busy: boolean; go: string; label: string; onStart: (c: Changes, name: string) => void }) {
  const [q, setQ] = useState<Question | null>(null)
  const [who, setWho] = useState('')
  const [fresh, setFresh] = useState({ name: '', circle: '' })
  const w = played.world, here = new Set(w.here)
  const name = (id: string) => w.people.find(p => p.id === id)?.name ?? ''
  const step = (id: string) => plan.steps.find(s => s.id === id)
  const path = played.steps.filter(s => s.layer === 'path' && s.state !== 'done' && s.state !== 'parked')

  // Who has most to do is who would be missed most, so they come first
  const load = q === 'leave' ? loads([...new Set([...w.here, ...w.remote])], offered(w.people), played.steps, played.work, leadIn(played)) : []
  const has = (n: number) => (n ? `, has ${n} to do` : '')
  const soon = w.arrivals.filter(a => a.id && !here.has(a.id) && !c.away.includes(a.id))
  const others = offered(w.people).filter(p => !here.has(p.id) && !soon.some(a => a.id === p.id))
  const ready = q === 'come' && who === NEW ? !!fresh.name.trim() : !!who

  function start() {
    if (!q || !ready) return
    if (q === 'leave') {
      // Someone made up, or only supposed to be here, is simply taken out again
      const next = c.extra.some(e => e.id === who) ? dropExtra(c, who) : { ...c, here: c.here.filter(x => x !== who), away: [...new Set([...c.away, who])] }
      onStart(next, `${name(who)} leaves`)
    } else if (q === 'come' && who === NEW) {
      const n = fresh.name.trim().slice(0, 60)
      onStart({ ...c, extra: [...c.extra, { id: `x-${crypto.randomUUID()}`, name: n, circle: fresh.circle || null }] }, `${n} arrives`)
    } else if (q === 'come') {
      onStart({ ...c, away: c.away.filter(x => x !== who), here: plan.world.here.includes(who) ? c.here : [...new Set([...c.here, who])] }, `${name(who)} arrives`)
    } else if (q === 'first') onStart({ ...c, order: first(played.steps, who) }, `“${cut(step(who)?.title ?? '')}” goes first`)
    else onStart({ ...c, done: [...new Set([...c.done, ...finishing(played.steps.find(s => s.id === who)!)])] }, `“${cut(step(who)?.title ?? '')}” is finished`)
    setQ(null); setWho(''); setFresh({ name: '', circle: '' })
  }

  const ask = ASK.find(a => a.key === q)
  return (
    <div className="brs-ask">
      <div className="brs-choices" role="group" aria-label={label}>
        {ASK.map(a => <button key={a.key} type="button" className={`brs-choice${q === a.key ? ' is-on' : ''}`} aria-pressed={q === a.key} disabled={busy} onClick={() => { setQ(q === a.key ? null : a.key); setWho('') }}><b>{a.title}</b><small>{a.text}</small></button>)}
      </div>
      {ask && (
        <form className="brs-ask__pick" key={ask.key} onSubmit={e => { e.preventDefault(); start() }}>
          <label><span>{ask.pick}</span>
            <select className="v4-input" autoFocus value={who} onChange={e => setWho(e.target.value)}>
              <option value="" disabled>Choose one</option>
              {q === 'leave' && load.map(l => <option key={l.id} value={l.id}>{l.name}{has(l.now + l.later)}</option>)}
              {q === 'come' && <>
                <option value={NEW}>Someone we don’t know yet</option>
                {soon.length > 0 && <optgroup label="Arriving in two weeks">{soon.map(a => <option key={a.id} value={a.id!}>{a.name}, {fmtDate(a.day)}</option>)}</optgroup>}
                {others.length > 0 && <optgroup label="Not here now">{others.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
              </>}
              {q === 'first' && path.filter(s => s.state !== 'now').map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
              {q === 'done' && path.filter(s => s.checks.some(k => !k.met)).map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </label>
          {q === 'come' && who === NEW && <>
            <label><span>What would they be?</span><input className="v4-input" autoFocus maxLength={60} placeholder="A farm lead" value={fresh.name} onChange={e => setFresh({ ...fresh, name: e.target.value })} /></label>
            <label><span>Which circle, if you know</span><select className="v4-input" value={fresh.circle} onChange={e => setFresh({ ...fresh, circle: e.target.value })}><option value="">Any circle</option>{plan.world.circles.map(t => <option key={t.key} value={t.key}>{t.name}</option>)}</select></label>
          </>}
          <Button type="submit" disabled={!ready || busy}>{busy ? 'One moment…' : go}</Button>
        </form>
      )}
    </div>
  )
}
