import { redirect } from 'next/navigation'
import { Button, EmptyState, PageHeader } from '@/core/components/v4'
import { COMMUNITY_TZ } from '@/modules/m14-events/lib/calendar'
import { pickable, teamUser } from '@/modules/year/gate'
import { addDays, rhythm, YEAR_COLUMNS, type BedWeek, type YearItem } from '@/modules/year/lib'
import { loadRetreats } from '@/modules/m20-stays/lib/closed-days-server'
import YearClient from '@/modules/year/YearClient'

export const metadata = { title: 'The year' }
export const dynamic = 'force-dynamic'

/** The year in three layers: the open-space rhythm, our programs and outside organisers, with beds free (team only) */
export default async function YearPage({ searchParams }: { searchParams: Promise<{ y?: string }> }) {
  const who = await teamUser()
  if (who === 'signed-out') redirect('/auth/login?next=/calendar/year')
  if (who === 'not-team') redirect('/coming-up')

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: COMMUNITY_TZ }).format(new Date())
  const asked = Number((await searchParams).y)
  // From December on, people plan the next year
  const year = asked >= 2025 && asked <= 2100 ? asked : Number(today.slice(0, 4)) + (today.slice(5, 7) === '12' ? 1 : 0)

  // Weeks start on Monday, from the one holding 1 January
  const jan1 = `${year}-01-01`
  const monday = addDays(jan1, -((new Date(`${jan1}T00:00:00Z`).getUTCDay() + 6) % 7))
  const [items, counts, beds, events, people, retreats] = await Promise.all([
    who.db.from('year_items').select(YEAR_COLUMNS).order('starts_on', { nullsFirst: false }).order('title'),
    who.db.rpc('year_interest_counts'),
    who.db.rpc('year_beds', { p_from: monday, p_weeks: 53 }),
    who.db.from('events').select('title, starts_at').in('kind', ['daily', 'core', 'community'])
      .gte('starts_at', `${today}T00:00:00Z`).lt('starts_at', `${addDays(today, 28)}T00:00:00Z`).limit(1000),
    pickable(who.db),
    // Who has the place on held and confirmed dates, as Bookings shows it
    loadRetreats(who.db as unknown as Parameters<typeof loadRetreats>[0]),
  ])
  if (items.error) {
    return (
      <div className="v4-page">
        <PageHeader eyebrow="Calendar" title="The year" back={{ href: '/calendar', label: 'Calendar' }} />
        <EmptyState icon="calendar" title="The year isn’t set up yet" text="Its database file still has to be run: 20270216900000_protopia_year_and_core_team.sql." />
        <Button variant="quiet" href="/calendar">Open Calendar →</Button>
      </div>
    )
  }
  return (
    <YearClient
      key={year} year={year} today={today} admin={who.admin} userId={who.id}
      initial={(items.data ?? []) as YearItem[]}
      interest={Object.fromEntries(((counts.data ?? []) as { item_id: string; people: number }[]).map(c => [c.item_id, c.people]))}
      beds={(beds.data ?? []) as BedWeek[]}
      rhythm={rhythm((events.data ?? []).map(e => ({ title: e.title as string, day: (e.starts_at as string).slice(0, 10) }))).slice(0, 10)}
      people={people}
      kinds={Object.fromEntries(retreats.flatMap(r => (r.itemId ? [[r.itemId, r.kind]] : [])))}
    />
  )
}
