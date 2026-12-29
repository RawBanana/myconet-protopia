'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Chip, Icon, Result, Tag } from '@/core/components/v4'
import { ComboBox, type ComboOption } from '@/core/components/v4/ComboBox'
import { fmtDate, plural } from '@/core/lib/format'
import { STATE_LABEL, type PathStep } from './lib'
import { chosen, isOn, loads, offered, type Filter, type LeadOf, type Load, type Seen, type Work, type World } from './who'

/** The filter, kept in the address so it can be shared and survives going back. The day is read by the server: another day is another list of who's here */
export function useWho(first: Filter, today: string, day: string) {
  const router = useRouter()
  const [filter, setFilter] = useState(first)
  const address = (f: Filter, on: string) => {
    const u = new URL(window.location.href)
    const put = (k: string, v: string) => { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k) }
    put('who', f.picks.join(',')); put('here', f.here ? '1' : ''); put('on', on > today ? on : '')
    return `${u.pathname}${u.search.replace(/%3A/g, ':').replace(/%2C/g, ',')}`
  }
  const set = (f: Filter) => { setFilter(f); window.history.replaceState(window.history.state, '', address(f, day)) }
  const setDay = (on: string) => router.replace(address(filter, on), { scroll: false })
  return { filter, set, setDay }
}

const LABEL: Record<string, string> = { soon: 'Arriving in two weeks', nobody: 'With nobody yet' }

export default function WhoFilter({ me, world: w, today, filter, set, setDay }: { me: string; world: World; today: string; filter: Filter; set: (f: Filter) => void; setDay: (day: string) => void }) {
  const mine = `p:${me}`
  const toggle = (k: string) => set({ ...filter, picks: filter.picks.includes(k) ? filter.picks.filter(x => x !== k) : [...filter.picks, k] })
  const here = new Set(w.here)
  const person = (p: { id: string; name: string }, group: string): ComboOption => ({ value: `p:${p.id}`, label: p.name, group })
  const options: ComboOption[] = [
    ...w.types.map(t => ({ value: `t:${t.key}`, label: t.name, hint: String(t.people.length), group: 'Groups who are here' })),
    ...w.roles.map(r => ({ value: `r:${r.key}`, label: r.name, hint: r.people.length ? String(r.people.length) : 'nobody', group: 'Roles in the core team' })),
    ...w.circles.map(c => ({ value: `c:${c.key}`, label: c.name, group: 'Work of a circle' })),
    ...offered(w.people).filter(p => here.has(p.id)).map(p => person(p, 'People here')),
    ...offered(w.people).filter(p => !here.has(p.id)).map(p => person(p, 'Everyone else')),
  ].filter(o => !filter.picks.includes(o.value))
  const name = (k: string) => LABEL[k] ?? (k.startsWith('p:') ? w.people.find(p => p.id === k.slice(2))?.name : [...w.types.map(t => ({ ...t, key: `t:${t.key}` })), ...w.roles.map(t => ({ ...t, key: `r:${t.key}` })), ...w.circles.map(t => ({ ...t, key: `c:${t.key}` }))].find(t => t.key === k)?.name) ?? 'Someone who left'
  const extra = filter.picks.filter(k => k !== mine && k !== 'nobody' && k !== 'soon')
  return (
    <div className="brn-who" role="group" aria-label="Whose work to show">
      <Chip on={!isOn(filter)} onClick={() => set({ picks: [], here: false })}>Everything</Chip>
      <Chip on={filter.picks.includes(mine)} onClick={() => toggle(mine)}>Mine</Chip>
      <Chip on={filter.here} count={w.here.length} onClick={() => set({ ...filter, here: !filter.here })}>{w.day === today ? 'Here now' : `Here on ${fmtDate(w.day)}`}</Chip>
      {(w.arrivals.length > 0 || filter.picks.includes('soon')) && <Chip on={filter.picks.includes('soon')} count={w.arrivals.length} onClick={() => toggle('soon')}>{LABEL.soon}</Chip>}
      <Chip on={filter.picks.includes('nobody')} onClick={() => toggle('nobody')}>{LABEL.nobody}</Chip>
      {extra.map(k => <button key={k} type="button" className="v4-chip v4-chip--on" aria-label={`Take away ${name(k)}`} onClick={() => toggle(k)}>{name(k)}<Icon name="x" size={14} /></button>)}
      <ComboBox className="brn-who__add" options={options} value="" onChange={toggle} label="Add a person, role or group" searchLabel="Name, role, circle or group" />
      {filter.here && <label className="brn-who__day">Day <input type="date" className="v4-input" value={w.day} min={today} onChange={e => { if (e.target.value) setDay(e.target.value) }} /></label>}
    </div>
  )
}

