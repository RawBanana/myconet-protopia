import Link from 'next/link'
import { Button, Icon, type IconName } from '@/core/components/v4'
import { colorForId, initialForName } from '@/core/lib/format'
import { ROLE_LABELS } from '@/core/lib/roles'
import { COMMUNITY_TZ, whatsappLink } from '@/modules/m20-stays/lib/show'
import { STATUS_LABEL as LAUNDRY_LABEL, type LaundryStatus } from '@/modules/laundry/parse'
import { amount, hasAllergy, laundryOpen, WHERE_LABEL } from './lenses'
import { ContactEdit, DutyList, FoodEdit, StayList, TaskList } from './PersonCards'
import type { PersonRecord } from './person-server'
import { LeadCloses, SamePerson } from './LeadActs'
import { leadState, STATE_LABEL, type Lead } from './leads'
import Timeline, { ToTimeline } from './Timeline'
import type { TimelinePage } from './timeline-words'
import { agoWords, dietWords, offWords, whenWords } from './words'
import GuestChecklist from '@/modules/guest-steps/GuestChecklist'
import './people.css'

/**
 * One person's page for the team (/people/<id>): what every part of the portal knows about them, each card changed where
 * it stands (PersonCards.tsx) with a link to its own page, and their timeline beside them (under them on a phone). Values nobody has given say so; parts the viewer may not read
 * (laundry for a hospitality lead) aren't there.
 */
