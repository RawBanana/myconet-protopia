import type { SupabaseClient } from '@supabase/supabase-js'
import { PageHeader, EmptyState } from '@/core/components/v4'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { createClient } from '@/core/lib/supabase/server'
import { STAY_SETTINGS } from '@/modules/m20-stays/lib/config'
import { VisitCount } from '@/modules/m20-stays/book/VisitCount'
import { publicBookingOpen } from '@/modules/m20-stays/lib/guard'
import type { ComingItem } from '@/modules/year/lib'
import { ComingUp } from '@/modules/year/ComingUp'

export const metadata = { title: 'Coming up', description: `Programs and events at ${COMMUNITY_NAME}, and ideas you can say yes to` }
export const dynamic = 'force-dynamic'

/** Public: confirmed programs and events, and the ideas the team is testing with an "I'm interested" button */
export default async function ComingUpPage() {
  const supabase = await createClient()
  const [{ data: { user } }, { data }] = await Promise.all([
    supabase.auth.getUser(),
    (supabase as unknown as SupabaseClient).rpc('coming_up'),
  ])
  const items = (data ?? []) as ComingItem[]
  return (
    <div className="v4-page">
      {!user && <VisitCount id={STAY_SETTINGS?.googleAnalyticsId ?? ''} />}
      <PageHeader eyebrow={COMMUNITY_NAME} title="Coming up" subtitle="Programs and events you can join, and ideas we’ll run if enough people want them." />
      {items.length
        ? <ComingUp items={items} email={user?.email ?? null} siteKey={!user && publicBookingOpen() ? STAY_SETTINGS?.turnstileSiteKey ?? '' : ''} canAnswer={!!user || publicBookingOpen()} />
        : <EmptyState icon="calendar" title="Nothing announced yet" text="New programs show here as soon as their dates are set." action={{ href: '/calendar', label: 'Open Calendar' }} />}
    </div>
  )
}
