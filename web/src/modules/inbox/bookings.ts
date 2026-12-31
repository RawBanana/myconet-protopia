import type { SupabaseClient } from '@supabase/supabase-js'
import { GUEST_TYPE_LABEL, guestTypeOf, nightsBetween } from '@/modules/m20-stays/lib/guest-type'
import { shortPlace } from './person'

/**
 * Admin › Inbox, the portal side. Booking requests (stays) show as conversations, so a new request sits in the same
 * list as WhatsApp and email; stays that are booked or on site come along too (not listed), so every chat and email
 * can say who the person is before it's opened: Volunteer · GH1 · here until 12 Jan. Read with the service client after
 * the admin check. The booking itself is still decided on its own page (/admin/stays/<id>).
 */

export interface InboxBooking {
  id: string
  ref: string
  stage: string
  check_in: string | null
  check_out: string | null
  nights: number | null
  place: string | null
  /** "GH1", "PR3", "FD2": the place in a few letters */
  place_short: string | null
  wish: string | null
  about: string | null
  what_brings_you: string | null
  typical_week: string | null
  living_together: string | null
  hours_per_week: number | null
  skills: string[]
  /** Guest, Digital nomad, Volunteer, Apprentice, Event (set by the team, or worked out) */
  guest_type: string
  /** A volunteer's role, set by the team */
  role: string | null
  entered_via: string
  source_channel: string | null
  name: string
  email: string | null
  /** Digits only, as WhatsApp numbers are kept */
  phone: string | null
  people: number
  /** Their portal account, when they have one: its role, diet and allergies */
  profile: { id: string; role: string | null; headline: string | null; diet: string | null; allergies: string | null } | null
  /** Shown as a conversation of its own (a request still being talked about, or a recent one) */
  listed: boolean
  created_at: string
  updated_at: string
}

type Row = {
  id: string; ref: string; stage: string; check_in: string | null; check_out: string | null; wish: string | null
  answers: Record<string, unknown> | null; entered_via: string; source_channel: string | null; created_at: string; updated_at: string
  hours_per_week: number | null; skills: string[] | null; booker_id: string | null
  booking_items: { name: string | null } | null
  stay_people: { first_name: string; last_name: string | null; email: string | null; is_booker: boolean; stay_contacts: { phone: string | null } | null }[] | null
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 2000) : null)

/** Requests the team still answers: each is its own conversation */
const REQUEST = ['new', 'talking', 'call_booked', 'confirmed', 'deposit_paid', 'waiting_list']
/** Booked, coming or here: read for who-is-who, not listed */
const ACTIVE = ['fully_paid', 'arriving', 'on_site']
const RECENT_DAYS = 30

/**
 * Booking requests still open or recent (listed), and stays booked or on site (for who-is-who), newest first. With
 * `since`: only the ones changed after then. Empty when the stays module isn't set up (the inbox still works).
 */
export async function readBookings(db: SupabaseClient, since?: string): Promise<InboxBooking[]> {
  const cutoff = new Date(Date.now() - 60 * 86_400_000).toISOString()
  const recent = Date.now() - RECENT_DAYS * 86_400_000
  let q = db.from('stays').select(
    'id, ref, stage, check_in, check_out, wish, answers, entered_via, source_channel, created_at, updated_at, hours_per_week, skills, booker_id, ' +
    'booking_items(name), stay_people(first_name, last_name, email, is_booker, stay_contacts(phone))')
  q = since ? q.gt('updated_at', since) : q.or(`stage.in.(${[...REQUEST, ...ACTIVE, 'lead'].join(',')}),updated_at.gt."${cutoff}"`)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(400)
  if (error) return []
  const rows = (data ?? []) as unknown as Row[]
  const extra = await extras(db, rows)
  return rows.map(r => {
    const people = r.stay_people ?? []
    const booker = people.find(p => p.is_booker) ?? people[0]
    const phone = booker?.stay_contacts?.phone?.replace(/[^0-9]/g, '') || null
    const nights = nightsBetween(r.check_in, r.check_out)
    const staff = extra.staff.get(r.id)
    const place = r.booking_items?.name ?? null
    return {
      id: r.id, ref: r.ref, stage: r.stage, check_in: r.check_in, check_out: r.check_out, nights,
      place, place_short: shortPlace(place), wish: r.wish,
      about: text(r.answers?.about), what_brings_you: text(r.answers?.what_brings_you),
      typical_week: text(r.answers?.typical_week), living_together: text(r.answers?.living_together),
      hours_per_week: r.hours_per_week, skills: r.skills ?? [],
      guest_type: GUEST_TYPE_LABEL[guestTypeOf(nights, r.hours_per_week, staff?.guest_type).type],
      role: staff?.role ?? null,
      entered_via: r.entered_via, source_channel: r.source_channel,
      name: booker ? [booker.first_name, booker.last_name].filter(Boolean).join(' ') : r.ref,
      email: booker?.email ?? null, phone, people: people.length || 1,
      profile: r.booker_id ? extra.profiles.get(r.booker_id) ?? null : null,
      // A lead came from a DM (Instagram, WhatsApp): its chat is the conversation, not the stay
      listed: r.stage !== 'lead' && (REQUEST.includes(r.stage) || Date.parse(r.created_at) > recent),
      created_at: r.created_at, updated_at: r.updated_at,
    }
  })
}

const DIET: Record<string, string> = { vegetarian: 'Vegetarian', vegan: 'Vegan', gluten_free: 'Gluten-free', dairy_free: 'Dairy-free', none: 'No restrictions' }

/** The team's type and role for each stay, and the booker's account (role, diet, allergies). Best effort: none on error */
async function extras(db: SupabaseClient, rows: Row[]) {
  const staff = new Map<string, { guest_type: string | null; role: string | null }>()
  const profiles = new Map<string, NonNullable<InboxBooking['profile']>>()
  if (!rows.length) return { staff, profiles }
  const ids = rows.map(r => r.id)
  const bookers = [...new Set(rows.map(r => r.booker_id).filter((x): x is string => !!x))]
  const [s, p, f] = await Promise.all([
    db.from('stay_staff').select('stay_id, guest_type, role').in('stay_id', ids),
    bookers.length ? db.from('user_profiles').select('id, role, headline').in('id', bookers) : Promise.resolve({ data: [], error: null }),
    bookers.length ? db.from('user_food').select('user_id, diet, diet_other, allergies').in('user_id', bookers) : Promise.resolve({ data: [], error: null }),
  ])
  for (const r of (s.error ? [] : s.data ?? []) as { stay_id: string; guest_type: string | null; role: string | null }[]) staff.set(r.stay_id, r)
  const food = new Map<string, { diet: string[] | null; diet_other: string | null; allergies: string | null }>()
  for (const r of (f.error ? [] : f.data ?? []) as { user_id: string; diet: string[] | null; diet_other: string | null; allergies: string | null }[]) food.set(r.user_id, r)
  for (const r of (p.error ? [] : p.data ?? []) as { id: string; role: string | null; headline: string | null }[]) {
    const fd = food.get(r.id)
    const diet = fd ? [...(fd.diet ?? []).filter(d => d !== 'other').map(d => DIET[d] ?? d), fd.diet_other].filter(Boolean).join(', ') : ''
    profiles.set(r.id, { id: r.id, role: r.role, headline: r.headline, diet: diet || null, allergies: fd?.allergies?.trim() || null })
  }
  return { staff, profiles }
}