export default function PersonPage({ r, timeline, lead, same, link }: { r: PersonRecord; timeline: TimelinePage | null; lead: Lead | null; same: Lead[]; link: { name: string; source: string } | null }) {
  const who = { profileId: r.person.profileId, personId: r.personId, name: r.person.name }
  const p = r.person, today = r.today, when = whenWords(p, today)
  const wa = p.contact?.noWhatsapp ? null : whatsappLink(p.contact?.phone)
  const standing = lead && leadState(lead)
  const quiet = (t: string) => <span className="ppl-none">{t}</span>
  const openLaundry = r.laundry.filter(l => laundryOpen(l.status))
  return (
    <div className="v4-page v4-page--wide ppl">
      <Link href="/people" className="v4-back"><Icon name="left" size={14} />People</Link>
      <header className="ppl-head">
        {p.avatar ? <img src={p.avatar} alt="" className="ppl-av ppl-av--big" /> : <span className="ppl-av ppl-av--big" style={{ background: colorForId(p.id) }} aria-hidden="true">{initialForName(p.name)}</span>}
        <div>
          <h1 className="v4-ph__title">{p.name}</h1>
          <p>{[r.realName, p.type && p.where !== 'none' ? p.type : null, r.role ? ROLE_LABELS[r.role] : 'No profile yet', p.circles.join(', ')].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="ppl-head__acts">
          <ToTimeline />
          {wa && <a className="v4-btn v4-btn--secondary v4-btn--sm" href={wa} target="_blank" rel="noopener noreferrer"><Icon name="chat" size={16} /><span>WhatsApp</span></a>}
          {p.username && <Button size="sm" variant="secondary" icon="user" href={`/u/${p.username}`}>Profile</Button>}
          {p.stayId && <Button size="sm" icon="bed" href={`/admin/stays/${p.stayId}`}>Open stay</Button>}
        </div>
      </header>

      <div className="ppl-facts">
        <Fact label="Where">{p.away ? 'Away' : WHERE_LABEL[p.where]}</Fact>
        <Fact label="When" late={when.late}>{when.main || quiet('No stay')}{when.sub && <small>{when.sub}</small>}</Fact>
        <Fact label="Bed" late={!p.bed && p.where === 'coming'}>{p.bed ?? quiet(p.where === 'coming' ? 'No bed yet' : 'None')}</Fact>
        {p.food && <Fact label="Eats" late={!p.food.answered && p.where === 'here'}>{dietWords(p.food)}{hasAllergy(p) && <small className="ppl-allergy">Allergic: {p.food.allergies}</small>}</Fact>}
        {p.money && <Fact label="To pay">{p.money.elsewhere ? 'In the team’s sheet' : p.money.due ? <>{p.money.estimate ? 'About ' : ''}{amount(p.money.due, p.money.currency)}{p.money.estimate && <small>From the price list, not agreed yet</small>}</> : p.money.total !== null ? 'Paid' : quiet('No price agreed')}{p.laundry?.owed ? <small>plus {amount(p.laundry.owed, p.laundry.currency)} laundry</small> : null}</Fact>}
      </div>

      {r.gaps.length > 0 && <p className="ppl-note"><Icon name="alert" size={16} /> Still to find out: {r.gaps.map(g => g.label).join(', ')}. <Link href="/data-gaps">Answer</Link></p>}
      {p.next && <p className="ppl-note"><Icon name="flag" size={16} /> Next step: {p.next}{p.nextOn ? `, by ${agoWords(p.nextOn, today)}` : ''}</p>}

      <div className="ppl-both">
      <div className="ppl-cards">
        {lead && <SamePerson lead={lead} same={same} />}
        {lead && standing && standing !== 'booked' && <Card icon="flag" title="As a lead" link={{ href: '/people/leads', label: 'All leads' }}>
          <p><span className={`ld-state ld-state--${standing}`}>{STATE_LABEL[standing]}</span></p>
          <div className="ppl-does"><LeadCloses lead={lead} /></div>
        </Card>}
        <Card icon="bed" title={r.stays.length > 1 ? `${r.stays.length} stays` : 'Stay'} link={{ href: '/admin/bookings', label: 'Bookings' }}>
          <StayList who={who} stays={r.stays} today={today} admin={r.admin} here={p.where === 'here' || p.where === 'away'} />
          {r.with.length > 0 && <p>With {r.with.map((w, i) => <span key={i}>{i > 0 && ', '}{w.href ? <Link href={w.href}>{w.name}</Link> : w.name}{w.child ? ' (child)' : ''}</span>)}</p>}
        </Card>

        {p.stayId && <Card icon="tasks" title="Checklist" link={{ href: `/admin/stays/${p.stayId}`, label: 'Stay' }}>
          <GuestChecklist stayId={p.stayId} today={today} fresh={r} />
        </Card>}

        {p.duties && <Card icon="calendar" title="This week" link={{ href: '/schedule', label: 'Schedule' }}>
          <DutyList who={who} duties={p.duties} today={today} rotaOff={p.rota?.on === false} />
          {p.off && <p>{offWords(p.off)}</p>}
        </Card>}

        <Card icon="board" title={r.tasks.length ? `${r.tasks.length} open ${r.tasks.length === 1 ? 'task' : 'tasks'}` : 'Tasks'} link={{ href: '/operations', label: 'Operations' }}>
          <TaskList who={who} tasks={r.tasks} today={today} />
        </Card>

        {p.laundry && <Card icon="drop" title="Laundry" link={{ href: '/laundry', label: 'Laundry' }}>
          {r.laundry.length === 0 ? <p className="ppl-none">No laundry yet.</p> : (
            <ul>{(openLaundry.length ? openLaundry : r.laundry.slice(0, 3)).map(l => <li key={l.id}><b>{LAUNDRY_LABEL[l.status as LaundryStatus] ?? l.status}</b><span>{l.weight_kg ? `${Number(l.weight_kg)} kg · ${amount(Number(l.amount ?? 0), l.currency)}` : agoWords(tzDay(l.requested_at), today)}</span></li>)}</ul>
          )}
        </Card>}

        <Card icon="phone" title="Contact" link={{ href: '/admin/inbox', label: 'Inbox' }}>
          <ContactEdit who={who} contact={p.contact ?? { phone: null, email: null, noWhatsapp: false }} birthday={r.birthday} />
        </Card>

        {/* Kept on a profile: a guest without one tells the kitchen on their stay */}
        {p.food && p.profileId && <Card icon="bowl" title="Food" link={{ href: '/people', label: 'Kitchen list' }}>
          <FoodEdit who={who} food={p.food} />
        </Card>}
      </div>

      <Timeline who={r.person.profileId ? { profile: r.person.profileId } : { person: r.personId }} first={timeline} link={link} />
      </div>
    </div>
  )
}

/** The calendar day a moment fell on at the community's place */
const tzDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: COMMUNITY_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))

function Fact({ label, late, children }: { label: string; late?: boolean; children: React.ReactNode }) {
  return <div className={late ? 'ppl-fact ppl-fact--late' : 'ppl-fact'}><span>{label}</span><div>{children}</div></div>
}

function Card({ icon, title, link, children }: { icon: IconName; title: string; link: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section className="v4-card ppl-card">
      <h2><Icon name={icon} size={20} />{title}<Link href={link.href}>{link.label}</Link></h2>
      {children}
    </section>
  )
}
