/**
 * The shortest stay (instance config stays.minStay: { nights, refuse }): two weeks at Protopia, camping any length.
 * `refuse` false: someone can still ask for less, the dates step says the team decides, and the team sees it on the
 * request. `refuse` true: the form and the server turn shorter requests down. Stays the team adds, and dates a stay has
 * already, are never held to it.
 */

export interface MinStay { nights: number; refuse: boolean }
interface Dates { checkIn: string | null; checkOut: string | null }

const count = ({ checkIn, checkOut }: Dates) => (checkIn && checkOut ? Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86400000) : 0)

/** "two weeks", "10 nights" */
export function minWords(n: number): string {
  if (n % 7) return `${n} ${n === 1 ? 'night' : 'nights'}`
  return ({ 7: 'a week', 14: 'two weeks', 21: 'three weeks', 28: 'four weeks' } as Record<number, string>)[n] ?? `${n / 7} weeks`
}

/** These dates are under the shortest stay (never for a campsite, or before both days are picked) */
export function isShort(rule: MinStay, d: Dates, camping: boolean): boolean {
  const n = count(d)
  return rule.nights > 0 && !camping && n > 0 && n < rule.nights
}

/** Under the calendar, before they pick; '' when there's no rule */
export function minStayNote(rule: MinStay): string {
  if (!(rule.nights > 0)) return ''
  return `Stays are ${minWords(rule.nights)} or more, except camping.${rule.refuse ? '' : ' You can ask for a shorter one, and the team decides.'}`
}

/** In its place, once they picked fewer nights and may still ask */
export const minStayAsk = (rule: MinStay) => `Stays are ${minWords(rule.nights)} or more, except camping. This one is shorter, so the team decides if it works: send your request and they’ll tell you.`

/** Why these dates can't be asked for, in words for the guest; '' when they can. `had`: the dates a request has already */
export function minStayProblem(rule: MinStay, d: Dates, camping: boolean, had?: Dates): string {
  if (!rule.refuse || !isShort(rule, d, camping)) return ''
  if (had && had.checkIn === d.checkIn && had.checkOut === d.checkOut) return ''
  return `Stays are ${minWords(rule.nights)} or more, except camping. Pick a later day to leave.`
}

/** For the team: a request nobody has answered yet that asks for less. Not one they added themselves */
export function shortRequest(rule: MinStay, s: { stage: string; entered_via: string; check_in: string | null; check_out: string | null }, camping: boolean): boolean {
  return ['new', 'talking', 'call_booked', 'waiting_list'].includes(s.stage) && s.entered_via !== 'hand'
    && isShort(rule, { checkIn: s.check_in, checkOut: s.check_out }, camping)
}
export const minStayTeam = (rule: MinStay) => `Under ${minWords(rule.nights)}, the shortest stay: you decide.`
