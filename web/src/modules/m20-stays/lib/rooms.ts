/**
 * The rooms of one stay, one after the other (Roux, 28 Dec 2026: "they were in this room on this date, then they go to
 * that one, then they go to that one"). A stay with one room is a plan with one leg. The database keeps more than one in
 * public.stay_rooms and books every room (private.stay_set_rooms); here is only the working out of what a drag means.
 */
import type { ClashStay } from './clash'

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

/** [from, to): they sleep there from `from`, and leave on `to`. No item: no room yet */
export interface Leg { item: string | null; from: string; to: string }
export interface StayRoomRow { stay_id: string; starts_on: string; ends_on: string; item_id: string | null; booking_id: string | null }
/** Someone in a room, for "who is there then" */
export interface InRoom extends Leg { stayId: string | null; name: string }

/** In order, nothing shorter than a night, two pieces in the same room as one */
export function tidy(legs: Leg[]): Leg[] {
  const out: Leg[] = []
  for (const l of [...legs].sort((a, b) => a.from.localeCompare(b.from))) {
    if (l.from >= l.to) continue
    const last = out[out.length - 1]
    if (last && last.item === l.item && last.to === l.from) last.to = l.to
    else out.push({ item: l.item, from: l.from, to: l.to })
  }
  return out
}

/** A stay's rooms: its own when it has one, else the rows of stay_rooms */
export function legsOf(s: { id: string; item_id: string | null; check_in: string | null; check_out: string | null }, rows: StayRoomRow[]): Leg[] {
  const mine = rows.filter(r => r.stay_id === s.id)
  if (mine.length) return tidy(mine.map(r => ({ item: r.item_id, from: r.starts_on, to: r.ends_on })))
  return s.check_in && s.check_out ? [{ item: s.item_id, from: s.check_in, to: s.check_out }] : []
}

/** Another room from one day to another; before and after it they stay where they were */
export function planMove(legs: Leg[], item: string | null, from: string, to: string): Leg[] {
  return tidy([
    ...legs.map(l => ({ ...l, to: l.to < from ? l.to : from })).filter(l => l.from < l.to),
    { item, from, to },
    ...legs.map(l => ({ ...l, from: l.from > to ? l.from : to })).filter(l => l.from < l.to),
  ])
}

/** Every day of the stay moved by so many days */
export const planShift = (legs: Leg[], days: number): Leg[] => legs.map(l => ({ ...l, from: addDays(l.from, days), to: addDays(l.to, days) }))

/** Other arrival and leaving days: the first and the last room follow, a room outside them goes */
export function planEnds(legs: Leg[], checkIn: string, checkOut: string): Leg[] {
  if (!legs.length || checkIn >= checkOut) return legs
  const inside = legs.filter(l => l.from < checkOut && l.to > checkIn)
  // The new dates don't touch the old ones: the first room they had
  const kept = inside.length ? inside : [legs[0]]
  return tidy(kept.map((l, i) => ({ item: l.item, from: i === 0 ? checkIn : l.from, to: i === kept.length - 1 ? checkOut : l.to })))
}

/**
 * One end of one leg moved to a day. The stay's own ends move its dates; an end between two rooms moves the day they
 * change rooms. At least a night in each, and someone on site can't arrive after today.
 */
export function planEdge(legs: Leg[], i: number, edge: 'from' | 'to', day: string, latestIn?: string): Leg[] {
  const out = legs.map(l => ({ ...l }))
  const l = out[i], prev = out[i - 1], next = out[i + 1]
  if (!l) return legs
  if (edge === 'from') {
    let d = day < l.to ? day : addDays(l.to, -1)
    if (prev && d <= prev.from) d = addDays(prev.from, 1)
    if (!prev && latestIn && d > latestIn) d = latestIn
    l.from = d
    if (prev) prev.to = d
  } else {
    let d = day > l.from ? day : addDays(l.from, 1)
    if (next && d >= next.to) d = addDays(next.to, -1)
    l.to = d
    if (next) next.from = d
  }
  return out
}

export const samePlan = (a: Leg[], b: Leg[]) => a.length === b.length && a.every((l, i) => l.item === b[i].item && l.from === b[i].from && l.to === b[i].to)

