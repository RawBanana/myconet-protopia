import { notFound, redirect } from 'next/navigation'
import { photoLinks } from '../lib/photo'
import { createClient } from '@/core/lib/supabase/server'
import { signInList } from './sign-ins'
import { STAYS_ON } from '../lib/config'
import { stayAccess } from '../lib/server'
import { closedHit } from '../lib/closed-days'
import { closedDays } from '../lib/closed-days-server'
import { todayKey } from '../lib/show'
import type { Stage } from '../lib/stages'
import type { StayAccess, StayChargeRow, StayEventRow, StayPaymentRow, StayPersonRow, StayRow } from '../lib/types'
import type { Unmatched } from './UnmatchedMoney'
import type { Db } from '@/core/types/database'
import type { SupabaseClient } from '@supabase/supabase-js'
import { byRoom, legsOf, type StayRoomRow } from '../lib/rooms'

export interface StaffRow { stay_id: string; next_step: string | null; next_step_on: string | null; guest_type?: string | null; role?: string | null }
export interface RoomRow { id: string; name: string; tags?: string[]; is_active?: boolean; photo_url?: string | null; stay_prices?: unknown; capacity?: number | null
  /** The bed's short name said to guests (D1-1 = Dorm 1, bed 1); undefined until 20270210900000_protopia_beds.sql */
  code?: string | null }
/** `account`: their own account (a confirmed email, not a placeholder); `approved`: shown in Members */
export interface ProfileLite { id: string; username: string | null; approved: boolean; account: boolean }

export interface StaysData {
  stays: StayRow[]
  people: StayPersonRow[]
  staff: StaffRow[]
  payments: StayPaymentRow[]
  /** Extra charges (food, laundry, other), counted in what's still to pay */
  charges: StayChargeRow[]
  rooms: RoomRow[]
  /** The rooms of the stays that go through more than one (public.stay_rooms); a stay with one room has it on itself */
  plans: StayRoomRow[]
  profiles: ProfileLite[]
  /** What Wise says came in that names no stay (step 7), waiting for an admin */
  unmatched: Unmatched[]
  /** Bookers' photos from the booking: person id → a signed link (an hour) */
  photos?: Record<string, string>
}

/**
 * Admin › Stays: the module must be on, the person signed in, and an admin or the hospitality lead.
 * Anyone else signed in sees one line saying who the page is for (decision #79), never someone's data.
 */
export async function requireStaysTeam(here = '/admin/people'): Promise<{ supabase: Db; userId: string; access: StayAccess } | { locked: true }> {
  if (!STAYS_ON) notFound()
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  // Back to the page they opened once signed in (the review of 9 Dec: a stay link from an email landed on /home)
  if (!user) redirect(`/auth/login?next=${encodeURIComponent(here)}`)
  const access = await stayAccess(supabase, user.id)
  if (!access.host) return { locked: true }
  return { supabase, userId: user.id, access }
}

