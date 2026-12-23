/** Camping's own rules in the booking: where the tent goes, days of notice, and the limit on campers a night */

/** Where they'd like their tent, in the words of the form and of the team's screens */
export const CAMP_SPOTS = {
  choose: 'I’ll choose when I arrive',
  suggest: 'Suggest a spot for me',
  forest: 'In the forest',
} as const
export type CampSpot = keyof typeof CAMP_SPOTS
export const isCampSpot = (v: unknown): v is CampSpot => typeof v === 'string' && Object.hasOwn(CAMP_SPOTS, v)

export interface CampRules {
  /** The first day someone can arrive, YYYY-MM-DD */
  first: string
  noticeDays: number
  /** Room for this many more people, on the nights that have campers already */
  room: { night: string; room: number }[]
}

const nextDay = (day: string, n = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
export const firstCampDay = (today: string, noticeDays: number) => nextDay(today, noticeDays)

/** The nights nobody new can camp, in the shape of held nights: those inside the notice and those at the limit */
export function campClosed(rules: CampRules, today: string): { starts_at: string; ends_at: string }[] {
  const held = (a: string, b: string) => ({ starts_at: `${a}T00:00:00`, ends_at: `${b}T00:00:00` })
  return [
    ...(rules.first > today ? [held(today, rules.first)] : []),
    ...rules.room.filter(r => r.room < 1).map(r => held(r.night, nextDay(r.night))),
  ]
}

/** What stands in the way of this many people camping on these dates, in words for the guest; '' when nothing */
export function campProblem(rules: CampRules, people: number, capacity: number | null, checkIn: string | null, checkOut: string | null): string {
  if (capacity && people > capacity) return `This campsite is for up to ${capacity} people. Choose a larger one, or book another for the rest.`
  if (!checkIn || !checkOut) return ''
  if (checkIn < rules.first) return `Camping needs ${rules.noticeDays} ${rules.noticeDays === 1 ? 'day' : 'days'} of notice: the first night you can book is ${dayWords(rules.first)}.`
  const nights = rules.room.filter(r => r.night >= checkIn && r.night < checkOut)
  const least = nights.length ? Math.min(...nights.map(r => r.room)) : Infinity
  if (people > least) return least < 1 ? 'Camping is full on some of those nights. Pick other dates.' : `There is only room for ${least} more ${least === 1 ? 'camper' : 'campers'} on some of those nights. Pick other dates, or come with fewer people.`
  return ''
}
const dayWords = (day: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
