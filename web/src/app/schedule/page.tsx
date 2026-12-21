import { notFound, redirect } from 'next/navigation'
import { scheduleUser } from '@/modules/schedule/gate'
import {
  addDays, DEFAULT_SETTINGS, isDay, mondayOf, readDaysOff, readDuties, readPeopleOn, readTypeRules, readOnSite, readRegulars, readSettings, readWeek, readWeeks,
  weekDays, type DayOff, type Duty, type Here, type PersonOn, type TypeRule, type Regular, type Settings, type Slot, type Week,
} from '@/modules/schedule/store'
import SchedulePage from '@/modules/schedule/SchedulePage'

export const dynamic = 'force-dynamic'

/**
 * The weekly schedule: the kitchen whiteboard in the portal. Everyone signed in sees this week and the weeks ahead
 * (meals, the cleaning crew, the roles) and who is on site each day; the team edits cells, rebuilds and publishes a
 * week, and changes the duties and standing assignments.
 */
export default async function Schedule({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const who = await scheduleUser()
  if (who === 'off') notFound()
  if (who === 'signed-out') redirect('/auth/login?next=/schedule')

  const { week: asked } = await searchParams
  const thisWeek = mondayOf(who.today)
  const week = mondayOf(isDay(asked) ? asked : who.today)

  let settings: Settings = DEFAULT_SETTINGS
  let duties: Duty[] = [], regulars: Regular[] = [], slots: Slot[] = [], onSite: Here[] = [], weeks: Week[] = [], daysOff: DayOff[] = [], rules: TypeRule[] = [], people: PersonOn[] = []
  let status: Week['status'] | null = null
  let error = ''
  try {
    settings = await readSettings(who.db)
    const last = addDays(thisWeek, 7 * settings.weeks_ahead)
    const [d, r, w, here, ws, off] = await Promise.all([
      readDuties(who.db), readRegulars(who.db), readWeek(who.db, week),
      readOnSite(who.db, week, weekDays(week)[6]), readWeeks(who.db, addDays(thisWeek, -7), last),
      readDaysOff(who.db, who.team && who.today < week ? who.today : week, who.team ? addDays(last, 6) : weekDays(week)[6]),
    ])
    if (who.team) {
      const day = week > who.today ? week : who.today
      ;[rules, people] = await Promise.all([readTypeRules(who.db), readPeopleOn(who.db, day)]).catch(() => [[], []] as [TypeRule[], PersonOn[]])
    }
    duties = d; regulars = r; slots = w.slots; status = w.week?.status ?? null; onSite = here; weeks = ws; daysOff = off
  } catch (e) { error = e instanceof Error ? e.message : 'Could not read the schedule.' }

  return <SchedulePage team={who.team} today={who.today} thisWeek={thisWeek} week={week} settings={settings}
    duties={duties} regulars={regulars} slots={slots} status={status} onSite={onSite} weeks={weeks} daysOff={daysOff} rules={rules} people={people} initialError={error} />
}