/** Who else is in the rooms of this plan on those nights, by room */
export function othersIn(plan: Leg[], stayId: string | null, beds: InRoom[]): { item: string; people: InRoom[] }[] {
  const out: { item: string; people: InRoom[] }[] = []
  for (const l of plan) {
    if (!l.item) continue
    const people = beds.filter(b => b.item === l.item && (!stayId || b.stayId !== stayId) && b.from < l.to && b.to > l.from)
    if (people.length) out.push({ item: l.item, people })
  }
  return out
}

/** free: nobody. shared: someone, and the room has a place for one more. full: as many as it has places, or held by a booking with no stay */
export type Fit = 'free' | 'shared' | 'full'
export interface Stretch { from: string; to: string; fit: Fit; people: InRoom[] }

/** How the nights [from, to) fit into one room: cut into stretches where who is there changes */
export function fitIn(item: string, from: string, to: string, stayId: string | null, beds: InRoom[], capacity: number): Stretch[] {
  if (from >= to) return []
  const there = beds.filter(b => b.item === item && (!stayId || b.stayId !== stayId) && b.from < to && b.to > from)
  const cuts = [...new Set([from, to, ...there.flatMap(b => [b.from, b.to]).filter(d => d > from && d < to)])].sort()
  return cuts.slice(0, -1).map((a, i) => {
    const people = there.filter(b => b.from < cuts[i + 1] && b.to > a)
    return { from: a, to: cuts[i + 1], people, fit: !people.length ? 'free' as const : people.length >= capacity || people.some(p => !p.stayId) ? 'full' as const : 'shared' as const }
  })
}

/** The worst of them says it for the whole: one night taken is a clash */
export const worst = (list: Stretch[]): Fit => (list.some(x => x.fit === 'full') ? 'full' : list.some(x => x.fit === 'shared') ? 'shared' : 'free')

/**
 * The nights a room stands empty right before and right after a stretch: who leaves before it and who comes after it.
 * Nothing when nobody is on that side, or they follow straight on.
 */
export function gapsAround(item: string, from: string, to: string, stayId: string | null, beds: InRoom[]): { before: InRoom | null; after: InRoom | null } {
  const near = beds.filter(b => b.item === item && (!stayId || b.stayId !== stayId))
  // Someone still there on the first or the last night: no gap on that side
  const before = near.filter(b => b.from < from).sort((a, b) => b.to.localeCompare(a.to))[0]
  const after = near.filter(b => b.to > to).sort((a, b) => a.from.localeCompare(b.from))[0]
  return { before: before && before.to < from ? before : null, after: after && after.from > to ? after : null }
}

/** The nights of a stay a drag moves: the part under the finger, and for someone already here only what's still ahead */
export function ahead(span: { from: string; to: string }, here: boolean, today: string): { from: string; to: string } | null {
  const from = here && span.from < today ? today : span.from
  return from < span.to ? { from, to: span.to } : null
}

/** The rooms of a stay on other dates, as the clash rule needs them: the same rooms, the first starting and the last ending with it */
export function byRoomOn<S extends ClashStay>(rooms: S[], checkIn: string, checkOut: string): S[] {
  const legs = rooms.filter(r => r.check_in && r.check_out).map(r => ({ item: r.item_id, from: r.check_in!, to: r.check_out! }))
  if (!legs.length) return rooms.map(r => ({ ...r, check_in: checkIn, check_out: checkOut }))
  return planEnds(legs, checkIn, checkOut).map(l => {
    const was = rooms.find(r => r.item_id === l.item && r.check_in! < l.to && r.check_out! > l.from) ?? rooms.find(r => r.item_id === l.item)!
    return { ...was, check_in: l.from, check_out: l.to }
  })
}

/** Stays as the clash rule needs them (lib/clash.ts): one entry for each room of a stay */
export function byRoom<S extends ClashStay>(stays: S[], rows: StayRoomRow[]): S[] {
  if (!rows.length) return stays
  const of = new Map<string, StayRoomRow[]>()
  for (const r of rows) of.set(r.stay_id, [...(of.get(r.stay_id) ?? []), r])
  return stays.flatMap(s => of.get(s.id)?.map(r => ({ ...s, item_id: r.item_id, booking_id: r.booking_id, check_in: r.starts_on, check_out: r.ends_on })) ?? [s])
}