/** Every stay the team can see, with the people, next steps, payments and rooms (the database decides what's readable) */
export async function loadStays(supabase: Db): Promise<StaysData> {
  // Asked for now, used at the end (withAccounts)
  void signInList().catch(() => {})
  const [stays, people, staff, payments, rooms, unmatched, charges, plans] = await Promise.all([
    supabase.from('stays').select('*').order('created_at', { ascending: false }).limit(2000),
    supabase.from('stay_people').select('id, stay_id, profile_id, is_booker, first_name, last_name, email, is_child, age, link_sent_at, link_opened_at, sort_order').order('sort_order'),
    supabase.from('stay_staff').select('stay_id, next_step, next_step_on, guest_type, role'),
    supabase.from('stay_payments').select('*').order('created_at'),
    supabase.from('booking_items').select('id, name, tags, is_active, stay_prices, capacity').eq('category', 'accommodation').order('name'),
    supabase.from('stay_incoming_payments').select('id, received_at, created_at, amount, currency, sender, reference').is('stay_id', null).is('set_aside_at', null).is('returned_at', null).order('created_at').limit(50),
    // Empty until the stay_charges migration is applied (the read errors and gives no rows)
    supabase.from('stay_charges').select('*').order('created_at'),
    // Empty until 20270330900000_protopia_stay_rooms.sql is applied
    (supabase as unknown as SupabaseClient).from('stay_rooms').select('stay_id, starts_on, ends_on, item_id, booking_id').limit(3000),
  ])
  const ids = [...new Set((people.data ?? []).map(p => p.profile_id).filter(Boolean))] as string[]
  const [{ data: profiles }, photos] = await Promise.all([
    ids.length ? supabase.from('user_profiles').select('id, username, approved').in('id', ids) : Promise.resolve({ data: [] as ProfileLite[] }),
    // Bookers' photos from the booking (only the people who sent one; signed links)
    photoLinks(supabase, (people.data ?? []).filter(p => p.is_booker).map(p => p.id)),
  ])
  return {
    photos,
    stays: (stays.data ?? []) as StayRow[],
    people: (people.data ?? []),
    staff: (staff.data ?? []),
    payments: (payments.data ?? []) as StayPaymentRow[],
    charges: (charges.data ?? []) as StayChargeRow[],
    rooms: (rooms.data ?? []),
    plans: (plans.data ?? []) as StayRoomRow[],
    profiles: await withAccounts((profiles ?? []) as Omit<ProfileLite, 'account'>[]),
    unmatched: (unmatched.data ?? []),
  }
}

