import type { Db } from '@/core/types/database'
import { closedAhead, closedByEvent, type ClosedDays } from './closed-days'
import { todayKey } from './show'

const ZONE = process.env.COMMUNITY_TIME_ZONE || 'UTC'

/**
 * The nights closed to new requests from today on, with no name in them. The guests' side reads with the service role:
 * an event visitors can't see closes them too. The team's side reads as itself.
 */
export async function closedDays(db: Db): Promise<ClosedDays[]> {
  const { data, error } = await db.from('events').select('starts_at, ends_at').eq('closes_stays', true)
  // A community without the column (20270319900000_protopia_closed_days.sql) closes nothing
  if (error) { if (error.code !== '42703') console.error('closed days', error.message); return [] }
  return closedAhead((data ?? []).map(e => closedByEvent(e, ZONE)), todayKey())
}
