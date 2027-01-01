'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button, EmptyState, Icon, PageHeader } from '@/core/components/v4'
import { colorForId, initialForName } from '@/core/lib/format'
import { useStored } from '@/modules/m20-stays/lib/stored'
import { whatsappLink } from '@/modules/m20-stays/lib/show'
import { StatusPill } from '@/modules/m20-stays/admin/StatusPill'
import type { ContactRow } from '@/modules/m20-stays/admin/contacts-server'
import type { Ctx } from '@/modules/m20-stays/admin/ContactsTable'
import type { Status } from '@/modules/m20-stays/lib/stages'
import { amount, hasAllergy, LENSES, matches, WHERES, WHERE_LABEL, type BoardPerson, type Column, type LensKey, type Where } from './lenses'
import { PeopleTabs } from './PeopleTabs'
import { agoWords, dietWords, dutyWords, offWords, whenWords } from './words'
import './people.css'

// Loaded when someone is first edited: the board itself doesn't need it
const PersonPanel = dynamic(() => import('@/modules/m20-stays/admin/PersonPanel').then(m => m.PersonPanel), { ssr: false })

/**
 * People › Who's who (Roux, 23 Dec 2026): one row per person, seen through one team's glasses at a time. The lens picks the
 * columns and the questions under the groups; a question's number opens exactly the people it counts. The row opens their page
 * (/people/<id>), where everything about them is in one place. The lens is remembered by this browser.
 */

const HEAD: Record<Column, string> = {
  where: 'Status', type: 'Here as', bed: 'Bed', dates: 'When', next: 'Next step', contact: 'Contact', diet: 'Eats', allergies: 'Allergies', meals: 'Cooks this week', duties: 'This week',
  rota: 'Rota', off: 'Off or away', laundryWaiting: 'Laundry waiting', laundryOwed: 'Laundry to pay', laundryLast: 'Last laundry', total: 'Total', paid: 'Paid', due: 'To pay',
}

