import type { SupabaseClient } from '@supabase/supabase-js'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { createClient } from '@/core/lib/supabase/server'
import { stayAccess } from '@/modules/m20-stays/lib/server'
import { addDays, mondayOf, todayIn } from '@/modules/schedule/store'
import { COMMUNITY_TZ, fromWall } from '@/modules/m14-events/lib/calendar'
import { COLUMNS, MIGRATION, type Session } from '@/modules/regular/lib'
import { RegularWeek, type OneOff } from '@/modules/regular/RegularWeek'

export const metadata = { title: 'The regular week', description: `What happens every week at ${COMMUNITY_NAME}` }
export const dynamic = 'force-dynamic'

/**
 * The regular week: the standing things that happen every week, in one picture (Roux, 28 Dec 2026). Public, like the
 * calendar; the database keeps members-only rows and suggestions from anyone else. The team changes it in place.
 */
export default async function RegularWeekPage() {
  const supabase = await createClient()
  const db = supabase as unknown as SupabaseClient
  const today = todayIn(COMMUNITY_TZ)
  const monday = mondayOf(today)
  const [{ data: { user } }, { data, error }, { data: events }] = await Promise.all([
    supabase.auth.getUser(),
    db.from('regular_sessions').select(COLUMNS),
    // This week's dated events; the daily kind (meals, movement, focus hours) is the regular week itself
    supabase.from('events').select('id, title, starts_at, all_day').in('kind', ['core', 'community'])
      .gte('starts_at', fromWall(`${today}T00:00`).toISOString()).lt('starts_at', fromWall(`${addDays(monday, 7)}T00:00`).toISOString()).order('starts_at').limit(100),
  ])
  if (error) {
    return (
      <div className="v4-page">
        <PageHeader eyebrow="Calendar" title="The regular week" back={{ href: '/calendar', label: 'Calendar' }} />
        <EmptyState icon="calendar" title="The regular week isn’t set up yet" text={`Its database file still has to be run: ${MIGRATION}.`} action={{ href: '/calendar', label: 'Open Calendar' }} />
      </div>
    )
  }
  const access = user ? await stayAccess(supabase, user.id) : null
  return <RegularWeek sessions={(data ?? []) as Session[]} events={(events ?? []) as OneOff[]} today={today} team={!!access && (access.admin || access.host)} />
}
