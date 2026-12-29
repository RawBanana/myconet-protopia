import Link from 'next/link'
import { notFound } from 'next/navigation'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { Button, EmptyState, Icon, PageHeader } from '@/core/components/v4'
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
  // A contents list: section, title and summary each keep their own column, so every line starts at the same place
  const contents = (groups: { name: string; pages: PlaybookPage[] }[]) => (
    <div className="pb-toc">
      {groups.map(g => (
        <div key={g.name} className="pb-toc__s">
          <h3>{g.name}</h3>
          <ul>
            {g.pages.map(p => (
              <li key={p.id}><Link href={`/playbook/${p.slug}`} prefetch={false}><b>{p.title}</b><span>{p.summary}</span></Link></li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )

  return (
    <div className="v4-page">
      <PageHeader title="Playbook" subtitle={INTRO[level]} />

      {pages.length > 0 && (
        <div className="pb-bar">
          <form action="/playbook" role="search" className="pb-search">
            <label className="v4-search"><Icon name="search" size={16} /><input name="q" enterKeyHint="search" defaultValue={q} placeholder="Search the Playbook" aria-label="Search the Playbook" /></label>
          </form>
          <div className="pb-bar__a">
            <Button icon="file" variant="secondary" href="/playbook/all">Download</Button>
            {who.admin && <Button icon="plus" variant="secondary" href="/playbook/edit">Page</Button>}
          </div>
        </div>
      )}

      {error || !pages.length ? (
        <EmptyState icon="book" title="The Playbook isn’t ready yet"
          text={who.admin ? error || 'No pages yet. Add the first one.' : 'Come back soon.'}
          action={who.admin && !error ? { href: '/playbook/edit', label: 'Add a page' } : undefined} />
      ) : q ? (
        <section>
          <p className="v4-hint pb-found">{found.length ? `${found.length} ${found.length === 1 ? 'page' : 'pages'} with “${q}”` : `Nothing with “${q}”.`} · <Link href="/playbook">See every page</Link></p>
          {found.length > 0 && contents(grouped(found).map(l => ({ name: audienceOf(l.audience).title, pages: found.filter(p => p.audience === l.audience) })))}
        </section>
      ) : grouped(pages).map(layer => (
        <section key={layer.audience} className="pb-layer">
          <header className="pb-layer__h">
            <h2>{audienceOf(layer.audience).title}</h2>
            {level !== 'everyone' && <p className="v4-hint">{layer.audience !== 'everyone' && <Icon name="lock" size={12} />}{audienceOf(layer.audience).help}</p>}
          </header>
          {contents(layer.sections)}
        </section>
      ))}

      {!who.signedIn && pages.length > 0 && (
        <p className="v4-hint pb-foot">Staying with us? <Link href="/auth/login?next=/playbook">Sign in</Link> to read how life at {COMMUNITY_NAME} works.</p>
      )}
    </div>
  )
}
