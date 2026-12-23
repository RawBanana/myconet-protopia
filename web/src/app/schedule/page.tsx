import { notFound, redirect } from 'next/navigation'
import { scheduleUser } from '@/modules/schedule/gate'
import {
  addDays, DEFAULT_SETTINGS, isDay, mondayOf, readDaysOff, readDuties, readPeopleOn, readTypeRules, readHeadcount, readFood, readOnSite, readRegulars, readSettings, readWeek, readWeeks, readCrewSizes, readWeekPlan, readWeekReview,
  weekDays, type DayOff, type Duty, type Here, type PersonOn, type TypeRule, type Headcount, type FoodNeed, type Regular, type Settings, type Slot, type Week, type WeekPlan, type WeekReview,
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
  let duties: Duty[] = [], regulars: Regular[] = [], slots: Slot[] = [], onSite: Here[] = [], weeks: Week[] = [], daysOff: DayOff[] = [], rules: TypeRule[] = [], people: PersonOn[] = [], heads: Headcount[] = [], food: FoodNeed[] = [], myAway: DayOff[] = []
  let sizes: Record<string, number> = {}, plan: WeekPlan | null = null, review: WeekReview | null = null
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
      // Where the week's hands go, and where last week's went
      ;[plan, review] = await Promise.all([
        readWeekPlan(who.db, week).catch(() => null),
        readWeekReview(who.db, addDays(week, -7)).catch(() => null),
      ])
    }
    sizes = await readCrewSizes(who.db, week).catch(() => ({}))
    // How many eat each day, and who needs what today (only the kitchen, the team and today's cooks get names)
    ;[heads, food, myAway] = await Promise.all([
      readHeadcount(who.db, week, weekDays(week)[6]).catch(() => [] as Headcount[]),
      readFood(who.db, who.today).catch(() => [] as FoodNeed[]),
      readDaysOff(who.db, who.today, addDays(who.today, 400)).then(xs => xs.filter(x => x.profile_id === who.id && x.kind === 'away')).catch(() => [] as DayOff[]),
    ])
    duties = d; regulars = r; slots = w.slots; status = w.week?.status ?? null; onSite = here; weeks = ws; daysOff = off
  } catch (e) { error = e instanceof Error ? e.message : 'Could not read the schedule.' }

  return <SchedulePage team={who.team} today={who.today} thisWeek={thisWeek} week={week} settings={settings}
    duties={duties} regulars={regulars} slots={slots} status={status} onSite={onSite} weeks={weeks} daysOff={daysOff} rules={rules} people={people} heads={heads} food={food} myAway={myAway} sizes={sizes} plan={plan} review={review} initialError={error} />
}