/** One stay with everything the team may read about it: contacts, the log, other stays by the same person */
export async function loadStay(supabase: Db, id: string) {
  const { data: stay } = await supabase.from('stays').select('*').eq('id', id).maybeSingle()
  if (!stay) return null
  const [people, staff, payments, events, rooms, charges, closed, plan] = await Promise.all([
    supabase.from('stay_people').select('id, stay_id, profile_id, is_booker, first_name, last_name, email, is_child, age, link_sent_at, link_opened_at, sort_order').eq('stay_id', id).order('sort_order'),
    supabase.from('stay_staff').select('stay_id, next_step, next_step_on, guest_type, role').eq('stay_id', id).maybeSingle(),
    supabase.from('stay_payments').select('*').eq('stay_id', id).order('created_at'),
    supabase.from('stay_events').select('*').eq('stay_id', id).order('at', { ascending: false }).limit(200),
    // The place's photo and prices too, for the stay page's Accommodation section
    // '*': with the bed's code (D1-1) once 20270210900000_protopia_beds.sql is applied, and no error before it
    supabase.from('booking_items').select('*').eq('category', 'accommodation').order('name'),
    supabase.from('stay_charges').select('*').eq('stay_id', id).order('created_at'),
    closedDays(supabase),
    (supabase as unknown as SupabaseClient).from('stay_rooms').select('stay_id, starts_on, ends_on, item_id, booking_id').limit(3000),
  ])
  // Everyone's, few rows: someone else in several rooms is in this one only on some of their nights
  const allPlans = (plan.data ?? []) as StayRoomRow[], plans = allPlans.filter(r => r.stay_id === id)
  const myRooms = byRoom([{ id: stay.id, ref: stay.ref, item_id: stay.item_id, check_in: stay.check_in, check_out: stay.check_out, stage: stay.stage as StayRow['stage'], booking_id: stay.booking_id }], plans)
  const myItems = [...new Set(myRooms.map(r => r.item_id).filter(Boolean))] as string[]
  // The nights they have, and the ones they ask for
  const from = [stay.check_in, stay.asked_check_in].filter(Boolean).sort()[0], to = [stay.check_out, stay.asked_check_out].filter(Boolean).sort().pop()
  const inMyItems = [...new Set(allPlans.filter(r => r.stay_id !== id && r.item_id && myItems.includes(r.item_id)).map(r => r.stay_id))]
  const personIds = (people.data ?? []).map(p => p.id)
  const profileIds = (people.data ?? []).map(p => p.profile_id).filter(Boolean) as string[]
  const authorIds = [...new Set((events.data ?? []).map(e => e.by).concat(stay.decided_by).filter(Boolean))] as string[]
  // With several rooms the database has booked each one already: the checks below are for a stay with one
  const placed = !plans.length && !!(stay.item_id && stay.check_in && stay.check_out)
  const none = Promise.resolve({ data: [] as never[] })
  // Everything below depends only on the stay and its people: one round of reads at once, not ten in a row (Approve
  // took 5–20 s on dev, mostly this page read twice, one query after another)
  const [photos, { data: contacts }, { data: emergency }, otherStays, { data: profiles }, { data: authors }, { data: sameRoom }, taken] = await Promise.all([
    photoLinks(supabase, personIds),
    personIds.length ? supabase.from('stay_contacts').select('person_id, phone, arrival, media').in('person_id', personIds) : none,
    // Only admins and the general manager get rows back
    personIds.length ? supabase.from('stay_emergency').select('person_id, name, phone, relation').in('person_id', personIds) : none,
    // Stayed before: other stays of anyone on this one that happened and are over (the coordinator's re-test: future
    // cancelled stays and the current one were listed): paid or later, checked out by today
    (async () => {
      if (!profileIds.length) return []
      const { data: before } = await supabase.from('stay_people').select('stay_id, profile_id').in('profile_id', profileIds).neq('stay_id', id)
      const beforeIds = [...new Set((before ?? []).map(b => b.stay_id))]
      if (!beforeIds.length) return []
      const { data } = await supabase.from('stays').select('id, ref, check_in, check_out, stage').in('id', beforeIds).order('check_in', { ascending: false })
      return stayedBefore((data ?? []) as Pick<StayRow, 'id' | 'ref' | 'check_in' | 'check_out' | 'stage'>[], todayKey())
    })(),
    profileIds.length ? supabase.from('user_profiles').select('id, username, approved').in('id', profileIds) : none,
    // Who wrote each log line
    authorIds.length ? supabase.from('user_profiles').select('id, first_name, username').in('id', authorIds) : none,
    // Other stays on the same place and nights (lib/clash.ts decides which really clash: a shared room doesn't)
    myItems.length && from && to ? supabase.from('stays').select('id, ref, item_id, check_in, check_out, stage, booking_id')
      .or([`item_id.in.(${myItems.join(',')})`, ...(inMyItems.length ? [`id.in.(${inMyItems.join(',')})`] : [])].join(','))
      .lt('check_in', to).gt('check_out', from).neq('id', id) : none,
    // Room bookings that already hold this room on some of these nights (not the stay's own): Confirm would be refused
    // by the calendar (bookings_no_overlap), so the page says so before Confirm (a live test)
    (async () => {
      if (!placed) return { ids: [] as string[], refs: [] as string[] }
      const { data: holding } = await supabase.from('bookings').select('id').eq('item_id', stay.item_id!).in('status', ['pending', 'confirmed'])
        .lt('starts_at', `${stay.check_out}T00:00:00Z`).gt('ends_at', `${stay.check_in}T00:00:00Z`)
      const ids = (holding ?? []).map(b => b.id as string).filter(b => b !== stay.booking_id)
      if (!ids.length) return { ids, refs: [] }
      // The booking of a room someone has for a part of their stay is on that room, not on the stay
      const theirs = [...new Set(allPlans.filter(r => r.booking_id && ids.includes(r.booking_id)).map(r => r.stay_id))]
      const { data: takenBy } = await supabase.from('stays').select('ref').or([`booking_id.in.(${ids.join(',')})`, ...(theirs.length ? [`id.in.(${theirs.join(',')})`] : [])].join(',')).neq('id', id)
      return { ids, refs: [...new Set((takenBy ?? []).map(t => t.ref as string))] }
    })(),
  ])

  return {
    /** The room is booked by someone else on some of these nights: the stays that hold it (empty refs: a booking made in Bookings) */
    bedTaken: taken.ids.length ? { refs: taken.refs } : null,
    /** Nights of theirs that an event closed to other guests: Approve warns, and still works */
    closedOn: closedHit(closed, { checkIn: stay.check_in, checkOut: stay.check_out }),
    stay: stay as StayRow,
    /** Its rooms in order: one, or more when they move during the stay */
    legs: legsOf(stay, plans),
    people: (people.data ?? []),
    staff: (staff.data ?? null),
    payments: (payments.data ?? []) as StayPaymentRow[],
    charges: (charges.data ?? []) as StayChargeRow[],
    events: (events.data ?? []) as StayEventRow[],
    rooms: (rooms.data ?? []),
    contacts: (contacts ?? []) as { person_id: string; phone: string | null; arrival: Record<string, unknown>; media: Record<string, unknown> }[],
    emergency: (emergency ?? []) as { person_id: string; name: string | null; phone: string | null; relation: string | null }[],
    otherStays: (otherStays ?? []) as Pick<StayRow, 'id' | 'ref' | 'check_in' | 'check_out' | 'stage'>[],
    profiles: await withAccounts((profiles ?? []) as Omit<ProfileLite, 'account'>[]),
    authors: Object.fromEntries((authors ?? []).map(a => [a.id, a.first_name || a.username || 'Someone'])) as Record<string, string>,
    /** This stay's rooms and the others there, one entry for each room of a stay with its own nights (lib/clash.ts › clashesOf) */
    myRooms,
    sameRoom: byRoom((sameRoom ?? []) as Pick<StayRow, 'id' | 'ref' | 'item_id' | 'check_in' | 'check_out' | 'stage' | 'booking_id'>[], allPlans),
    /** Photos from the booking: person id → a signed link (an hour) */
    photos,
  }
}
export type StayDetail = NonNullable<Awaited<ReturnType<typeof loadStay>>>