export default function PeopleBoard({ people, today, lenses, cook, loose, panels, ctx }: {
  people: BoardPerson[]; today: string; lenses: LensKey[]; cook: boolean
  /** Open laundry nobody could be matched to */
  loose: number
  /** Who can be edited here, in the stays side panel (a phone's Edit on each card) */
  panels: Record<string, ContactRow>; ctx: Ctx
}) {
  const router = useRouter()
  const [kept, keep] = useStored('people-lens')
  const lens = LENSES.find(l => l.key === kept && lenses.includes(l.key)) ?? LENSES.find(l => lenses.includes(l.key)) ?? LENSES[0]
  const [where, setWhere] = useState<Where | 'all'>('here')
  const [asked, setAsked] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<string | null>(null)

  const question = lens.questions.find(x => x.key === asked) ?? null
  const answers = lens.questions.map(x => { const list = people.filter(p => x.who(p, today)); return { x, n: list.length, value: x.value ? x.value(list) : String(list.length) } })
  const asks = answers.filter(a => a.n > 0 && a.x.key !== 'here' && a.x.key !== 'asking')
  const counts = useMemo(() => Object.fromEntries(WHERES.map(w => [w, people.filter(p => p.where === w).length])) as Record<Where, number>, [people])
  // A search looks through everyone, whatever is picked: the person you look for may have left
  const shown = people.filter(p => q.trim() ? matches(p, q) : question ? question.who(p, today) : where === 'all' || p.where === where)

  const pickLens = (k: LensKey) => { keep(k); setAsked(null) }
  return (
    <div className="v4-page ppl">
      <PageHeader title="People" subtitle={cook ? 'Who is here, what they eat and who cooks.' : 'Everyone, once, with everything we know about them.'}
        actions={cook ? undefined : <Button size="sm" icon="plus" href="/admin/stays/new">Add a stay or lead</Button>} />
      <PeopleTabs on="team" cook={cook} />

      {lens.key === 'laundry' && loose > 0 && <p className="ppl-note"><Icon name="alert" size={16} /> {loose} open laundry {loose === 1 ? 'request has' : 'requests have'} no person yet. <Link href="/laundry">Open Laundry</Link></p>}

      <div className="ppl-bar">
        <div className="v4-chiprow">
          {[...WHERES, 'all' as const].filter(w => w === 'all' || counts[w] > 0 || w === 'here').map(w => {
            const on = !question && !q.trim() && where === w
            return <button key={w} type="button" className={`v4-chip${on ? ' v4-chip--on' : ''}`} aria-pressed={on} onClick={() => { setWhere(w); setAsked(null); setQ('') }}>{w === 'all' ? 'Everyone' : WHERE_LABEL[w]} <small>{w === 'all' ? people.length : counts[w]}</small></button>
          })}
        </div>
        <span className="ppl-tools">
          {lenses.length > 1 && (
            <select className="v4-select ppl-lens" value={lens.key} aria-label="See people as" onChange={e => pickLens(e.target.value as LensKey)}>
              {lenses.map(k => <option key={k} value={k}>For {LENSES.find(x => x.key === k)!.label.toLowerCase()}</option>)}
            </select>
          )}
          <label className="ppl-search"><Icon name="search" size={16} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Name, bed, phone, duty…" aria-label="Search everyone" /></label>
        </span>
      </div>
      {/* The lens's questions, only those with an answer. Here now and Asking are the groups just above (Roux, 28 Dec 2026) */}
      {asks.length > 0 && (
        <div className="v4-chiprow ppl-asks">
          {asks.map(({ x, value }) => (
            <button key={x.key} type="button" className={`v4-chip${asked === x.key ? ' v4-chip--on' : x.alert ? ' ppl-ask--do' : ''}`} aria-pressed={asked === x.key}
              onClick={() => { setAsked(asked === x.key ? null : x.key); setQ('') }}>{x.label} <b>{value}</b></button>
          ))}
        </div>
      )}
      {question && <p className="ppl-note">{question.label}: {shown.length} {shown.length === 1 ? 'person' : 'people'}. <button type="button" onClick={() => setAsked(null)}>Show all again</button></p>}

      {shown.length === 0 ? <EmptyState icon="users" title={q ? 'Nobody matches' : 'Nobody here'} text={q ? 'Try part of a name, a bed like D1-3, or a phone number.' : 'Pick another group above.'} /> : (
        <div className="ppl-scroll">
          <table className="ppl-table">
            <thead><tr><th>Person</th>{lens.columns.map(c => <th key={c}>{HEAD[c]}</th>)}</tr></thead>
            <tbody>
              {shown.map(p => (
                <tr key={p.id} onClick={e => { if (!cook && !(e.target as HTMLElement).closest('a, button')) router.push(`/people/${p.id}`) }} className={cook ? undefined : 'ppl-row--open'}>
                  <th scope="row"><Who p={p} link={!cook} />{panels[p.id] && <button type="button" className="ppl-edit" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p.id)}>Edit</button>}</th>
                  {lens.columns.map(c => <td key={c} data-label={HEAD[c]}>{cell(c, p, today) ?? <span className="ppl-none">–</span>}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && panels[editing] && <PersonPanel key={editing} r={panels[editing]} ctx={ctx} onClose={() => { setEditing(null); router.refresh() }} />}
    </div>
  )
}

function Who({ p, link }: { p: BoardPerson; link: boolean }) {
  const inside = (
    <>
      {p.avatar ? <img src={p.avatar} alt="" loading="lazy" decoding="async" className="ppl-av" /> : <span className="ppl-av" style={{ background: colorForId(p.id) }} aria-hidden="true">{initialForName(p.name)}</span>}
      <span className="ppl-name"><b>{p.name}</b>{(p.children > 0 || p.circles.length > 0) && <small>{[p.children ? `+ ${p.children} ${p.children === 1 ? 'child' : 'children'}` : '', p.circles.slice(0, 2).join(', ')].filter(Boolean).join(' · ')}</small>}</span>
    </>
  )
  return link ? <Link prefetch={false} href={`/people/${p.id}`} className="ppl-who">{inside}</Link> : <span className="ppl-who">{inside}</span>
}

const two = (main: React.ReactNode, sub?: React.ReactNode, late = false) => <span className={`ppl-two${late ? ' ppl-late' : ''}`}><span>{main}</span>{sub ? <small>{sub}</small> : null}</span>

/** One cell; null draws a dash (we know of nothing), which is different from "Not told us yet" (nobody has asked) */
function cell(c: Column, p: BoardPerson, today: string): React.ReactNode {
  switch (c) {
    case 'where': return p.away || p.where === 'away' ? <span className="ppl-tag">Away</span> : p.status ? <StatusPill status={p.status as Status} /> : p.where === 'here' ? <StatusPill status="on_site" /> : p.where === 'coming' ? <span className="ppl-tag">Coming</span> : null
    case 'type': return p.where === 'none' && !p.stayId ? null : p.type
    case 'bed': return p.bed ? <b className="ppl-bed">{p.bed}</b> : p.where === 'coming' ? <span className="ppl-late">No bed yet</span> : null
    case 'dates': { const w = whenWords(p, today); return w.main ? two(w.main, w.sub, w.late) : null }
    case 'next': return p.next ? two(p.next, p.nextOn ? `by ${agoWords(p.nextOn, today)}` : null, !!p.nextOn && p.nextOn < today) : null
    case 'contact': {
      if (!p.contact) return null
      const wa = p.contact.noWhatsapp ? null : whatsappLink(p.contact.phone)
      if (!p.contact.phone && !p.contact.email) return ['here', 'away', 'coming'].includes(p.where) ? <span className="ppl-late">No contact</span> : null
      return <span className="ppl-acts">
        {wa && <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${p.name}`} title={p.contact.phone ?? ''}><Icon name="chat" size={16} /></a>}
        {p.contact.phone && !wa && <a href={`tel:${p.contact.phone}`} aria-label={`Call ${p.name}`} title={p.contact.phone}><Icon name="phone" size={16} /></a>}
        {p.contact.email && <a href={`mailto:${p.contact.email}`} aria-label={`Email ${p.name}`} title={p.contact.email}><Icon name="mail" size={16} /></a>}
      </span>
    }
    case 'diet': return p.food ? <span className={p.food.answered ? undefined : 'ppl-late'}>{dietWords(p.food)}</span> : null
    case 'allergies': return hasAllergy(p) ? <b className="ppl-allergy">{p.food!.allergies}</b> : null
    case 'meals': return dutyWords((p.duties ?? []).filter(d => d.section === 'meal')) || null
    case 'duties': return dutyWords(p.duties ?? []) || (p.where === 'here' && p.rota?.on !== false ? 'Nothing yet' : null)
    case 'rota': return p.rota ? two(p.rota.on ? 'On the rota' : 'Not on the rota', p.rota.on ? [p.rota.light ? 'light' : '', p.rota.max ? `at most ${p.rota.max} a week` : ''].filter(Boolean).join(', ') : null) : null
    case 'off': return p.off ? offWords(p.off) : null
    case 'laundryWaiting': return p.laundry?.waiting ? two(`${p.laundry.waiting} to weigh`, p.laundry.waitingSince ? `since ${agoWords(p.laundry.waitingSince, today)}` : null) : null
    case 'laundryOwed': return p.laundry?.owed ? <b>{amount(p.laundry.owed, p.laundry.currency)}</b> : null
    case 'laundryLast': return p.laundry?.last ? agoWords(p.laundry.last, today) : null
    case 'total': return !p.money ? null : p.money.elsewhere ? 'In the team’s sheet' : p.money.total !== null ? amount(p.money.total, p.money.currency) : p.where === 'left' ? null : 'Not agreed yet'
    case 'paid': return p.money && !p.money.elsewhere && p.money.paid > 0 ? two(amount(p.money.paid, p.money.currency), p.money.toCheck ? 'one to check' : null) : p.money?.toCheck ? 'One to check' : null
    case 'due': return p.money?.due ? <b>{p.money.estimate ? 'About ' : ''}{amount(p.money.due, p.money.currency)}</b> : p.money?.total ? 'Paid' : null
  }
}
