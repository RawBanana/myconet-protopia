'use client'

/**
 * People › Leads (Roux, 30 Dec 2026): everyone new, on their own, the moment they write on WhatsApp, by email or Instagram, fill in a
 * form, sign up for the newsletter or ask to stay. The latest first; a tap opens the person with their timeline.
 */
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button, EmptyState, Icon, PageHeader, type IconName } from '@/core/components/v4'
import { colorForId, fmtDate, initialForName } from '@/core/lib/format'
import { COMMUNITY_TZ, dates } from '@/modules/m20-stays/lib/show'
import { findLeads, isOpen, lastAt, lastMessage, leadHref, leadName, leadState, messageLine, SOURCE_WORDS, STATE_LABEL, STATES, waits, type Lead, type LeadSource, type LeadState } from './leads'
import { PeopleTabs } from './PeopleTabs'
import { useMessagesChanged } from './use-messages'
import './people.css'

type Pick = 'open' | 'waits' | LeadState
const SOURCE_ICON: Record<LeadSource, IconName> = { whatsapp: 'chat', email: 'mail', website: 'globe', newsletter: 'mail', instagram: 'camera', booking: 'bed', interest: 'star', portal: 'user', hand: 'pencil' }
/** Rows drawn at once; the rest on request */
const PAGE = 60

export default function LeadsPage({ leads }: { leads: Lead[] | null }) {
  const router = useRouter()
  const [pick, setPick] = useState<Pick>('open')
  const [q, setQ] = useState('')
  const [n, setN] = useState(PAGE)
  useMessagesChanged(() => router.refresh())

  const rows = (leads ?? []).map(l => ({ l, state: leadState(l) })).filter((r): r is { l: Lead; state: LeadState } => r.state !== null)
    .sort((a, b) => Date.parse(lastAt(b.l)) - Date.parse(lastAt(a.l)))
  const within = (p: Pick, r: { l: Lead; state: LeadState }) => p === 'open' ? isOpen(r.state) : p === 'waits' ? isOpen(r.state) && waits(r.l) : r.state === p
  const chips: { key: Pick; label: string; n: number }[] = [{ key: 'open' as const, label: 'To follow up' }, { key: 'waits' as const, label: 'Waiting for us' }, ...STATES.map(s => ({ key: s, label: STATE_LABEL[s] }))]
    .map(c => ({ ...c, n: rows.filter(r => within(c.key, r)).length }))
  // A search looks through every lead, whatever is picked
  const found = q.trim() ? new Set(findLeads(rows.map(r => r.l), q)) : null
  const shown = rows.filter(r => (found ? found.has(r.l) : within(pick, r)))
  const choose = (p: Pick) => { setPick(p); setQ(''); setN(PAGE) }

  return (
    <div className="v4-page ppl">
      <PageHeader title={<span translate="no">Leads</span>} subtitle="Everyone new, as soon as they get in touch. Open someone to see their timeline."
        actions={<Button size="sm" icon="plus" href="/admin/stays/new">Add a stay or lead</Button>} />
      <PeopleTabs on="leads" />
      <div className="ppl-bar">
        <div className="v4-chiprow">
          {chips.filter(c => c.n > 0 || c.key === 'open').map(c => {
            const on = !q.trim() && pick === c.key
            return <button key={c.key} type="button" className={`v4-chip${on ? ' v4-chip--on' : ''}`} aria-pressed={on} onClick={() => choose(c.key)}>{c.label} <small>{c.n}</small></button>
          })}
        </div>
        <span className="ppl-tools"><label className="ppl-search"><Icon name="search" size={16} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Name, phone, email, label…" aria-label="Search leads" /></label></span>
      </div>
      {leads === null ? <EmptyState icon="users" title="The leads couldn’t be read just now" text="Reload to try again." />
        : shown.length === 0 ? <EmptyState icon="users" title={q ? 'Nobody matches' : 'Nobody here'} text={q ? 'Try part of a name, a phone number or an email.' : 'Someone new shows here as soon as they get in touch.'} /> : (
          <>
            <ul className="ld">{shown.slice(0, n).map(r => <Row key={r.l.id} {...r} />)}</ul>
            {shown.length > n && <Button variant="secondary" onClick={() => setN(n + PAGE)}>Show more</Button>}
          </>
        )}
    </div>
  )
}

function Row({ l, state }: { l: Lead; state: LeadState }) {
  const m = lastMessage(l), name = leadName(l)
  const stay = l.stay && (state === 'asked' || state === 'booked') ? dates(l.stay.check_in, l.stay.check_out) : null
  return (
    <li>
      <Link prefetch={false} href={leadHref(l)}>
        {l.avatar_url ? <img src={l.avatar_url} alt="" loading="lazy" decoding="async" className="ppl-av" /> : <span className="ppl-av" style={{ background: colorForId(l.id) }} aria-hidden="true">{l.name ? initialForName(l.name) : <Icon name="user" size={18} />}</span>}
        <span className="ld-main">
          <span className="ld-top"><b translate="no">{name}</b><span className={`ld-state ld-state--${state}`}>{STATE_LABEL[state]}</span>{(l.labels ?? []).map(x => <span key={x} className="ppl-tag" translate="no">{x}</span>)}</span>
          {m && m.type !== 'newsletter' ? <span className="ld-text">{m.in ? null : <span>We wrote: </span>}<span translate={m.text ? 'no' : undefined}>{messageLine(m.type, m.text)}</span></span> : null}
          <small><Icon name={SOURCE_ICON[l.source]} size={14} /> <span>{SOURCE_WORDS[l.source]}</span>{stay && <span> · {stay}</span>}</small>
        </span>
        <span className="ld-when"><time dateTime={lastAt(l)}>{fmtDate(lastAt(l), 'dayTime', { timeZone: COMMUNITY_TZ, yearIfOther: true })}</time>{isOpen(state) && waits(l) && <span className="ppl-late">Waiting for us</span>}</span>
      </Link>
    </li>
  )
}
