import Link from 'next/link'
import { Button, Icon, type IconName } from '@/core/components/v4'
import { colorForId, fmtDate, initialForName } from '@/core/lib/format'
import { ROLE_LABELS } from '@/core/lib/roles'
import { StatusPill } from '@/modules/m20-stays/admin/StatusPill'
import { COMMUNITY_TZ, dates, whatsappLink } from '@/modules/m20-stays/lib/show'
import type { Status } from '@/modules/m20-stays/lib/stages'
import { STATUS_LABEL as LAUNDRY_LABEL, type LaundryStatus } from '@/modules/laundry/parse'
import { amount, hasAllergy, laundryOpen, WHERE_LABEL } from './lenses'
import type { PersonRecord } from './person-server'
import { agoWords, dietWords, offWords, weekday, whenWords } from './words'
import './people.css'

/**
 * One person's page for the team (/people/<id>): what every part of the portal knows about them, each card with a link to
 * the page where it's changed, and one history under it. Values nobody has given say so; parts the viewer may not read
 * (laundry for a hospitality lead) aren't there.
 */
export default function PersonPage({ r }: { r: PersonRecord }) {
  const p = r.person, today = r.today, when = whenWords(p, today)
  const wa = p.contact?.noWhatsapp ? null : whatsappLink(p.contact?.phone)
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
        {p.money && <Fact label="To pay">{p.money.elsewhere ? 'In the team’s sheet' : p.money.due ? `${p.money.estimate ? 'About ' : ''}${amount(p.money.due, p.money.currency)}` : p.money.total !== null ? 'Paid' : quiet('No price agreed')}{p.laundry?.owed ? <small>plus {amount(p.laundry.owed, p.laundry.currency)} laundry</small> : null}</Fact>}
      </div>

      {r.gaps.length > 0 && <p className="ppl-note"><Icon name="alert" size={16} /> Still to find out: {r.gaps.map(g => g.label).join(', ')}. <Link href="/data-gaps">Answer</Link></p>}
      {p.next && <p className="ppl-note"><Icon name="flag" size={16} /> Next step: {p.next}{p.nextOn ? `, by ${agoWords(p.nextOn, today)}` : ''}</p>}

      <div className="ppl-cards">
        <Card icon="bed" title={r.stays.length > 1 ? `${r.stays.length} stays` : 'Stay'} link={{ href: '/admin/bookings', label: 'Bookings' }}>
          {r.stays.length === 0 ? <p className="ppl-none">{p.where === 'here' ? 'Lives here: no stay booked.' : 'No stay yet.'}</p> : (
            <ul>{r.stays.map(s => <li key={s.id}><Link href={`/admin/stays/${s.id}`}><b>{dates(s.from, s.to)}</b><small>{[s.place, s.ref, s.booker ? null : 'booked by someone else'].filter(Boolean).join(' · ')}</small></Link><StatusPill status={s.status as Status} /></li>)}</ul>
          )}
          {r.with.length > 0 && <p>With {r.with.map((w, i) => <span key={i}>{i > 0 && ', '}{w.href ? <Link href={w.href}>{w.name}</Link> : w.name}{w.child ? ' (child)' : ''}</span>)}</p>}
        </Card>

        {p.duties && <Card icon="calendar" title="This week" link={{ href: '/schedule', label: 'Schedule' }}>
          {p.duties.length === 0 ? <p className="ppl-none">{p.rota?.on === false ? 'Not on the rota.' : 'Nothing on the schedule in the next 7 days.'}</p>
            : <ul>{p.duties.map((d, i) => <li key={i}><b>{d.name}</b><span>{d.day === today ? 'Today' : weekday(d.day)}</span></li>)}</ul>}
          {p.off && <p>{offWords(p.off)}</p>}
        </Card>}

        <Card icon="board" title={r.tasks.length ? `${r.tasks.length} open ${r.tasks.length === 1 ? 'task' : 'tasks'}` : 'Tasks'} link={{ href: '/operations', label: 'Operations' }}>
          {r.tasks.length === 0 ? <p className="ppl-none">No open tasks.</p> : (
            <ul>{r.tasks.slice(0, 6).map(t => <li key={t.id}><Link href={t.projectId ? `/operations/${t.projectId}?task=${t.id}` : `/operations?task=${t.id}`}><b>{t.title}</b></Link>{t.due && <span className={t.due < today ? 'ppl-late' : undefined}>{agoWords(t.due, today)}</span>}</li>)}</ul>
          )}
          {r.tasks.length > 6 && <p className="ppl-none">and {r.tasks.length - 6} more</p>}
        </Card>

        {p.laundry && <Card icon="drop" title="Laundry" link={{ href: '/laundry', label: 'Laundry' }}>
          {r.laundry.length === 0 ? <p className="ppl-none">No laundry yet.</p> : (
            <ul>{(openLaundry.length ? openLaundry : r.laundry.slice(0, 3)).map(l => <li key={l.id}><b>{LAUNDRY_LABEL[l.status as LaundryStatus] ?? l.status}</b><span>{l.weight_kg ? `${Number(l.weight_kg)} kg · ${amount(Number(l.amount ?? 0), l.currency)}` : agoWords(tzDay(l.requested_at), today)}</span></li>)}</ul>
          )}
        </Card>}

        <Card icon="phone" title="Contact" link={{ href: '/admin/inbox', label: 'Inbox' }}>
          <dl>
            <dt>Phone</dt><dd>{p.contact?.phone ? <>{p.contact.phone}{p.contact.noWhatsapp ? ' (no WhatsApp)' : ''}</> : quiet('Not given')}</dd>
            <dt>Email</dt><dd>{p.contact?.email ?? quiet('Not given')}</dd>
          </dl>
        </Card>
      </div>

      <section className="ppl-history">
        <h2>What happened</h2>
        {r.history.length === 0 ? <p className="ppl-none">Nothing logged yet.</p> : <ol>{r.history.slice(0, 40).map((h, i) => (
          <li key={i}><time dateTime={h.at}>{fmtDate(h.at, 'dayTime', { timeZone: COMMUNITY_TZ, yearIfOther: true })}</time>
            <span><b>{h.href ? <Link prefetch={false} href={h.href}>{h.what}</Link> : h.what}</b>{h.detail && <small>{h.detail}</small>}</span></li>
        ))}</ol>}
      </section>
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