/** Diet and allergies for the kitchen's list, from the profile (step 2's user_food). Empty until that table exists */
export async function loadFood(supabase: Db, profileIds: string[]): Promise<{ ready: boolean; food: Record<string, { diet: string[]; diet_other: string | null; allergies: string | null }> }> {
  if (!profileIds.length) return { ready: true, food: {} }
  const { data, error } = await supabase.from('user_food').select('user_id, diet, diet_other, allergies').in('user_id', profileIds)
  if (error) return { ready: false, food: {} }
  return { ready: true, food: Object.fromEntries((data ?? []).map(f => [f.user_id, { diet: f.diet ?? [], diet_other: f.diet_other ?? null, allergies: f.allergies ?? null }])) }
}

/** The stays that count as "Stayed before": they happened (paid, here or gone; not a request, a cancellation or an
 *  unpaid approval) and are over (checked out by `today`). One rule for the stay page and the People side panel. */
export function stayedBefore<T extends { stage: Stage; check_out: string | null }>(stays: T[], today: string): T[] {
  const happened: Stage[] = ['deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left']
  return stays.filter(s => happened.includes(s.stage) && !!s.check_out && s.check_out.slice(0, 10) <= today)
}

/**
 * Which of these profiles have their own account: a confirmed email that isn't a placeholder (the auth user, read with
 * the service role; callers have checked the team's access). Admin's "Account" said "Placeholder profile" for someone
 * who had made their account but wasn't in Members yet (QA, 29 Nov): `approved` is the Members switch, not the account.
 */
async function withAccounts(profiles: Omit<ProfileLite, 'account'>[]): Promise<ProfileLite[]> {
  if (!profiles.length) return []
  const want = new Set(profiles.map(p => p.id))
  const has = new Set<string>()
  try {
    for (const u of await signInList()) if (want.has(u.id) && u.email_confirmed_at && !u.user_metadata?.placeholder) has.add(u.id)
  } catch {
    // No service role here (a local checkout): the Members switch is the best guess
    return profiles.map(p => ({ ...p, account: p.approved }))
  }
  return profiles.map(p => ({ ...p, account: has.has(p.id) }))
}
