/**
 * Groups who come for days of their own, such as a retreat, on Bookings: seen, named and managed where
 * rooms are given out. Nothing is kept twice: a retreat is an outside organiser's dates in The
 * year (public.year_items, held or confirmed). `whole_place` true closes the place to new requests on its nights
 * (closed-days.ts), false says it runs alongside co-living, and empty that nobody has decided. A calendar event with "No other guests on these days" counts as one too. Who comes for it is any stay
 * of the type Event on those nights.
 */
import { closedByEvent } from './closed-days.ts'

export interface YearRow {
  id: string; title: string; layer: string; status: string; starts_on: string | null; ends_on: string | null
  people: number | null; lead_name: string | null; price: string | null; notes: string | null; event_id: string | null
  /** Empty = not decided (20270503900000_protopia_whole_place_undecided.sql) */
  whole_place?: boolean | null
}
export interface EventRow { id: string; title: string; starts_at: string; ends_at: string | null }

/** Who has the place on its nights: only them, them and the people who live here or stay anyway, or not decided */
export type Kind = 'whole' | 'beside' | 'open'
export const KIND = {
  whole: { label: 'Whole place', icon: 'lock' },
  beside: { label: 'Alongside co-living', icon: 'users' },
  open: { label: 'Not decided yet', icon: 'help' },
} as const
export const wholePlace = (k: Kind) => (k === 'open' ? null : k === 'whole')

export interface Retreat {
  key: string
  title: string
  /** Its nights: the first, and the day after the last one (someone else can arrive then) */
  from: string; to: string
  /** The last day as people say it */
  last: string
  kind: Kind
  /** kind is 'whole': its nights are closed to everyone else */
  whole: boolean
  status: 'held' | 'confirmed'
  /** Its row in The year; null for a calendar event only */
  itemId: string | null
  /** The calendar event that closes the days */
  eventId: string | null
  people: number | null; lead: string | null; price: string | null; notes: string | null
}

const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The retreats not over yet, in order. `events`: only those that close their days */
export function retreatsFrom(items: YearRow[], events: EventRow[], timeZone: string, today: string): Retreat[] {
  const closing = events.map(e => ({ e, days: closedByEvent(e, timeZone) })), used = new Set<string>()
  const out: Retreat[] = []
  for (const i of items) {
    if ((i.status !== 'held' && i.status !== 'confirmed') || !i.starts_on || !i.ends_on) continue
    const own = { from: i.starts_on, to: plus(i.ends_on, 1) }
    // Linked, or the same name on overlapping days: one retreat, not two
    const ev = closing.find(c => c.e.id === i.event_id) ?? closing.find(c => !used.has(c.e.id) && plain(c.e.title) === plain(i.title) && c.days.from < own.to && own.from < c.days.to)
    if (i.layer !== 'outside' && !i.whole_place && !ev) continue
    if (ev) used.add(ev.e.id)
    const days = ev?.days ?? own
    const kind: Kind = i.whole_place || ev ? 'whole' : i.whole_place === false ? 'beside' : 'open'
    out.push({ key: i.id, title: i.title, ...days, last: plus(days.to, -1), kind, whole: kind === 'whole', status: i.status, itemId: i.id, eventId: ev?.e.id ?? null, people: i.people, lead: i.lead_name, price: i.price, notes: i.notes })
  }
  for (const { e, days } of closing) {
    if (!used.has(e.id)) out.push({ key: e.id, title: e.title, ...days, last: plus(days.to, -1), kind: 'whole', whole: true, status: 'confirmed', itemId: null, eventId: e.id, people: null, lead: null, price: null, notes: null })
  }
  return out.filter(r => r.to > today).sort((a, b) => a.from.localeCompare(b.from) || a.title.localeCompare(b.title))
}

export interface Staying {
  stayId: string; name: string; people: number; from: string; to: string
  /** Every night of theirs in the retreat has a room */
  room: string | null; roomed: boolean
  type: string | null
  request: boolean
}
export interface RetreatPeople { guests: Staying[]; others: Staying[]; team: Staying[]; asking: Staying[] }

/** Who is there on its nights: those who come for it, other guests, the team who live here, and requests */
export function whoIsThere(r: Pick<Retreat, 'from' | 'to'>, stays: Staying[]): RetreatPeople {
  const here = stays.filter(s => s.from < r.to && s.to > r.from)
  const booked = here.filter(s => !s.request)
  return {
    guests: here.filter(s => s.type === 'event'),
    others: booked.filter(s => s.type !== 'event' && s.type !== 'team' && s.type !== 'staff'),
    team: booked.filter(s => s.type === 'team' || s.type === 'staff'),
    asking: here.filter(s => s.request && s.type !== 'event'),
  }
}
export const heads = (list: { people: number }[]) => list.reduce((n, s) => n + s.people, 0)

/** The first retreat with the whole place that these dates have a night in, and `was` had not */
export function wholeHit<T extends Pick<Retreat, 'from' | 'to' | 'whole'>>(all: T[], from: string, to: string, was?: { from: string; to: string }): T | null {
  const nights = (r: T, a: string, z: string) => Math.max(0, (Date.parse(z < r.to ? z : r.to) - Date.parse(a > r.from ? a : r.from)) / 86400000)
  return all.find(r => r.whole && nights(r, from, to) > (was ? nights(r, was.from, was.to) : 0)) ?? null
}
