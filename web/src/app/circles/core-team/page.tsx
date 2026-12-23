import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { COMMUNITY_TZ } from '@/modules/m14-events/lib/calendar'
import { pickable, teamUser } from '@/modules/year/gate'
import { addDays } from '@/modules/year/lib'
import type { CoreRole, Gap, Part, RolePlace } from '@/modules/core-team/lib'
import CoreTeam from '@/modules/core-team/CoreTeam'

export const metadata = { title: 'Core team' }
export const dynamic = 'force-dynamic'

/** How far ahead cover is checked */
const DAYS = 180

/** Who holds each core team role, who can stand in, and when nobody on site would cover it (team only) */
export default async function CoreTeamPage() {
  const who = await teamUser()
  if (who === 'signed-out') redirect('/auth/login?next=/circles/core-team')
  if (who === 'not-team') redirect('/circles')
  const [roles, named, cover, people] = await Promise.all([
    who.db.from('core_roles').select('id, name, what, place, backups_wanted, agreed').order('sort').order('name'),
    who.db.from('core_role_people').select('role_id, profile_id, name, part'),
    who.db.rpc('core_cover', { p_days: DAYS }),
    pickable(who.db),
  ])
  if (roles.error) {
    return (
      <div className="v4-page">
        <PageHeader eyebrow="Circles" title="Core team" back={{ href: '/circles', label: 'Circles' }} />
        <EmptyState icon="users" title="The core team page isn’t set up yet" text="Its database file still has to be run: 20270216900000_protopia_year_and_core_team.sql." />
      </div>
    )
  }
  const order: Part[] = ['lead', 'backup', 'helps']
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: COMMUNITY_TZ }).format(new Date())
  const list: CoreRole[] = (roles.data ?? []).map(r => ({
    id: r.id as string, name: r.name as string, what: r.what as string | null, place: r.place as RolePlace,
    backups_wanted: r.backups_wanted as number, agreed: r.agreed as boolean,
    people: (named.data ?? []).filter(p => p.role_id === r.id)
      .map(p => ({ profile_id: p.profile_id as string | null, part: p.part as Part, name: people.find(x => x.id === p.profile_id)?.name ?? (p.name as string | null) ?? 'Someone' }))
      .sort((a, b) => order.indexOf(a.part) - order.indexOf(b.part) || a.name.localeCompare(b.name)),
  }))
  return <CoreTeam roles={list} gaps={(cover.data ?? []) as Gap[]} coverOk={!cover.error} lastDay={addDays(today, DAYS - 1)} people={people} admin={who.admin} />
}
