import { notFound, redirect } from 'next/navigation'
import { PageHeader } from '@/core/components/v4'
import { grouped } from '@/modules/playbook/lib'
import { listPages, listVersions, playbookViewer } from '@/modules/playbook/store'
import PlaybookEditor from '@/modules/playbook/PlaybookEditor'
import '@/modules/m17-org/circles-v4.css'
import '@/modules/playbook/playbook.css'

export const dynamic = 'force-dynamic'

/** Write a page (?page=<slug>) or a new one. Admins only; the API and the database check again. */
export default async function EditPlaybookPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page: slug } = await searchParams
  const who = await playbookViewer()
  if (!who) notFound()
  if (!who.signedIn) redirect(`/auth/login?next=${encodeURIComponent(`/playbook/edit${slug ? `?page=${slug}` : ''}`)}`)
  if (!who.admin) notFound()
  const pages = await listPages(who.db)
  const page = slug ? pages.find(p => p.slug === slug) : undefined
  if (slug && !page) notFound()
  const sections = [...new Set(grouped(pages).flatMap(l => l.sections.map(s => s.name)))]
  return (
    <div className="v4-page">
      <PageHeader back={page ? { href: `/playbook/${page.slug}`, label: page.title } : { href: '/playbook', label: 'Playbook' }} title={page ? 'Edit page' : 'New page'} />
      <PlaybookEditor key={page?.updated_at ?? 'new'} page={page ?? null} sections={sections} slugs={pages.map(p => p.slug)}
        lastSort={Math.max(0, ...pages.map(p => p.sort))} versions={page ? await listVersions(who.db, page.id) : []} />
    </div>
  )
}
