/**
 * People, seen through each team's glasses. One list of people (the person record: a profile, with everything that points
 * at it), and a lens per team: which columns it shows and which questions it answers at the top. Plain functions, so the
 * page and the tests decide the same way. Tests: lenses.test.ts.
 *
 * What someone may see is decided before this: board-server.ts reads with the viewer's own session, so a part the
 * database doesn't give them (money, phone, laundry) is null here and its lens isn't offered.
 */

/** away: has a place here, but isn't here today (time away, or not one of their weekdays) */
export type Where = 'here' | 'away' | 'coming' | 'asking' | 'left' | 'none'

export interface BoardDuty { day: string; name: string; section: 'meal' | 'crew' | 'role'; dutyId?: string }

export interface BoardPerson {
  /** In the address of their page: the profile's id, or `s-<stay_people.id>` for someone with no profile yet */
  id: string
  profileId: string | null
  username: string | null
  name: string
  avatar: string | null
  where: Where
  /** The stay's status, one of m20-stays › STATUSES; null without a stay */
  status: string | null
  /** The team's word over the bookings (presence) */
  away: boolean
  /** Away today: their next day here, when it's within a month */
  back: string | null
  /** "Volunteer", "Guest", "Team"… */
  type: string | null
  /** The bed's short name (D1-1), else the room's name */
  bed: string | null
  from: string | null
  to: string | null
  /** No fixed end: `to` is only the latest they'd leave */
  ongoing: boolean
  stayId: string | null
  stays: number
  /** Children on their stay (they eat too, and have no row of their own) */
  children: number
  circles: string[]
  /** null: not readable for this viewer */
  food: null | { answered: boolean; diet: string[]; other: string | null; allergies: string | null }
  /** This week from today; null: the schedule is off */
  duties: BoardDuty[] | null
  /** Team only */
  rota: null | { on: boolean; max: number | null; light: boolean }
  /** Off or away on the schedule, the period that touches the coming week */
  off: null | { kind: 'off' | 'away'; from: string; to: string }
  laundry: null | { waiting: number; waitingSince: string | null; owed: number; currency: string; last: string | null }
  money: null | { total: number | null; paid: number; due: number | null; currency: string; elsewhere: boolean; estimate: boolean; toCheck: boolean }
  contact: null | { phone: string | null; email: string | null; noWhatsapp: boolean }
  next: string | null
  nextOn: string | null
}

export type LensKey = 'hosting' | 'kitchen' | 'schedule' | 'laundry' | 'money'
export type Column = 'where' | 'type' | 'bed' | 'dates' | 'next' | 'contact' | 'diet' | 'allergies' | 'meals' | 'duties' | 'rota' | 'off'
  | 'laundryWaiting' | 'laundryOwed' | 'laundryLast' | 'total' | 'paid' | 'due'

export interface Question {
  key: string
  label: string
  /** Who counts; the number opens exactly these people */
  who: (p: BoardPerson, today: string) => boolean
  /** Shown instead of how many people: an amount, or the people plus their children */
  value?: (list: BoardPerson[]) => string
  /** Something to do about when it isn't zero */
  alert?: boolean
}

export interface Lens { key: LensKey; label: string; columns: Column[]; questions: Question[]; needs?: keyof Pick<BoardPerson, 'food' | 'duties' | 'laundry' | 'money' | 'contact'> }

