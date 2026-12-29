import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { teamUser } from '@/modules/year/gate'
import LightsClient from '@/modules/lights/LightsClient'
import { loadLights } from '@/modules/lights/server'

export const metadata = { title: 'Traffic lights' }
export const dynamic = 'force-dynamic'

/** The main numbers of the whole place, green, amber or red, by part and by circle (team only) */
export default async function LightsPage() {
  const who = await teamUser()
  if (who === 'signed-out') redirect('/auth/login?next=/lights')
  if (who === 'not-team') redirect('/dashboard')
  const board = await loadLights(who.db)
  if (!board) {
    return (
      <div className="v4-page">
        <PageHeader title="Traffic lights" />
        <EmptyState icon="lights" title="The traffic lights can’t be read right now" text="If they’re new here, their database file still has to be run: 20270420900000_protopia_traffic_lights.sql." />
      </div>
    )
  }
  return <LightsClient board={board} admin={who.admin} />
}
