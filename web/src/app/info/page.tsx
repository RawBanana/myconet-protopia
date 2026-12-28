import type { ReactNode } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { moduleOn } from '@/core/lib/modules'
import { Button, Icon, List, ListRow, IconTile, PageHeader, SectionHead, type IconName } from '@/core/components/v4'
import GuideText from '@/modules/m17-org/GuideText'
import { ALL_CARDS_PDF, answers, cardIcon, EMERGENCIES, HOUSE, isCard, pick, SITUATIONS, type Answer } from '@/modules/info/lib'
import { listPages, playbookViewer, readLevel } from '@/modules/playbook/store'
import type { PlaybookPage } from '@/modules/playbook/lib'
import '@/modules/m17-org/circles-v4.css'
import '@/modules/playbook/playbook.css'
import '@/modules/info/info.css'

export const metadata = { title: 'Info', description: `Emergencies, role cards and what to do when, at ${COMMUNITY_NAME}` }
export const dynamic = 'force-dynamic'

const WHERE = 'Protopia Community, La Cabanga, Guatuso, Alajuela'
const MAPS = 'https://www.google.com/maps/search/?api=1&query=Protopia+Community+Guatuso+Costa+Rica'

/**
 * The info sheet, one of the phone's bottom tabs (Roux, 28 Dec 2026: "literally … an info sheet, which has all the most
 * relevant links: the role cards, emergency contacts, what to do in certain situations"). Emergencies come first and work
 * even when the Playbook can't be read.
 */
export default async function InfoPage() {
  const who = await playbookViewer()
  if (!who) notFound()
  const [level, pages] = await Promise.all([readLevel(who.db), listPages(who.db).catch(() => [] as PlaybookPage[])])
  const known = new Set(pages.map(p => p.slug))
  const living = level !== 'everyone'
  const urgent = answers(EMERGENCIES, pages), when = answers(SITUATIONS, pages)
  const cards = pages.filter(isCard)
  const house = pick(living ? HOUSE.filter(s => s !== 'ways-to-stay' && s !== 'what-to-bring') : HOUSE, pages)
  const links: { href: string; icon: IconName; title: string; meta: string }[] = [
    ...(who.signedIn && moduleOn('schedule') ? [{ href: '/schedule', icon: 'clock' as const, title: 'Schedule', meta: 'Who cooks, cleans and has which role' }] : []),
    { href: '/calendar/regular', icon: 'calendar', title: 'The regular week', meta: 'What happens every week, with times' },
    ...(who.signedIn && moduleOn('laundry') ? [{ href: '/laundry', icon: 'drop' as const, title: 'Laundry', meta: 'Ask for it, and what you owe' }] : []),
    ...(who.signedIn && moduleOn('shopping') ? [{ href: '/shopping', icon: 'cart' as const, title: 'Shopping', meta: 'Add what we need' }] : []),
    ...(who.signedIn ? [{ href: '/map', icon: 'map' as const, title: 'Map', meta: 'Buildings, paths and places' }] : []),
  ]
  const asks = (list: Answer[]) => (
    <div className="inf-asks">
      {list.map(a => a.text === null
        ? <Link key={a.ask} href={`/playbook/${a.slug}`} prefetch={false} className="inf-ask">{a.ask}<Icon name="right" size={16} /></Link>
        : (
          <details key={a.ask}>
            <summary className="inf-ask">{a.ask}<Icon name="down" size={16} /></summary>
            <div className="inf-answer">
              <GuideText text={a.text} linkTo={t => (known.has(t) ? `/playbook/${t}` : null)} />
              {a.page && <Link href={`/playbook/${a.slug}`} prefetch={false} className="inf-more">Open “{a.page}”</Link>}
            </div>
          </details>
        ))}
    </div>
  )
  const block = (id: string, title: string, body: ReactNode, action?: { href: string; label: string }) => (
    <section id={id} className="inf-block"><SectionHead title={title} action={action} />{body}</section>
  )

  return (
    <div className="v4-page inf">
      <PageHeader title="Info" subtitle="What you need quickly, in one place." />

      <section className="inf-sos" aria-label="Emergency">
        <div className="inf-sos__top">
          <div>
            <h2>Emergency</h2>
            <p>Say you’re at <b>{WHERE}</b>. <a href={MAPS} target="_blank" rel="noreferrer">Open the map</a></p>
          </div>
          <a href="tel:911" className="inf-911"><Icon name="phone" size={20} />Call 911</a>
        </div>
        {urgent.length > 0 && asks(urgent)}
      </section>

      <div className="v4-split">
        <div>
          {cards.length > 0 && block('role-cards', 'Role cards', (
            <>
              <ul className="inf-cards">
                {cards.map(c => (
                  <li key={c.id}><Link href={`/playbook/${c.slug}`} prefetch={false}><Icon name={cardIcon(c.slug)} size={24} /><b>{c.title}</b><span>{c.summary}</span></Link></li>
                ))}
              </ul>
              <p className="inf-pdf"><Button icon="file" variant="secondary" href={ALL_CARDS_PDF}>All cards to print (PDF)</Button></p>
            </>
          ))}
          {when.length > 0 && block('what-to-do', 'What to do when', asks(when))}
        </div>
        <div>
          {block('links', 'Most used', <List>{links.map(l => <ListRow key={l.href} href={l.href} lead={<IconTile name={l.icon} tone="grey" />} title={l.title} meta={l.meta} trail={<Icon name="right" />} />)}</List>)}
          {house.length > 0 && block('pages', living ? 'How things work here' : 'Before you come', (
            <List>{house.map(p => <ListRow key={p.id} href={`/playbook/${p.slug}`} title={p.title} meta={p.summary} trail={<Icon name="right" />} />)}</List>
          ), { href: '/playbook', label: 'Playbook →' })}
          {block('contact', 'Reach us', (
            <List>
              <ListRow href="https://wa.me/50684840605" lead={<IconTile name="chat" tone="grey" />} title="WhatsApp +506 8484 0605" meta="Questions and laundry. In an emergency, call 911" />
              <ListRow href="mailto:info@protopia.community" lead={<IconTile name="mail" tone="grey" />} title="info@protopia.community" />
            </List>
          ))}
          {!living && <p className="v4-hint">{who.signedIn ? 'People with a confirmed stay also see how to live here day to day.' : <>Staying with us? <Link href="/auth/login?next=/info">Sign in</Link> to see how to live here day to day.</>}</p>}
        </div>
      </div>
    </div>
  )
}
