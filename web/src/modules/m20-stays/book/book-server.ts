import { CODE } from '@/modules/growth/lib'
import { toStayPrices, type StayPrices } from '@/modules/m15-bookings/lib/pricing'
import { createServiceClient } from '@/core/lib/supabase/service'
import { campClosed, type CampRules } from '../lib/camping'
import { campRules } from '../lib/camping-rules-server'
import { closedHeld, type ClosedDays } from '../lib/closed-days'
import { closedDays } from '../lib/closed-days-server'
import { parseVia } from '../lib/input'
import type { LivingAnswers } from '../lib/living-questions'
import { isCampsite } from '../lib/room-group'
import { addDays, todayKey } from '../lib/show'
import type { Db } from '@/core/types/database'

export interface BookRoom {
  id: string
  name: string
  description: string | null
  photo: string | null
  /** More photos after the cover (booking_items.photos) */
  photos: string[]
  /** Tag slugs (dorm-bed, female, cabin, private-room…), for what's included */
  tags: string[]
  /** Its pin on the site map, in percent of the picture; null when not placed */
  pin: { x: number; y: number } | null
  capacity: number | null
  prices: StayPrices | null
  /** Nights already held (waiting or confirmed bookings), no names: [starts_at, ends_at) */
  taken: { starts_at: string; ends_at: string }[]
}

export interface Known {
  firstName: string
  lastName: string
  email: string
  phone: string
  about: string
  whatBrings: string
  /** The two questions about daily life here, as they answered them on an earlier stay */
  living?: LivingAnswers
  /** Their profile photo, if any */
  avatar?: string | null
}

export interface BookData {
  rooms: BookRoom[]
  skills: string[]
  /** Each circle's seal (colour and glyph), for Where would you like to help (decision #119) */
  circleLooks: { name: string; color: string | null; icon: string | null }[]
  today: string
  via: { channel: string | null; username: string | null; note: string | null }
  /** The tracked link they came by (modules/growth), from its utm_content */
  link: string | null
  /** Signed in: what's known already (Plan a stay skips it) */
  known: Known | null
  /** Nights closed to new requests (a private event). Already in every room's `taken` for a new booking; a stay that exists keeps its own nights, so its screens add them */
  closed: ClosedDays[]
  prefill: { room: string | null; checkIn: string | null; checkOut: string | null }
  /** The site map's picture, for "where it is" in a place's pop-up */
  siteMapUrl: string | null
  /** Camping's notice and room on the nights ahead (a new request only; null without campsites) */
  camp: CampRules | null
}

/**
 * What the booking needs. Bookings are read with the service role because a visitor may not read them; only the
 * nights leave the server, never who booked them.
 */
