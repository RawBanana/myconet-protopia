import { createClient } from '@/core/lib/supabase/server'
import MembersPage from '@/modules/m01-network/MembersPage'
import { peopleAccess } from '@/modules/people/board-server'
import { PeopleTabs } from '@/modules/people/PeopleTabs'

/** People › Community: what members see of each other. For the team it's a tab beside Who's who (/people) */
export default async function CommunityPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const access = await peopleAccess(supabase, user?.id ?? null)
  return <MembersPage tabs={access ? <PeopleTabs on="community" cook={!access.host} /> : undefined} />
}
