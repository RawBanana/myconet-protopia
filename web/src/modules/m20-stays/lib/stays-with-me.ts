/**
 * Stays the signed-in person is on without having booked them. The stay's row is the booker's and the team's to read
 * (20270408900000), so a companion gets its dates, place and stage from stays_with_me(). Asked only for someone who is
 * a companion on a stay, so it costs nobody else a query. Server or browser, with the person's own session.
 */
import type { Db } from '@/core/types/database'

export interface StayWithMe {
  id: string; stage: string; check_in: string | null; check_out: string | null; item_id: string | null
  hold_until: string | null; booker_id: string | null; booked_before: boolean; currency: string
}

/** Empty before the migration has run: the row itself is still readable then */
export async function staysWithMe(supabase: Db, people: { is_booker: boolean | null }[] | null): Promise<StayWithMe[]> {
  if (!people?.some(p => !p.is_booker)) return []
  const { data, error } = await (supabase.rpc as unknown as (fn: string) => PromiseLike<{ data: StayWithMe[] | null; error: unknown }>).call(supabase, 'stays_with_me')
  return error ? [] : data ?? []
}
