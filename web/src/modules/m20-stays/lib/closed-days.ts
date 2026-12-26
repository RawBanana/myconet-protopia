/**
 * Days with no other guests: a calendar event an admin ticked "No other guests on these days" (events.closes_stays),
 * such as a group that has the whole place. New requests can't have a night of the event; stays that exist keep theirs,
 * and the team can still add or approve someone. Guests read "closed for a private event", never whose it is.
 */

/** A run of closed nights, YYYY-MM-DD: the first closed night, and the first day someone can arrive again */
export interface ClosedDays { from: string; to: string }
export interface Dates { checkIn: string | null; checkOut: string | null }

const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const dayAt = (at: number, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)

/** An event's nights on the community's clock: from the day it starts through the day it ends (a midnight end is the day before's) */
export function closedByEvent(e: { starts_at: string; ends_at: string | null }, timeZone: string): ClosedDays {
  const start = Date.parse(e.starts_at)
  const end = Math.max(start, e.ends_at ? Date.parse(e.ends_at) - 1 : start)
  return { from: dayAt(start, timeZone), to: plus(dayAt(end, timeZone), 1) }
}

/** The runs still ahead, in order, with those that touch or overlap joined */
export function closedAhead(all: ClosedDays[], today: string): ClosedDays[] {
  const out: ClosedDays[] = []
  for (const c of all.filter(x => x.to > today).sort((a, b) => a.from.localeCompare(b.from))) {
    const last = out.at(-1)
    if (last && c.from <= last.to) { if (c.to > last.to) last.to = c.to } else out.push({ ...c })
  }
  return out
}

/** The closed nights in the shape of held nights, for the calendars; the nights of a stay that exists (`own`) stay open to it */
export function closedHeld(closed: ClosedDays[], own?: Dates): { starts_at: string; ends_at: string }[] {
  return closed.flatMap(c => {
    const parts = own?.checkIn && own.checkOut && own.checkIn < c.to && own.checkOut > c.from
      ? [{ from: c.from, to: own.checkIn }, { from: own.checkOut, to: c.to }] : [c]
    return parts.filter(p => p.from < p.to).map(p => ({ starts_at: `${p.from}T00:00:00`, ends_at: `${p.to}T00:00:00` }))
  })
}

/** The first closed run these dates have a night in, not counting the nights the stay has already (`own`) */
export function closedHit(closed: ClosedDays[], d: Dates, own?: Dates): ClosedDays | null {
  const { checkIn, checkOut } = d
  if (!checkIn || !checkOut) return null
  return closed.find(c => closedHeld([c], own).some(h => checkIn < h.ends_at.slice(0, 10) && checkOut > h.starts_at.slice(0, 10))) ?? null
}

const words = (day: string, month = true) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', ...(month ? { month: 'long' as const } : {}), timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
/** "the nights of 15 to 21 February", "the night of 15 February" */
export function closedNights(c: ClosedDays): string {
  const last = plus(c.to, -1)
  if (last === c.from) return `the night of ${words(last)}`
  return `the nights of ${words(c.from, c.from.slice(0, 7) !== last.slice(0, 7))} to ${words(last)}`
}

/** For the guest: why, what works instead, and how someone who belongs to the event gets in */
export function closedSay(c: ClosedDays, today = ''): string {
  const n = closedNights(c)
  const around = c.from > today ? `You can leave on ${words(c.from)} or arrive from ${words(c.to)}.` : `You can arrive from ${words(c.to)}.`
  return `${n[0].toUpperCase()}${n.slice(1)} ${n.startsWith('the nights') ? 'are' : 'is'} closed for a private event. ${around} Coming to the event? Write to us and the team adds you.`
}

/** For the team, before they approve: a warning, never a refusal (the event's own guests are added this way) */
export const closedWarning = (c: ClosedDays) => `This stay is on ${closedNights(c)}, closed to other guests for an event on the calendar. If they come for it, or you agree, you can still approve.`
