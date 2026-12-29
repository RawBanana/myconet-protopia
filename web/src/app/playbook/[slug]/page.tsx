import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Button, Icon, PageHeader } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import GuideText from '@/modules/m17-org/GuideText'
import { audienceOf, grouped, type PlaybookPage } from '@/modules/playbook/lib'
import { listPages, playbookViewer } from '@/modules/playbook/store'
import { PrintButton } from '@/modules/playbook/PrintButton'
import '@/modules/m17-org/circles-v4.css'
import { cardIcon, cardNote, cardPdf, isCard } from '@/modules/info/lib'
import '@/modules/playbook/playbook.css'
import '@/modules/info/info.css'

export const dynamic = 'force-dynamic'

/** One page of the Playbook, with the others beside it. A page this person may not read looks like one that isn't there. */
export default async function PlaybookPageView({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const who = await playbookViewer()
  if (!who) notFound()
  let pages: PlaybookPage[]
  try { pages = await listPages(who.db) } catch { redirect('/playbook') }
  const page = pages.find(p => p.slug === slug)
  if (!page) {
    // It may be for residents or the team: signing in can open it
    if (!who.signedIn) redirect(`/auth/login?next=${encodeURIComponent(`/playbook/${slug}`)}`)
    notFound()
  }
  const layers = grouped(pages)
  const order = layers.flatMap(l => l.sections.flatMap(s => s.pages))
  const next = order[order.findIndex(p => p.id === page.id) + 1]
  // A role card (/info) leads back to the cards, has its page to print, and for people living here the notes the public card leaves out
  const card = isCard(page), pdf = card ? cardPdf(page.slug) : null, note = card ? cardNote(page.title, pages) : null
  const known = new Set(pages.map(p => p.slug))

  return (
    <div className="v4-page">
      <PageHeader back={card ? { href: '/info#role-cards', label: 'Info' } : { href: '/playbook', label: 'Playbook' }} title={page.title} subtitle={page.summary || undefined}
        actions={who.admin ? <Button icon="pencil" variant="secondary" href={`/playbook/edit?page=${encodeURIComponent(page.slug)}`}>Edit</Button> : undefined} />
      <div className="pb-read">
        <nav className="pb-nav" aria-label="Playbook pages">
          {layers.map(l => (
            <div key={l.audience}>
              <b>{audienceOf(l.audience).title}</b>
              {l.sections.flatMap(s => s.pages).map(p => (
                <Link key={p.id} href={`/playbook/${p.slug}`} aria-current={p.id === page.id ? 'page' : undefined}>{p.title}</Link>
              ))}
            </div>
          ))}
        </nav>
        <div>
          <article className={`v4-card cv4-guide pb-print${card ? ' inf-sheet' : ''}`}>
            <h1 className="pb-print__t">{page.title}</h1>
            {card && <span className="inf-sheet__ic"><Icon name={cardIcon(page.slug)} size={24} /></span>}
            {/* [[beds]] links another page of the Playbook; one this person can't read stays plain text */}
            <GuideText text={note ? `${note}\n\n${page.body}` : page.body} linkTo={t => (known.has(t) ? `/playbook/${t}` : null)} />
          </article>
          <p className="v4-hint pb-foot">
            {page.audience !== 'everyone' && <Icon name="lock" size={12} />}{audienceOf(page.audience).help} · Updated {fmtDate(page.updated_at)}
          </p>
          {!pdf && <p className="pb-print-btn"><PrintButton /></p>}
          {pdf && <p className="inf-pdf"><Button icon="file" variant="secondary" href={pdf}>Print this card (PDF)</Button></p>}
          {next && <Link href={`/playbook/${next.slug}`} className="pb-next"><span>Next</span><b>{next.title}</b><Icon name="right" size={16} /></Link>}
        </div>
      </div>
    </div>
  )
}