export async function loadBook(supabase: Db, userId: string | null, email: string | null,
  q: { via?: string; room?: string; from?: string; to?: string; utm_content?: string }, forNew = true): Promise<BookData> {
  const today = todayKey()
  const service = createServiceClient()
  const [{ data: items }, { data: circles }, { data: settings }] = await Promise.all([
    supabase.from('booking_items').select('id, name, description, photo_url, capacity, stay_prices').eq('category', 'accommodation').eq('is_active', true).order('name'),
    // The seal's colour and glyph too; a community without the icon column still gets the names
    supabase.from('circles').select('name, color, icon').is('archived_at', null).order('sort_order')
      .then(r => (r.error ? supabase.from('circles').select('name, color').is('archived_at', null).order('sort_order') : r)),
    // The site map picture (only its address), read with the service role because visitors can't read the settings
    service.from('community_settings').select('site_map_url').maybeSingle(),
  ])
  // Photos, tags and map pins, read on their own so a community without those columns still books (as the space page does)
  const { data: extra, error: extraError } = await supabase.from('booking_items').select('id, photos, tags, map_x, map_y').eq('category', 'accommodation').eq('is_active', true)
  const more = new Map(((extraError ? [] : extra) ?? []).map(e => [e.id as string, e as { photos: string[] | null; tags: string[] | null; map_x: number | null; map_y: number | null }]))
  const ids = (items ?? []).map(i => i.id as string)
  const hasCamp = forNew && [...more.values()].some(isCampsite)
  const [{ data: bookings }, camp, closed] = await Promise.all([ids.length
    ? service.from('bookings').select('item_id, starts_at, ends_at').in('item_id', ids).in('status', ['pending', 'confirmed']).gte('ends_at', `${today}T00:00:00`)
    : { data: [] }, hasCamp ? campRules(service, today) : null, closedDays(service)])
  // Too soon to get the ground ready, or the campground full: held on every campsite, so the calendars show it
  const campHeld = camp ? campClosed(camp, today) : []
  const closedNights = forNew ? closedHeld(closed) : []
  const rooms: BookRoom[] = (items ?? []).map(i => ({
    id: i.id, name: i.name, description: i.description ?? null, photo: i.photo_url ?? null, capacity: i.capacity ?? null,
    photos: more.get(i.id)?.photos ?? [], tags: more.get(i.id)?.tags ?? [],
    pin: more.get(i.id)?.map_x != null && more.get(i.id)?.map_y != null ? { x: more.get(i.id)!.map_x!, y: more.get(i.id)!.map_y! } : null,
    prices: toStayPrices(i.stay_prices),
    taken: [...(bookings ?? []).filter(b => b.item_id === i.id).map(b => ({ starts_at: b.starts_at, ends_at: b.ends_at })), ...(isCampsite({ tags: more.get(i.id)?.tags }) ? campHeld : []), ...closedNights],
  }))

  let known: Known | null = null
  if (userId) {
    const { data: me } = await supabase.from('user_profiles').select('first_name, last_name, public_bio, avatar_url').eq('id', userId).maybeSingle()
    // A number from an earlier stay, so it isn't asked again
    const { data: mine } = await service.from('stay_people').select('id').eq('profile_id', userId).order('created_at', { ascending: false }).limit(5)
    const { data: phones } = mine?.length ? await service.from('stay_contacts').select('phone').in('person_id', mine.map(m => m.id)).not('phone', 'is', null).limit(1) : { data: [] }
    // What they wrote about living here on their last stay that has it, so it isn't asked again
    const { data: told } = await service.from('stay_people').select('stays!inner(answers)').eq('profile_id', userId).eq('is_booker', true).order('created_at', { ascending: false }).limit(5)
    const last = ((told ?? []) as unknown as { stays: { answers: LivingAnswers | null } }[]).map(t => t.stays?.answers).find(x => x?.living_together)
    // Step 2's profile answers, when that table exists
    const { data: intake } = await supabase.from('user_intake').select('what_brings_you').eq('user_id', userId).maybeSingle()
    known = {
      firstName: me?.first_name ?? '', lastName: me?.last_name ?? '', email: email ?? '',
      phone: phones?.[0]?.phone ?? '', avatar: (me as { avatar_url?: string | null } | null)?.avatar_url ?? null, about: me?.public_bio ?? '', whatBrings: (intake as { what_brings_you?: string } | null)?.what_brings_you ?? '',
      living: { typical_week: last?.typical_week ?? '', living_together: last?.living_together ?? '' },
    }
  }

  const DATE = /^\d{4}-\d{2}-\d{2}$/
  const checkIn = q.from && DATE.test(q.from) && q.from >= today ? q.from : null
  const checkOut = checkIn && q.to && DATE.test(q.to) && q.to > checkIn && q.to <= addDays(today, 800) ? q.to : null
  return {
    rooms, today,
    skills: (circles ?? []).map(c => c.name as string),
    circleLooks: ((circles ?? []) as { name: string; color?: string | null; icon?: string | null }[]).map(c => ({ name: c.name, color: c.color ?? null, icon: c.icon ?? null })),
    via: parseVia(q.via),
    link: typeof q.utm_content === 'string' && CODE.test(q.utm_content) ? q.utm_content : null,
    known,
    prefill: { room: q.room && ids.includes(q.room) ? q.room : null, checkIn, checkOut },
    camp, closed,
    siteMapUrl: (settings as { site_map_url: string | null } | null)?.site_map_url ?? null,
  }
}
