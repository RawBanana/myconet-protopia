import Link from 'next/link'
import { notFound } from 'next/navigation'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { Button, EmptyState, Icon, ListRow, PageHeader } from '@/core/components/v4'
import { audienceOf, grouped, searchPages, type Audience, type PlaybookPage } from '@/modules/playbook/lib'
import { listPages, playbookViewer, readLevel } from '@/modules/playbook/store'
import '@/modules/playbook/playbook.css'

export const dynamic = 'force-dynamic'

const INTRO: Record<Audience, string> = {
  everyone: 'What this place is, how to stay, and how to get here.',
  residents: 'How to stay, how to get here, and how life here works.',
  team: 'Everything in one place: for visitors, for the people living here, and for the team.',
}

/**
 * The Playbook (Roux, 21 Dec 2026): how the place works, for visitors, the people living here and the team, in one
 * place. The database gives each person only the pages of their layers. ?q= searches titles and text.
 */
export default async function PlaybookPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const who = await playbookViewer()
  if (!who) notFound()
  const q = String((await searchParams).q ?? '').trim().slice(0, 100)
  const [level, { pages, error }] = await Promise.all([
    readLevel(who.db),
    listPages(who.db).then(
      pages => ({ pages, error: '' }),
      e => ({ pages: [] as PlaybookPage[], error: e instanceof Error ? e.message : 'Could not read the Playbook.' }),
    ),
  ])
  const found = q ? searchPages(pages, q) : []
  const row = (p: PlaybookPage) => (
    <ListRow key={p.id} href={`/playbook/${p.slug}`} title={p.title} meta={p.summary || undefined} trail={<Icon name="right" size={16} />} />
  )

  return (
    <div className="v4-page">
      <PageHeader title="Playbook" subtitle={INTRO[level]}
        actions={who.admin && !error ? <Button icon="plus" variant="secondary" href="/playbook/edit">Page</Button> : undefined} />

      {pages.length > 0 && (
        <form action="/playbook" role="search" className="pb-search">
          <label className="v4-search"><Icon name="search" size={16} /><input name="q" enterKeyHint="search" defaultValue={q} placeholder="Search the Playbook" aria-label="Search the Playbook" /></label>
        </form>
      )}

      {error || !pages.length ? (
        <EmptyState icon="book" title="The Playbook isn’t ready yet"
          text={who.admin ? error || 'No pages yet. Add the first one.' : 'Come back soon.'}
          action={who.admin && !error ? { href: '/playbook/edit', label: 'Add a page' } : undefined} />
      ) : q ? (
        <section>
          <p className="v4-hint pb-found">{found.length ? `${found.length} ${found.length === 1 ? 'page' : 'pages'} with “${q}”` : `Nothing with “${q}”.`} · <Link href="/playbook">See every page</Link></p>
          {found.length > 0 && <div className="v4-list">{found.map(row)}</div>}
        </section>
      ) : grouped(pages).map(layer => (
        <section key={layer.audience} className="pb-layer">
          <header className="pb-layer__h">
            <h2>{audienceOf(layer.audience).title}</h2>
            <p className="v4-hint">{layer.audience !== 'everyone' && <Icon name="lock" size={12} />}{audienceOf(layer.audience).help}</p>
          </header>
          <div className="pb-sections">
            {layer.sections.map(s => (
              <div key={s.name}>
                <h3 className="pb-section">{s.name}</h3>
                <div className="v4-list">{s.pages.map(row)}</div>
              </div>
            ))}
          </div>
        </section>
      ))}

      {!who.signedIn && pages.length > 0 && (
        <p className="v4-hint pb-foot">Staying with us? <Link href="/auth/login?next=/playbook">Sign in</Link> to read how life at {COMMUNITY_NAME} works.</p>
      )}
    </div>
  )
}
