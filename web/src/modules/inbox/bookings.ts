import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Admin › Inbox, the portal side: booking requests (stays) as conversations, so a new request sits in the same list
 * as WhatsApp and email. Read with the service client after the admin check. The booking itself is still handled on
 * its own page (/admin/stays/<id>); the inbox shows who, when, what they wrote, and links their WhatsApp chat and
 * emails by phone and address.
 */

export interface InboxBooking {
  id: string
  ref: string
  stage: string
  check_in: string | null
  check_out: string | null
  place: string | null
  wish: string | null
  about: string | null
  what_brings_you: string | null
  entered_via: string
  source_channel: string | null
  name: string
  email: string | null
  /** Digits only, as WhatsApp numbers are kept */
  phone: string | null
  people: number
  created_at: string
  updated_at: string
}

type Row = {
  id: string; ref: string; stage: string; check_in: string | null; check_out: string | null; wish: string | null
  answers: Record<string, unknown> | null; entered_via: string; source_channel: string | null; created_at: string; updated_at: string
  booking_items: { name: string | null } | null
  stay_people: { first_name: string; last_name: string | null; email: string | null; is_booker: boolean; stay_contacts: { phone: string | null } | null }[] | null
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 2000) : null)

/** The stages a request is still being talked about in; older finished stays stay out of the list */
const OPEN = ['new', 'talking', 'call_booked', 'confirmed', 'deposit_paid', 'waiting_list']

/**
 * Booking requests still open, and any made or changed in the last 60 days, newest first. With `since`: only the ones
 * changed after then. Empty when the stays module isn't set up (the inbox still works).
 */
export async function readBookings(db: SupabaseClient, since?: string): Promise<InboxBooking[]> {
  const cutoff = new Date(Date.now() - 60 * 86_400_000).toISOString()
  let q = db.from('stays').select(
    'id, ref, stage, check_in, check_out, wish, answers, entered_via, source_channel, created_at, updated_at, ' +
    'booking_items(name), stay_people(first_name, last_name, email, is_booker, stay_contacts(phone))')
  q = since ? q.gt('updated_at', since) : q.or(`stage.in.(${OPEN.join(',')}),updated_at.gt.${cutoff}`)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(300)
  if (error) return []
  return ((data ?? []) as unknown as Row[]).map(r => {
    const people = r.stay_people ?? []
    const booker = people.find(p => p.is_booker) ?? people[0]
    const phone = booker?.stay_contacts?.phone?.replace(/[^0-9]/g, '') || null
    return {
      id: r.id, ref: r.ref, stage: r.stage, check_in: r.check_in, check_out: r.check_out,
      place: r.booking_items?.name ?? null, wish: r.wish,
      about: text(r.answers?.about), what_brings_you: text(r.answers?.what_brings_you),
      entered_via: r.entered_via, source_channel: r.source_channel,
      name: booker ? [booker.first_name, booker.last_name].filter(Boolean).join(' ') : r.ref,
      email: booker?.email ?? null, phone, people: people.length || 1,
      created_at: r.created_at, updated_at: r.updated_at,
    }
  })
}
