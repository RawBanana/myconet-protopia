import type { SupabaseClient } from '@supabase/supabase-js'
import type { Db } from '@/core/types/database'
import { closedAhead, closedByEvent, type ClosedDays } from './closed-days'
import { retreatsFrom, type EventRow, type Retreat, type YearRow } from './retreats'
import { addDays, todayKey } from './show'

const ZONE = process.env.COMMUNITY_TIME_ZONE || 'UTC'
/** A table or column a community hasn't got: 42703, 42P01, or the API's own words for them */
const MISSING = ['42703', '42P01', 'PGRST204', 'PGRST205']

/**
 * The nights closed to new requests from today on, with no name in them: a calendar event with "No other guests on these
 * days", and held or confirmed dates in The year with the whole place. The guests' side reads with the service role: an
 * event visitors can't see closes them too. The team's side reads as itself.
 */
export async function closedDays(db: Db): Promise<ClosedDays[]> {
  const today = todayKey()
  const [events, year] = await Promise.all([
    db.from('events').select('starts_at, ends_at').eq('closes_stays', true),
    (db as unknown as SupabaseClient).from('year_items').select('starts_on, ends_on').eq('whole_place', true).in('status', ['held', 'confirmed']).gte('ends_on', today),
  ])
  for (const { error } of [events, year]) if (error && !MISSING.includes(error.code)) console.error('closed days', error.message)
  return closedAhead([
    ...(events.data ?? []).map(e => closedByEvent(e, ZONE)),
    ...((year.data ?? []) as { starts_on: string; ends_on: string }[]).map(y => ({ from: y.starts_on, to: addDays(y.ends_on, 1) })),
  ], today)
}

/** The retreats ahead, for the team's Bookings page (the database gives The year to the team only) */
export async function loadRetreats(db: Db): Promise<Retreat[]> {
  const today = todayKey()
  const [year, events] = await Promise.all([
    // '*': whole_place comes with it once its column is there
    (db as unknown as SupabaseClient).from('year_items').select('*').in('status', ['held', 'confirmed']).gte('ends_on', addDays(today, -1)),
    db.from('events').select('id, title, starts_at, ends_at').eq('closes_stays', true),
  ])
  for (const { error } of [year, events]) if (error && !MISSING.includes(error.code)) console.error('retreats', error.message)
  return retreatsFrom((year.data ?? []) as YearRow[], (events.data ?? []) as EventRow[], ZONE, today)
}
