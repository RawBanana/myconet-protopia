import { createClient } from '@/core/lib/supabase/server'
import { loadBoard, peopleAccess } from '@/modules/people/board-server'
import { lensesFor } from '@/modules/people/lenses'
import PeopleBoard from '@/modules/people/PeopleBoard'
import { STAY_SETTINGS } from '@/modules/m20-stays/lib/config'
import MembersPage from '@/modules/m01-network/MembersPage'

export const dynamic = 'force-dynamic'

/**
 * People: the one place for people. The team sees Who's who, a row per person through their team's glasses (hosting,
 * kitchen, schedule, laundry, money); everyone else the community, as Members was.
 */
export default async function PeoplePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const access = await peopleAccess(supabase, user?.id ?? null)
  if (!access) return <div className="v4-members"><MembersPage /></div>
  const board = await loadBoard(supabase, access)
  return <PeopleBoard people={board.people} today={board.today} lenses={lensesFor(board.people, access.lenses).map(l => l.key)} cook={!access.host} loose={board.loose.length}
    panels={board.panels} ctx={{ access: { host: access.host, admin: access.admin }, today: board.today, meetLink: STAY_SETTINGS?.meetLink ?? '', holdDays: STAY_SETTINGS?.holdDays ?? 3 }} />
}
