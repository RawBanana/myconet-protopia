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

/** Stays as the clash rule needs them (lib/clash.ts): one entry for each room of a stay */
export function byRoom<S extends ClashStay>(stays: S[], rows: StayRoomRow[]): S[] {
  if (!rows.length) return stays
  const of = new Map<string, StayRoomRow[]>()
  for (const r of rows) of.set(r.stay_id, [...(of.get(r.stay_id) ?? []), r])
  return stays.flatMap(s => of.get(s.id)?.map(r => ({ ...s, item_id: r.item_id, booking_id: r.booking_id, check_in: r.starts_on, check_out: r.ends_on })) ?? [s])
}
