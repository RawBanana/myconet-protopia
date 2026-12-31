import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { isMarketingTeam } from '@/modules/marketing/assets'
import { createClient } from '@/core/lib/supabase/server'
import GrowthPage from '@/modules/growth/GrowthPage'
import { loadGrowth } from '@/modules/growth/server'

export const metadata = { title: 'Growth' }
export const dynamic = 'force-dynamic'

/** Who comes in, who leaves, where they came from and which link brought them (admins and circle leads) */
export default async function Page() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login?next=/growth')
  const [{ data: me }, growth] = await Promise.all([supabase.from('user_profiles').select('role').eq('id', user.id).maybeSingle(), loadGrowth(supabase)])
  if (!isMarketingTeam(me?.role ?? '')) redirect('/dashboard')
  if (!growth) {
    return (
      <div className="v4-page">
        <PageHeader title="Growth" />
        <EmptyState icon="sprout" title="The numbers can’t be read right now" text="If this page is new here, its database file still has to be run: 20270509900000_protopia_growth.sql." />
      </div>
    )
  }
  return <GrowthPage growth={growth} app={(process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/, '')} />
}
