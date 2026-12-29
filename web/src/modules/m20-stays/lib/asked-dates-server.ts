/**
 * Other dates asked for (lib/asked-dates.ts), server side: what they'd change in the price, and whether the stay's own
 * bed is booked by someone else on any of the new nights. Read with the service role, after the caller is checked.
 */
import { toStayPrices } from '@/modules/m15-bookings/lib/pricing'
import { priceChange } from './asked-dates'
import type { StayRow } from './types'
import { byRoom, byRoomOn, type StayRoomRow } from './rooms'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Db } from '@/core/types/database'

/** The price difference by the price list (null without a priced place), as the guest's page and the stay page show it */
export async function askedPriceChange(service: Db, stay: StayRow, to: { checkIn: string; checkOut: string }): Promise<number | null> {
  if (!stay.item_id) return null
  const [{ data: rooms }, { data: people }, { data: staff }] = await Promise.all([
    service.from('booking_items').select('id, tags, stay_prices').eq('category', 'accommodation'),
    service.from('stay_people').select('is_child').eq('stay_id', stay.id),
    service.from('stay_staff').select('guest_type').eq('stay_id', stay.id).maybeSingle(),
  ])
  const priced = (rooms ?? []).map(r => ({ id: r.id as string, tags: (r.tags as string[] | null) ?? [], prices: toStayPrices(r.stay_prices) }))
  const place = priced.find(r => r.id === stay.item_id) ?? null
  return priceChange({
    place, rooms: priced, adults: (people ?? []).filter(p => !p.is_child).length || 1, hours: stay.hours_per_week,
    opts: { guestType: (staff?.guest_type as string | null | undefined) ?? null },
  }, { checkIn: stay.check_in, checkOut: stay.check_out }, to)
}

/** The first new night a room of the stay is held by another booking (waiting or confirmed), or null when it's all theirs. With several rooms each is asked for its own nights */
export async function bedTakenFrom(service: Db, stay: StayRow, to: { checkIn: string; checkOut: string }): Promise<string | null> {
  const { data } = await (service as unknown as SupabaseClient).from('stay_rooms').select('stay_id, starts_on, ends_on, item_id, booking_id').eq('stay_id', stay.id)
  const rows = (data ?? []) as StayRoomRow[]
  const own = [stay.booking_id, ...rows.map(r => r.booking_id)].filter(Boolean) as string[]
  const taken = await Promise.all(byRoomOn(byRoom([stay], rows), to.checkIn, to.checkOut).filter(r => r.item_id).map(async r => {
    let q = service.from('bookings').select('starts_at').eq('item_id', r.item_id!).in('status', ['pending', 'confirmed'])
      .lt('starts_at', `${r.check_out}T00:00:00Z`).gt('ends_at', `${r.check_in}T00:00:00Z`).order('starts_at').limit(1)
    if (own.length) q = q.not('id', 'in', `(${own.join(',')})`)
    const first = (await q).data?.[0]?.starts_at as string | undefined
    // A booking that started before they come to that room holds the first new night
    return !first ? null : first.slice(0, 10) < r.check_in! ? r.check_in : first.slice(0, 10)
  }))
  return taken.filter(x => x !== null).sort()[0] ?? null
}