const DAY = 86400000
export const daysTo = (d: string | null, today: string): number | null =>
  d ? Math.round((Date.parse(`${d.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY) : null
const within = (d: string | null, today: string, n: number) => { const x = daysTo(d, today); return x !== null && x >= 0 && x <= n }

const offToday = (p: BoardPerson, today: string) => p.off?.kind === 'away' && p.off.from <= today && p.off.to >= today
/** On site and not away for a while: who the kitchen cooks for today */
export const eats = (p: BoardPerson, today: string) => p.where === 'here' && !offToday(p, today)
export const hasAllergy = (p: BoardPerson) => {
  const a = p.food?.allergies?.trim().toLowerCase()
  return !!a && !['none', 'no', 'n/a', '-'].includes(a)
}
const diet = (d: string) => (p: BoardPerson, today: string) => eats(p, today) && !!p.food?.diet.includes(d)
const leavesSoon = (p: BoardPerson, today: string, n: number) => p.where === 'here' && !p.ongoing && within(p.to, today, n)

export const sums = (list: BoardPerson[], of: (p: BoardPerson) => { amount: number; currency: string } | null): string => {
  const by = new Map<string, number>()
  for (const p of list) { const x = of(p); if (x && x.amount) by.set(x.currency, (by.get(x.currency) ?? 0) + x.amount) }
  return [...by].map(([c, n]) => amount(n, c)).join(' + ') || amount(0, 'USD')
}
export const amount = (n: number, currency: string) => {
  const whole = Math.abs(n - Math.round(n)) < 0.005
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(n) } catch { return `${currency} ${n}` }
}

export const LENSES: Lens[] = [
  { key: 'hosting', label: 'Hosting', needs: 'contact', columns: ['where', 'type', 'bed', 'dates', 'contact', 'next'], questions: [
    { key: 'here', label: 'Here now', who: p => p.where === 'here' },
    { key: 'arriving', label: 'Arriving in 7 days', who: (p, t) => p.where === 'coming' && within(p.from, t, 7) },
    { key: 'leaving', label: 'Leaving in 7 days', who: (p, t) => leavesSoon(p, t, 7) },
    { key: 'asking', label: 'Asking to stay', who: p => p.where === 'asking', alert: true },
    { key: 'nobed', label: 'Coming with no bed', who: p => p.where === 'coming' && !p.bed, alert: true },
    { key: 'overdue', label: 'Past their last night', who: (p, t) => p.where === 'here' && !!p.stayId && !p.ongoing && !!p.to && p.to < t, alert: true },
  ] },
  { key: 'kitchen', label: 'Kitchen', needs: 'food', columns: ['where', 'diet', 'allergies', 'meals', 'dates'], questions: [
    { key: 'eating', label: 'Eating today', who: eats, value: l => String(l.reduce((n, p) => n + 1 + p.children, 0)) },
    { key: 'vegetarian', label: 'Vegetarian', who: diet('vegetarian') },
    { key: 'vegan', label: 'Vegan', who: diet('vegan') },
    { key: 'gluten', label: 'Gluten-free', who: diet('gluten_free') },
    { key: 'dairy', label: 'Dairy-free', who: diet('dairy_free') },
    { key: 'allergy', label: 'Allergies', who: (p, t) => eats(p, t) && hasAllergy(p), alert: true },
    { key: 'noanswer', label: 'Haven’t told us', who: (p, t) => eats(p, t) && !p.food?.answered, alert: true },
  ] },
  { key: 'schedule', label: 'Schedule', needs: 'duties', columns: ['type', 'duties', 'rota', 'off', 'dates'], questions: [
    { key: 'busy', label: 'On duty this week', who: p => !!p.duties?.length },
    { key: 'free', label: 'Here with nothing to do', who: p => p.where === 'here' && !p.duties?.length && p.rota?.on !== false && !p.off },
    { key: 'off', label: 'Off or away', who: p => !!p.off },
    { key: 'notrota', label: 'Not on the rota', who: p => p.where === 'here' && p.rota?.on === false },
  ] },
  { key: 'laundry', label: 'Laundry', needs: 'laundry', columns: ['bed', 'laundryWaiting', 'laundryOwed', 'laundryLast', 'dates'], questions: [
    { key: 'waiting', label: 'Waiting to be weighed', who: p => !!p.laundry?.waiting, value: l => String(l.reduce((n, p) => n + (p.laundry?.waiting ?? 0), 0)) },
    { key: 'owed', label: 'Still to pay', who: p => !!p.laundry?.owed, value: l => sums(l, p => p.laundry && { amount: p.laundry.owed, currency: p.laundry.currency }) },
    { key: 'leavingowed', label: 'Leaving in 3 days, not paid', who: (p, t) => leavesSoon(p, t, 3) && !!p.laundry?.owed, alert: true },
  ] },
  { key: 'money', label: 'Money', needs: 'money', columns: ['where', 'total', 'paid', 'due', 'laundryOwed', 'dates'], questions: [
    { key: 'due', label: 'Still to pay', who: owes, value: l => sums(l, p => p.money && { amount: p.money.due ?? 0, currency: p.money.currency }) },
    { key: 'check', label: 'Payments to check', who: p => !!p.money?.toCheck, alert: true },
    { key: 'leavingdue', label: 'Leaving in 7 days, not paid', who: (p, t) => leavesSoon(p, t, 7) && owes(p), alert: true },
    { key: 'nototal', label: 'Here with no price agreed', who: p => p.where === 'here' && !!p.stayId && !!p.money && !p.money.elsewhere && p.money.total === null },
  ] },
]
function owes(p: BoardPerson) { return ['here', 'away', 'coming'].includes(p.where) && (p.money?.due ?? 0) > 0 }

/** The lenses there is something to see through: a lens whose data the viewer may not read isn't offered */
export const lensesFor = (people: BoardPerson[], allowed: Partial<Record<LensKey, boolean>>): Lens[] =>
  LENSES.filter(l => allowed[l.key] && (!l.needs || !people.length || people.some(p => p[l.needs!] !== null)))

export const WHERE_LABEL: Record<Where, string> = { here: 'Here now', away: 'Away today', coming: 'Coming', asking: 'Asking', left: 'Left', none: 'No stay' }
export const WHERES: Where[] = ['here', 'away', 'coming', 'asking', 'left', 'none']

/** Here first (who leaves soonest on top), then who comes next, then who asks, then who left last */
export function inOrder(a: BoardPerson, b: BoardPerson): number {
  const w = WHERES.indexOf(a.where) - WHERES.indexOf(b.where)
  if (w) return w
  if (a.where === 'here') { const x = a.ongoing ? '9999' : a.to ?? '9999', y = b.ongoing ? '9999' : b.to ?? '9999'; if (x !== y) return x < y ? -1 : 1 }
  if (a.where === 'left' && a.to !== b.to) return (b.to ?? '').localeCompare(a.to ?? '')
  if ((a.where === 'coming' || a.where === 'asking') && a.from !== b.from) return (a.from ?? '9999').localeCompare(b.from ?? '9999')
  return a.name.localeCompare(b.name)
}

export function matches(p: BoardPerson, q: string): boolean {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = [p.name, p.username, p.bed, p.type, ...p.circles, p.contact?.phone, p.contact?.phone?.replace(/\D/g, ''), p.contact?.email, ...(p.duties ?? []).map(d => d.name)].filter(Boolean).join(' ').toLowerCase()
  return words.every(w => hay.includes(w))
}

const BOOKED = ['confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site']
const ASKING = ['lead', 'new', 'talking', 'call_booked', 'waiting_list']
/** Here by their stay or the team's word, but not today: the schedule knows who is away and who is only here some weekdays */
export const whereToday = (where: Where, on: { here?: boolean } | undefined): Where => (where === 'here' && on?.here === false ? 'away' : where)

/**
 * Where someone is, one answer for every page: the team's word first (presence), then the dates of a booked stay, as
 * the database's private.on_site_now() counts them. A stay still at On site after its last night stays "here" until
 * someone marks it Departed, so nobody disappears while their bed is still theirs.
 */
export function whereOf(stay: { stage: string; checkIn: string | null; checkOut: string | null } | null, presence: 'on_site' | 'away' | 'test' | null, today: string): Where {
  if (presence === 'on_site') return 'here'
  if (!stay) return 'none'
  if (ASKING.includes(stay.stage)) return 'asking'
  if (stay.stage === 'left') return 'left'
  if (!BOOKED.includes(stay.stage)) return 'none'
  if (presence !== 'away' && (stay.stage === 'on_site' || (stay.checkIn && stay.checkIn <= today && (!stay.checkOut || stay.checkOut > today)))) return 'here'
  if (stay.checkIn && stay.checkIn > today) return 'coming'
  return stay.checkOut && stay.checkOut <= today ? 'left' : stay.checkIn ? 'none' : 'coming'
}

/** A stay that says nothing about today for someone the team marked On site: closed, over, or never booked */
export const staleStay = (stage: string) => !BOOKED.includes(stage) && !ASKING.includes(stage)

/** Laundry still to do or to pay. `out` (at the laundry) counts as waiting; once `billed`, it is owed through the stay */
export const laundryOpen = (status: string) => ['requested', 'out', 'owed'].includes(status)

/** Which person a laundry request belongs to: who asked, else their phone, else who sleeps in that room now */
export function ownerOf<T extends { id: string; profileId: string | null; phone: string; roomKeys: string[]; here: boolean }>(
  r: { profile_id: string | null; contact_phone: string | null; room_key: string | null }, people: T[]): T | null {
  if (r.profile_id) return people.find(p => p.profileId === r.profile_id) ?? null
  const phone = (r.contact_phone ?? '').replace(/\D/g, '')
  const byPhone = phone.length >= 7 ? people.find(p => p.phone === phone) : undefined
  if (byPhone) return byPhone
  // A room two people share doesn't say whose laundry it is
  const inRoom = r.room_key ? people.filter(p => p.here && p.roomKeys.includes(r.room_key!)) : []
  return inRoom.length === 1 ? inRoom[0] : null
}
