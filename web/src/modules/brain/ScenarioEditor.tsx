'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, Icon, PageHeader, Result, Tag } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate, plural } from '@/core/lib/format'
import { STATE_LABEL, type Measure, type PathStep } from './lib'
import { Compare } from './ScenarioList'
import { dropExtra, ideas, keyOf, lines, moved, numbers, play, stuck, take, type Changes, type Idea, type Plan, type Scenario, type Stuck } from './scenario'
import { offered, type Work } from './who'
import './brain.css'

const db = () => createClient() as unknown as SupabaseClient
const NOBODY = 'nobody'
const SHOW = 5

/** Whose it is, as a word; a tap opens the list. Only the one being changed holds everybody's name */
function Who({ value, other, label, plan, onChange }: { value: string | null; other: string | null; label: string; plan: Plan; onChange: (id: string | null) => void }) {
  const [open, setOpen] = useState(false)
  const name = value ? plan.world.people.find(p => p.id === value)?.name ?? 'Someone who left' : other ?? 'Nobody yet'
  if (!open) return <button type="button" className="brs-who" aria-label={`${label}: ${name}. Change`} onClick={() => setOpen(true)}>{name}<Icon name="down" size={14} /></button>
  const here = new Set(plan.world.here)
  const group = (l: string, list: Plan['world']['people']) => list.length > 0 && <optgroup label={l}>{list.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
  return (
    <select className="v4-input brs-who__pick" aria-label={label} autoFocus value={value ?? NOBODY} onBlur={() => setOpen(false)} onChange={e => { onChange(e.target.value === NOBODY ? null : e.target.value); setOpen(false) }}>
      <option value={NOBODY}>{other ?? 'Nobody yet'}</option>
      {group('Here', offered(plan.world.people, value).filter(p => here.has(p.id)))}
      {group('Not here', offered(plan.world.people, value).filter(p => !here.has(p.id)))}
    </select>
  )
}

const STUCK: Record<Stuck['kind'], string> = { lead: 'Nobody leads it', nobody: 'Nobody has it', gone: 'Isn’t here' }

export default function ScenarioEditor({ scenario: s, plan, measures, today }: { scenario: Scenario; plan: Plan; measures: Measure[]; today: string }) {
  const router = useRouter()
  const [name, setName] = useState(s.name)
  const [c, setC] = useState<Changes>(s.changes)
  const [kept, setKept] = useState({ name: s.name, changes: s.changes, day: s.day })
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [sure, setSure] = useState<'plan' | 'delete' | null>(null)
  const [fresh, setFresh] = useState<{ name: string; circle: string } | null>(null)
  const day = plan.world.day
  const played = useMemo(() => play(plan, c, measures), [plan, c, measures])
  const held = useMemo(() => stuck(played), [played])
  const could = useMemo(() => ideas(played), [played])
  const changes = lines(plan, c)
  const real = changes.filter(l => l.real), only = changes.filter(l => !l.real)
  const day2 = day > today ? day : null
  const dirty = name.trim() !== kept.name || JSON.stringify(c) !== JSON.stringify(kept.changes) || day2 !== (kept.day && kept.day > today ? kept.day : null)
  const person = (id: string) => played.world.people.find(p => p.id === id)?.name ?? plan.world.people.find(p => p.id === id)?.name ?? ''
  const path = played.steps.filter(x => x.layer === 'path')

  async function save(): Promise<boolean> {
    if (!name.trim()) { setError('Give it a name first.'); return false }
    setSaving(true); setError('')
    const row = { name: name.trim(), changes: c, day: day2 }
    // The database leaves out a row you may not change without saying so
    const { data, error: e } = await db().from('brain_scenarios').update(row).eq('id', s.id).select('id')
    setSaving(false)
    if (e || !data?.length) { setError(e?.message ?? 'This scenario can’t be changed any more.'); return false }
    setKept(row)
    return true
  }
  // Trying out is play: it's kept by itself, a second after the last change
  useEffect(() => {
    if (!dirty || busy || !name.trim()) return
    const t = setTimeout(() => void save(), 1000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, busy, name, c, day2])
  async function makePlan() {
    if (dirty && !await save()) return setSure(null)
    setBusy(true)
    const { error: e } = await db().rpc('brain_scenario_apply', { p_id: s.id })
    if (e) { setBusy(false); setSure(null); setError(e.message) } else router.push('/order/scenarios')
  }
  async function remove() {
    setBusy(true)
    const { error: e } = await db().from('brain_scenarios').delete().eq('id', s.id)
    if (e) { setBusy(false); setSure(null); setError(e.message) } else router.push('/order/scenarios')
  }
  const another = (on: string) => router.replace(`/order/scenarios?s=${s.id}&on=${on}`, { scroll: false })

  const here = (id: string, on: boolean) => {
    if (c.extra.some(e => e.id === id)) return setC(dropExtra(c, id))
    const planned = plan.world.here.includes(id)
    setC({ ...c, here: on && !planned ? [...c.here.filter(x => x !== id), id] : c.here.filter(x => x !== id), away: !on && (planned || plan.world.remote.includes(id)) ? [...c.away.filter(x => x !== id), id] : c.away.filter(x => x !== id) })
  }
  const add = () => {
    if (!fresh?.name.trim()) return
    setC({ ...c, extra: [...c.extra, { id: `x-${crypto.randomUUID()}`, name: fresh.name.trim().slice(0, 60), circle: fresh.circle || null }] })
    setFresh(null)
  }

  function step(x: PathStep) {
    const was = plan.steps.find(y => y.id === x.id)!
    const work = x.initiative_id ? played.work[x.initiative_id] ?? [] : []
    const mine = new Map(held.filter(h => h.step.id === x.id).map(h => [h.key, h]))
    // What's stuck first: that's what there is to solve
    const list = [...work].sort((a, b) => Number(mine.has(keyOf(b))) - Number(mine.has(keyOf(a))))
    const row = (w: Work) => {
      const k = keyOf(w), h = mine.get(k)
      return (
        <li key={k} className={h ? 'is-stuck' : undefined}>
          <span>{w.title}{(h || w.parent) && <small>{[h && (h.kind === 'gone' ? `${person(h.who!)} isn’t here that day` : STUCK[h.kind]), w.parent && `Part of the task “${w.parent}”`].filter(Boolean).join(' · ')}</small>}</span>
          <Who value={w.ownerId ?? w.others[0] ?? null} other={w.ownerName} label={`Who does “${w.title}”`} plan={played} onChange={id => setC(y => ({ ...y, owners: { ...y.owners, [k]: id } }))} />
        </li>
      )
    }
    const lead = mine.get(`lead-${x.id}`)
    const undone = was.checks.filter(k => k.kind === 'do' && !k.met)
    const i = path.findIndex(p => p.id === x.id)
    return (
      <li key={x.id} className={`brn-step brn-step--${x.state} brn-step--who`}>
        <span className="brn-dot" aria-hidden>{x.layer === 'path' ? i + 1 : <Icon name="check" size={16} />}</span>
        <div className="v4-card brn-step__card">
          <div className="brn-step__top">
            <h3>{x.title}</h3>
            {x.layer === 'path' && <span className="brn-step__tools">
              <button type="button" aria-label={`Move “${x.title}” earlier`} disabled={i === 0} onClick={() => setC({ ...c, order: moved(played.steps, x.id, -1) })}><Icon name="left" size={16} /></button>
              <button type="button" aria-label={`Move “${x.title}” later`} disabled={i === path.length - 1} onClick={() => setC({ ...c, order: moved(played.steps, x.id, 1) })}><Icon name="right" size={16} /></button>
              <Button size="sm" variant="quiet" onClick={() => setC({ ...c, parked: { ...c.parked, [x.id]: !x.parked } })}>{x.parked ? 'Take it up' : 'Park'}</Button>
            </span>}
          </div>
          <div className="brn-tags">
            {x.state === 'now' ? <Result tone="attention" icon={null}>Now</Result> : <Tag>{STATE_LABEL[x.state]}</Tag>}
            {x.state !== was.state && <small>was {STATE_LABEL[was.state].toLowerCase()}</small>}
          </div>
          <div className={`brs-lead${lead ? ' is-stuck' : ''}`}><span>Led by{lead?.kind === 'gone' && <small>Isn’t here</small>}</span><Who value={played.lead[x.id] ?? null} other={null} label={`Who leads “${x.title}”`} plan={played} onChange={id => setC({ ...c, leads: { ...c.leads, [x.id]: id } })} /></div>
          {undone.length > 0 && <details><summary>Suppose something is done</summary><ul className="brn-checks">{undone.map(k => <li key={k.id}><label><input type="checkbox" checked={c.done.includes(k.id)} onChange={e => setC({ ...c, done: e.target.checked ? [...c.done, k.id] : c.done.filter(y => y !== k.id) })} /><span>{k.label}</span></label></li>)}</ul></details>}
          {list.length > 0 && <ul className="brn-tasks">{list.slice(0, SHOW).map(row)}</ul>}
          {list.length > SHOW && <details><summary>{list.length - SHOW} more</summary><ul className="brn-tasks">{list.slice(SHOW).map(row)}</ul></details>}
        </div>
      </li>
    )
  }

  const around = [...new Set([...plan.world.here, ...c.here, ...c.extra.map(e => e.id)])]
  const comes = offered(plan.world.people).filter(p => !around.includes(p.id))
  const say = (i: Idea) => (i.stuck.work ? <>{i.to.name} takes “{i.stuck.work.title}”</> : <>{i.to.name} leads “{i.stuck.step.title}”</>)
  const line = (l: (typeof changes)[number]) => <li key={l.key}><span>{l.text}</span><button type="button" className="brs-x" aria-label={`Take back: ${l.text}`} onClick={() => setC(l.undo(c))}><Icon name="x" size={14} /></button></li>
  return (
    <div className="v4-page brn">
      <PageHeader title="Scenario" back={{ href: '/order/scenarios', label: 'Scenarios' }} subtitle="Change anything here: the plan stays as it is until you make this the plan."
        actions={<><span className="v4-hint" role="status">{error ? 'Not saved' : dirty || saving ? 'Saving…' : 'Saved'}</span><Button disabled={busy || !real.length} onClick={() => setSure('plan')}>Make this the plan</Button></>} />
      {error && <p className="brn-error" role="alert">{error}</p>}
      <label className="brs-field brs-name">What if…<input className="v4-input" maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
      <section><Compare columns={[{ key: 'plan', name: 'The plan', n: numbers(plan) }, { key: 'this', name: 'This scenario', n: numbers(played) }]} /></section>

      <div className="brn-cols">
        <section>
          <div className="brn-head"><h2>{held.length ? `${plural(held.length, 'thing')} stuck` : 'Nothing is stuck'}</h2></div>
          <ol className="brn-path">{played.steps.filter(x => x.layer !== 'goal').map(step)}</ol>
        </section>
        <div className="brn-beside brs-side">
          {could.length > 0 && (
            <section>
              <div className="brn-head"><h2>Who could take it</h2>{could.length > 1 && <Button size="sm" variant="secondary" onClick={() => setC(could.reduce(take, c))}>Take all {could.length}</Button>}</div>
              <div className="v4-card brn-numbers">{could.slice(0, 6).map(i => <div key={i.key}><span>{say(i)}<small>{i.why}</small></span><Button size="sm" variant="secondary" aria-label={`Take: ${i.to.name}, ${i.stuck.work?.title ?? i.stuck.step.title}`} onClick={() => setC(take(c, i))}>Take</Button></div>)}</div>
            </section>
          )}
          <section>
            <div className="brn-head"><h2>Who is here</h2><label className="brn-who__day">Day <input type="date" className="v4-input" value={day} min={today} onChange={e => { if (e.target.value) another(e.target.value) }} /></label></div>
            <p className="v4-hint">Tap a name to try it without them.</p>
            <div className="brs-people">
              {around.map(id => { const on = played.world.here.includes(id); return <button key={id} type="button" className={`v4-chip${on ? ' v4-chip--on' : ''}`} aria-pressed={on} onClick={() => here(id, !on)}>{person(id) || c.extra.find(e => e.id === id)?.name}</button> })}
              <select className="v4-input" aria-label="Someone who comes" value="" onChange={e => { if (e.target.value) here(e.target.value, true) }}><option value="">Someone comes…</option>{comes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              {!fresh && <Button size="sm" variant="secondary" icon="plus" onClick={() => setFresh({ name: '', circle: '' })}>Someone new</Button>}
            </div>
            {fresh && (
              <form className="brs-new" onSubmit={e => { e.preventDefault(); add() }}>
                <input className="v4-input" autoFocus maxLength={60} aria-label="Who" placeholder="A farm lead" value={fresh.name} onChange={e => setFresh({ ...fresh, name: e.target.value })} />
                <select className="v4-input" aria-label="Circle" value={fresh.circle} onChange={e => setFresh({ ...fresh, circle: e.target.value })}><option value="">Any circle</option>{plan.world.circles.map(t => <option key={t.key} value={t.key}>{t.name}</option>)}</select>
                <Button size="sm" type="submit" disabled={!fresh.name.trim()}>Add</Button><Button size="sm" variant="quiet" onClick={() => setFresh(null)}>Cancel</Button>
              </form>
            )}
          </section>
          {changes.length > 0 && (
            <section>
              <div className="brn-head"><h2>What’s different</h2></div>
              {real.length > 0 && <ul className="brs-lines">{real.map(line)}</ul>}
              {only.length > 0 && <><p className="v4-hint">Only for trying out, never part of the plan:</p><ul className="brs-lines">{only.map(line)}</ul></>}
            </section>
          )}
          <section><Button size="sm" variant="quiet" onClick={() => setSure('delete')}>Delete this scenario</Button></section>
        </div>
      </div>

      {sure === 'plan' && (
        <ModalShell title="Make this the plan?" onClose={() => setSure(null)} maxWidth={520}>
          <p>{plural(real.length, 'change')} for everyone, in the order of events and on the task board{day2 ? `. You tried it for ${fmtDate(day)}; the plan changes today` : ''}. You can undo it under Scenarios.</p>
          <ul className="brs-lines brs-lines--sure">{real.map(l => <li key={l.key}><span>{l.text}</span></li>)}</ul>
          {only.length > 0 && <p className="v4-hint">{plural(only.length, 'thing')} you only supposed stay out, also what someone new would do.</p>}
          <div className="brn-actions"><Button disabled={busy} onClick={() => void makePlan()}>{busy ? 'One moment…' : 'Make it the plan'}</Button><Button variant="quiet" disabled={busy} onClick={() => setSure(null)}>Not yet</Button></div>
        </ModalShell>
      )}
      {sure === 'delete' && (
        <ModalShell title="Delete this scenario?" onClose={() => setSure(null)} maxWidth={420}>
          <p>The plan stays as it is. What you tried here is gone for good.</p>
          <div className="brn-actions"><Button variant="danger" disabled={busy} onClick={() => void remove()}>Delete</Button><Button variant="quiet" disabled={busy} onClick={() => setSure(null)}>Keep it</Button></div>
        </ModalShell>
      )}
    </div>
  )
}
