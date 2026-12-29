import { notFound } from 'next/navigation'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import GuideText from '@/modules/m17-org/GuideText'
import { audienceOf, grouped, type PlaybookPage } from '@/modules/playbook/lib'
import { listPages, playbookViewer } from '@/modules/playbook/store'
import { PrintButton } from '@/modules/playbook/PrintButton'
import '@/modules/m17-org/circles-v4.css'
import '@/modules/playbook/playbook.css'

export const dynamic = 'force-dynamic'

/** Every page of the Playbook this person may read, in one document to keep: printed or saved as a PDF. */
export default async function PlaybookAllPage() {
  const who = await playbookViewer()
  if (!who) notFound()
  let pages: PlaybookPage[] = []
  try { pages = await listPages(who.db) } catch { /* shown as not ready */ }
  const newest = pages.map(p => p.updated_at).sort().at(-1)
  return (
    <div className="v4-page">
      <PageHeader back={{ href: '/playbook', label: 'Playbook' }} title="Download the Playbook"
        subtitle="Every page you can read, in one document. In the print window, choose Save as PDF to keep it on your phone or computer."
        actions={pages.length ? <PrintButton /> : undefined} />
      {!pages.length ? <EmptyState icon="book" title="The Playbook isn’t ready yet" text="Come back soon." /> : (
        <article className="v4-card cv4-guide pb-print pb-all">
          <h1 className="pb-print__t">{COMMUNITY_NAME} Playbook</h1>
          {newest && <p className="v4-hint">Updated {fmtDate(newest)}. The newest version is always in the portal.</p>}
          {grouped(pages).flatMap(l => l.sections.flatMap(s => s.pages.map(p => (
            <section key={p.id} className="pb-all__p">
              <p className="v4-hint">{audienceOf(l.audience).title} · {s.name}</p>
              <h2>{p.title}</h2>
              <GuideText text={p.body} linkTo={() => null} />
            </section>
          ))))}
        </article>
      )}
    </div>
  )
}
