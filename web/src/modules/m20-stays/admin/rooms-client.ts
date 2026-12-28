'use client'

/**
 * Who sleeps where, for the move and add windows (RoomPlan.tsx, AddPerson.tsx), read when one opens, and the calls that
 * change it. The database checks that it's an admin and that a room is free (20270330900000_protopia_stay_rooms.sql);
 * WhatsApp uses the same functions.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/client'
import type { InRoom, Leg, StayRoomRow } from '../lib/rooms'
import { legsOf } from '../lib/rooms'
import { ROOM_GROUPS, roomGroup } from '../lib/room-group'
import { BOOKED } from '../lib/stages'

export interface RoomChoice { id: string; name: string; short: string; group: string; capacity: number; active: boolean }
export interface RoomsNow { rooms: RoomChoice[]; beds: InRoom[] }
export interface Changed { stay: string; was: Leg[] }
export type Answer<T> = { ok: true; data: T } | { ok: false; error: string; hint: string | null }

const db = () => createClient() as unknown as SupabaseClient

/** Every room, and everyone in one from this day on */
export async function loadRooms(from: string): Promise<RoomsNow> {
  const [items, stays, plans, held] = await Promise.all([
    db().from('booking_items').select('id, name, code, tags, capacity, is_active').eq('category', 'accommodation'),
    db().from('stays').select('id, ref, item_id, check_in, check_out, stay_people(first_name, last_name, is_booker)').in('stage', BOOKED).gt('check_out', from).limit(1000),
    db().from('stay_rooms').select('stay_id, starts_on, ends_on, item_id, booking_id').limit(2000),
    db().from('bookings').select('id, item_id, starts_at, ends_at, note, person:user_profiles!bookings_user_id_fkey(first_name, last_name), stays!stays_booking_id_fkey(id)').in('status', ['pending', 'confirmed']).gt('ends_at', `${from}T00:00:00Z`).limit(2000),
  ])
  if (items.error || stays.error) throw new Error((items.error ?? stays.error)!.message)
  const rooms = ((items.data ?? []) as { id: string; name: string; code: string | null; tags: string[] | null; capacity: number | null; is_active: boolean }[])
    .map((r): RoomChoice => ({ id: r.id, name: r.name, short: r.code ?? r.name, group: roomGroup(r), capacity: r.capacity ?? 1, active: r.is_active }))
    .sort((a, b) => ROOM_GROUPS.indexOf(a.group) - ROOM_GROUPS.indexOf(b.group) || a.name.localeCompare(b.name, undefined, { numeric: true }))
  const ids = new Set(rooms.map(r => r.id))
  const rows = (plans.data ?? []) as StayRoomRow[]
  type S = { id: string; ref: string; item_id: string | null; check_in: string | null; check_out: string | null; stay_people: { first_name: string; last_name: string | null; is_booker: boolean }[] }
  const beds: InRoom[] = ((stays.data ?? []) as S[]).flatMap(s => {
    const name = [...s.stay_people].sort((a, b) => Number(b.is_booker) - Number(a.is_booker)).map(p => [p.first_name, p.last_name].filter(Boolean).join(' ')).join(' and ') || s.ref
    return legsOf(s, rows).map(l => ({ ...l, stayId: s.id, name }))
  })
  // A room booked in Bookings with no stay on it
  type B = { id: string; item_id: string; starts_at: string; ends_at: string; person: { first_name: string | null; last_name: string | null } | null; stays: { id: string }[] | null }
  const planned = new Set(rows.map(r => r.booking_id))
  for (const b of (held.data ?? []) as unknown as B[]) {
    if (!ids.has(b.item_id) || b.stays?.length || planned.has(b.id)) continue
    beds.push({ item: b.item_id, from: b.starts_at.slice(0, 10), to: b.ends_at.slice(0, 10), stayId: null, name: [b.person?.first_name, b.person?.last_name].filter(Boolean).join(' ') || 'A booking' })
  }
  return { rooms, beds }
}

/** Everyone on the portal, to pick from */
export async function loadPortalPeople(): Promise<{ id: string; name: string }[]> {
  const [{ data }, { data: tests }] = await Promise.all([
    db().from('user_profiles').select('id, first_name, last_name, username').limit(2000),
    db().from('presence').select('profile_id').eq('presence', 'test'),
  ])
  const test = new Set((tests ?? []).map(t => t.profile_id as string))
  return ((data ?? []) as { id: string; first_name: string | null; last_name: string | null; username: string | null }[]).filter(p => !test.has(p.id))
    .map(p => ({ id: p.id, name: [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || p.username || '' })).filter(p => p.name)
    .sort((a, b) => a.name.localeCompare(b.name))
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<Answer<T>> {
  const { data, error } = await db().rpc(fn, args)
  if (error) return { ok: false, error: error.message, hint: error.hint || null }
  return { ok: true, data: data as T }
}

export const setRooms = (stayId: string, plan: Leg[], share: boolean) => call<Changed>('stay_rooms_set', { p_stay: stayId, p_rooms: plan.map(l => ({ item: l.item, from: l.from, to: l.to })), p_share: share })
export interface NewStay { name: string | null; profileId: string | null; item: string | null; checkIn: string; checkOut: string | null; type: string; share: boolean; phone: string; email: string; isNew: boolean }
export const addStay = (n: NewStay) => call<{ stay: string; name: string; check_in: string; check_out: string }>('stay_add', {
  p_name: n.name, p_profile: n.profileId, p_item: n.item, p_check_in: n.checkIn, p_check_out: n.checkOut, p_type: n.type, p_share: n.share, p_phone: n.phone || null, p_email: n.email || null, p_new: n.isNew,
})
export const undoAdd = (stayId: string) => call<null>('stay_add_undo', { p_stay: stayId })
export const setDetails = (who: { profileId: string | null; personId: string | null }, d: { phone?: string; email?: string; diet?: string[]; dietOther?: string; allergies?: string }) => call<null>('person_details_set', {
  p_profile: who.profileId, p_person: who.profileId ? null : who.personId, p_phone: d.phone ?? null, p_email: d.email ?? null, p_diet: d.diet ?? null, p_diet_other: d.dietOther ?? null, p_allergies: d.allergies ?? null,
})