export const whose = (x: Work, w: World) => [x.ownerId, ...x.others].flatMap(id => w.people.find(p => p.id === id)?.name ?? []).join(', ') || x.ownerName || 'Nobody yet'

/** One step, only with what the picked people have in it */
export function WhoStep({ step: s, mark, seen, lead, world }: { step: PathStep; mark: number | 'goal' | 'base'; seen: Seen; lead?: string; world: World }) {
  const front = s.state === 'now' || s.state === 'next'
  const row = (x: Work) => (
    <li key={`${x.kind}-${x.id}`}>
      <span><Link href={x.href} prefetch={false}>{x.title}</Link>{(x.parent || x.due) && <small>{[x.due && (x.due < world.day ? `Was due ${fmtDate(x.due)}` : `By ${fmtDate(x.due)}`), x.parent && `Part of the task “${x.parent}”`].filter(Boolean).join(' · ')}</small>}</span>
      <small>{whose(x, world)}</small>
    </li>
  )
  const [top, more] = [seen.work.slice(0, 6), seen.work.slice(6)]
  return (
    <li id={`step-${s.id}`} className={`brn-step brn-step--${s.state} brn-step--who`}>
      <span className="brn-dot" aria-hidden>{mark === 'goal' ? <Icon name="star" size={16} /> : mark === 'base' ? <Icon name="check" size={16} /> : mark}</span>
      <div className="v4-card brn-step__card">
        <h3>{s.title}</h3>
        <div className="brn-tags">
          {front ? <Result tone={s.state === 'now' ? 'attention' : 'neutral'} icon={null}>{STATE_LABEL[s.state]}</Result> : <Tag>{mark === 'goal' ? 'Where it leads' : STATE_LABEL[s.state]}</Tag>}
          {seen.lead && <Tag icon="users">{lead ? `${lead} leads this step` : 'Nobody leads it yet'}</Tag>}
        </div>
        {seen.work.length > 0 && <ul className="brn-tasks">{top.map(row)}</ul>}
        {more.length > 0 && <details><summary>{more.length} more</summary><ul className="brn-tasks">{more.map(row)}</ul></details>}
      </div>
    </li>
  )
}

const words = (l: Load) => [l.now && `${l.now} now or next`, l.later && `${l.later} later`, l.leads && `leads ${plural(l.leads, 'step')}`].filter(Boolean).join(', ') || 'Nothing in the order yet'

/** What each of them has, so it shows who carries a lot and who has room. A name shows only that person */
export function WhoHas({ world: w, filter, set, steps, open, leadOf }: { world: World; filter: Filter; set: (f: Filter) => void; steps: PathStep[]; open: Record<string, Work[]>; leadOf: LeadOf }) {
  const circles = filter.picks.filter(k => k.startsWith('c:')).flatMap(k => w.circles.find(c => `c:${c.key}` === k)?.people ?? []).filter(id => !filter.here || w.here.includes(id))
  const list = loads([...chosen(filter, w), ...circles], w.people, steps, open, leadOf)
  if (!list.length) return null
  return (
    <section>
      <div className="brn-head"><h2>Who has what</h2></div>
      <div className="v4-card brn-numbers brn-has">
        {list.map(l => (
          <button key={l.id} type="button" onClick={() => set({ picks: [`p:${l.id}`], here: false })}><span>{l.name}<small>{words(l)}</small></span><Icon name="right" size={16} /></button>
        ))}
      </div>
    </section>
  )
}
