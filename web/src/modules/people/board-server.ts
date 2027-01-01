import type { SupabaseClient } from '@supabase/supabase-js'
import { moduleOn } from '@/core/lib/modules'
import { phoneDigits, roomKey } from '@/modules/laundry/parse'
import { addDays, readDaysOff, readDuties, readPeopleOn, type Slot } from '@/modules/schedule/store'
import { loadStays, type StaysData } from '@/modules/m20-stays/admin/admin-server'
import { loadContacts, type ContactRow } from '@/modules/m20-stays/admin/contacts-server'
import { GUEST_TYPE_LABEL, type GuestType } from '@/modules/m20-stays/lib/guest-type'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { stayAccess } from '@/modules/m20-stays/lib/server'
import { todayKey } from '@/modules/m20-stays/lib/show'
import type { StayAccess } from '@/modules/m20-stays/lib/types'
import type { Db } from '@/core/types/database'
import { inOrder, laundryOpen, ownerOf, staleStay, whereOf, whereToday, type BoardDuty, type BoardPerson, type LensKey } from './lenses'

/**
 * People, the working view: one row per person with everything the portal knows about them. The person is their profile
 * (user_profiles.id); stays, the schedule, food needs, laundry and circles all point at it, and someone who has only
 * booked, with no profile yet, is keyed by their stay until they get one. There is no second people table.
 *
 * Every read uses the viewer's own session, so the database decides what each team gets: admins and the hospitality lead
 * everything on stays, admins the laundry ledger, the kitchen circle only who is here and what they eat.
 */

export interface PeopleAccess extends StayAccess { userId: string; kitchen: boolean; lenses: Partial<Record<LensKey, boolean>> }

/** What this person may open in People; null: only the community view */
export async function peopleAccess(supabase: Db, userId: string | null): Promise<PeopleAccess | null> {
  if (!userId || !STAYS_ON) return null
  const [access, kitchens, mine, me] = await Promise.all([
    stayAccess(supabase, userId),
    supabase.from('circles').select('slug').contains('duties', ['kitchen']).is('archived_at', null),
    supabase.from('org_unit_members').select('org_units(circle)').eq('user_id', userId),
    supabase.from('user_profiles').select('lead_circles').eq('id', userId).maybeSingle(),
  ])
  if (access.host) {
    return { ...access, userId, kitchen: true, lenses: { hosting: true, kitchen: true, schedule: moduleOn('schedule'), laundry: access.admin && moduleOn('laundry'), money: true } }
  }
  const circles = new Set([...((me.data?.lead_circles ?? []) as string[]), ...(mine.data ?? []).map(m => one(m.org_units)?.circle).filter(Boolean) as string[]])
  if (!moduleOn('schedule') || !(kitchens.data ?? []).some(k => circles.has(k.slug))) return null
  return { ...access, userId, kitchen: true, lenses: { kitchen: true, schedule: true } }
}

const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null)

export interface LaundryRow {
  id: string; profile_id: string | null; contact_phone: string | null; room_key: string | null; room: string; status: string
  weight_kg: number | string | null; amount: number | string | null; currency: string; requested_at: string; weighed_at: string | null; paid_at: string | null
}

export interface Board {
  people: BoardPerson[]
  today: string
  /** What the person page needs beside the row: the stays data and each person's laundry. Null for the kitchen's view */
  stays: StaysData | null
  laundryOf: Map<string, LaundryRow[]>
  /** Laundry nobody could be matched to */
  loose: LaundryRow[]
  /** Whoever is here or coming, by the row's id, as the stays side panel reads them: edited from People without leaving it */
  panels: Record<string, ContactRow>
}

type FoodRow = { user_id: string; diet: string[] | null; diet_other: string | null; allergies: string | null }

/** The parts every lens shares, by profile: food, this week's duties, days off, circles, contact details */
async function loadShared(supabase: Db, today: string, access: PeopleAccess) {
  const db = supabase as unknown as SupabaseClient
  const to = addDays(today, 6)
  const none = Promise.resolve({ data: [] as never[] })
  const sched = moduleOn('schedule')
  const [food, slots, duties, off, rota, members, circles, contacts] = await Promise.all([
    supabase.from('user_food').select('user_id, diet, diet_other, allergies'),
    sched ? db.from('schedule_slots').select('id, day, duty_id, profile_id, name, source').gte('day', today).lte('day', to).order('day') : none,
    sched ? readDuties(db).catch(() => []) : [],
    sched ? readDaysOff(db, today, to).catch(() => []) : [],
    sched && access.host ? readPeopleOn(db, today).catch(() => []) : [],
    supabase.from('org_unit_members').select('user_id, org_units(kind, circle)'),
    supabase.from('circles').select('slug, name').is('archived_at', null),
    // Contact details someone gave beside their sign-in (data gaps); no rows until that change is applied
    access.host ? db.from('profile_contacts').select('profile_id, email, phone') : none,
  ])
  const duty = new Map(duties.map(d => [d.id, d]))
  const dutiesOf = new Map<string, BoardDuty[]>()
  for (const s of (slots.data ?? []) as Slot[]) {
    const d = duty.get(s.duty_id)
    if (s.profile_id && d) dutiesOf.set(s.profile_id, [...(dutiesOf.get(s.profile_id) ?? []), { day: s.day, name: d.name, section: d.section, dutyId: s.duty_id }])
  }
  const circleName = new Map((circles.data ?? []).map(c => [c.slug, c.name]))
  const circlesOf = new Map<string, string[]>()
  for (const m of members.data ?? []) {
    const u = one(m.org_units)
    const name = u?.kind === 'circle' ? circleName.get(u.circle) : null
    if (name) circlesOf.set(m.user_id, [...new Set([...(circlesOf.get(m.user_id) ?? []), name])])
  }
  return {
    sched, dutiesOf, circlesOf,
    foodOf: new Map(((food.data ?? []) as FoodRow[]).map(f => [f.user_id, f])),
    offOf: new Map(off.filter(o => o.profile_id).map(o => [o.profile_id!, o])),
    rotaOf: new Map(rota.map(r => [r.profile_id, r])),
    contactOf: new Map(((contacts.data ?? []) as { profile_id: string; email: string | null; phone: string | null }[]).map(c => [c.profile_id, c])),
  }
}
type Shared = Awaited<ReturnType<typeof loadShared>>

const foodPart = (s: Shared, pid: string | null): BoardPerson['food'] => {
  const f = pid ? s.foodOf.get(pid) : undefined
  return { answered: !!f?.diet?.length, diet: (f?.diet ?? []).filter(d => d !== 'none'), other: f?.diet_other ?? null, allergies: f?.allergies?.trim() || null }
}
const offPart = (s: Shared, pid: string | null): BoardPerson['off'] => {
  const o = pid ? s.offOf.get(pid) : undefined
  return o ? { kind: o.kind, from: o.starts_on, to: o.ends_on } : null
}

export async function loadBoard(supabase: Db, access: PeopleAccess): Promise<Board> {
  const today = todayKey()
  return access.host ? teamBoard(supabase, access, today) : kitchenBoard(supabase, access, today)
}

/** Who is here now and in the next two weeks, for someone who cooks: names, dates, food and duties, nothing about money */
async function kitchenBoard(supabase: Db, access: PeopleAccess, today: string): Promise<Board> {
  const db = supabase as unknown as SupabaseClient
  const [shared, here] = await Promise.all([
    loadShared(supabase, today, access),
    db.rpc('schedule_on_site', { p_from: today, p_to: addDays(today, 14) }),
  ])
  const seen = new Map<string, { profile_id: string | null; name: string; day: string; until: string | null }>()
  for (const h of (here.data ?? []) as { day: string; profile_id: string | null; name: string; until: string | null }[]) {
    const key = h.profile_id ?? `n:${h.name}:${h.until}`
    if (!seen.has(key)) seen.set(key, h)
  }
  const ids = [...seen.values()].map(h => h.profile_id).filter(Boolean) as string[]
  const { data: profs } = ids.length ? await supabase.from('user_profiles').select('id, username, avatar_url').in('id', ids) : { data: [] }
  const prof = new Map((profs ?? []).map(p => [p.id, p]))
  const people = [...seen].map(([key, h]): BoardPerson => {
    const pid = h.profile_id, p = pid ? prof.get(pid) : undefined, now = h.day === today
    return {
      id: pid ?? key, profileId: pid, username: p?.username ?? null, name: h.name, avatar: p?.avatar_url ?? null, where: now ? 'here' : 'coming', status: null, away: false, back: null,
      type: null, bed: null, from: now ? null : h.day, to: h.until, ongoing: !h.until, stayId: null, stays: 0, children: 0, circles: pid ? shared.circlesOf.get(pid) ?? [] : [],
      food: foodPart(shared, pid), duties: pid ? shared.dutiesOf.get(pid) ?? [] : [], rota: null, off: offPart(shared, pid), laundry: null, money: null, contact: null, next: null, nextOn: null,
    }
  })
  return { people: people.sort(inOrder), today, stays: null, laundryOf: new Map(), loose: [], panels: {} }
}

async function teamBoard(supabase: Db, access: PeopleAccess, today: string): Promise<Board> {
  const db = supabase as unknown as SupabaseClient
  const washing = !!access.lenses.laundry
  const [shared, laundry, profs, codes, [stays, contacts]] = await Promise.all([
    loadShared(supabase, today, access),
    washing ? db.from('laundry_requests').select('id, profile_id, contact_phone, room_key, room, status, weight_kg, amount, currency, requested_at, weighed_at, paid_at').neq('status', 'cancelled').order('requested_at', { ascending: false }).limit(1000)
      : Promise.resolve({ data: [] as never[] }),
    supabase.from('user_profiles').select('id, username').limit(2000),
    // The beds' short names (D1-1); loadStays leaves them out
    db.from('booking_items').select('id, code').eq('category', 'accommodation'),
    loadStays(supabase).then(async (d): Promise<[StaysData, ContactRow[]]> => [d, await loadContacts(supabase, d, true)]),
  ])
  const username = new Map((profs.data ?? []).map(p => [p.id, p.username]))
  const code = new Map(((codes.data ?? []) as { id: string; code: string | null }[]).map(c => [c.id, c.code]))
  const room = new Map(stays.rooms.map(r => [r.id, { ...r, code: code.get(r.id) ?? null }]))
  const stay = new Map(stays.stays.map(s => [s.id, s]))
  const kids = new Map<string, number>()
  for (const p of stays.people) if (p.is_child) kids.set(p.stay_id, (kids.get(p.stay_id) ?? 0) + 1)

  const rows = contacts.filter(r => r.presence?.kind !== 'test').map(r => {
    const pid = r.profileId
    // The team says they're here, and their only stay is cancelled or over: they're here without it, so its dates, bed and status aren't theirs now
    const live = !!r.stay && !(r.presence?.kind === 'on_site' && staleStay(r.stay.stage))
    const s = live ? stay.get(r.stay!.id) : undefined
    const place = s?.item_id ? room.get(s.item_id) : undefined
    const rota = pid ? shared.rotaOf.get(pid) : undefined
    const given = pid ? shared.contactOf.get(pid) : undefined
    const phone = r.phone ?? given?.phone ?? null
    const where = whereToday(whereOf(r.stay, r.presence?.kind ?? null, today), rota)
    const x = r.sheet
    const type = (rota?.stay_type as GuestType | undefined) ?? x?.guestType ?? null
    const p: BoardPerson = {
      id: pid ?? `s-${r.personId}`, profileId: pid, username: (pid && username.get(pid)) || null, name: r.name, avatar: r.avatar, where, status: live ? r.stay!.status : null, away: r.presence?.kind === 'away', back: where === 'away' ? rota?.back ?? null : null,
      type: type ? GUEST_TYPE_LABEL[type] ?? null : null, bed: place?.code ?? place?.name ?? null, from: s?.check_in ?? null, to: s?.check_out ?? (r.stay && !live ? null : rota?.until) ?? null,
      ongoing: rota?.ongoing ?? !!(s as { ongoing?: boolean } | undefined)?.ongoing, stayId: s?.id ?? null, stays: r.stays,
      children: s && r.stay?.isBooker ? kids.get(s.id) ?? 0 : 0, circles: pid ? shared.circlesOf.get(pid) ?? [] : [],
      food: foodPart(shared, pid), duties: shared.sched ? (pid ? shared.dutiesOf.get(pid) ?? [] : []) : null,
      rota: rota ? { on: rota.in_rota, max: rota.max_per_week, light: rota.light } : null, off: offPart(shared, pid),
      laundry: washing ? { waiting: 0, waitingSince: null, owed: 0, currency: 'USD', last: null } : null,
      // One stay's money is its booker's, so a couple's balance isn't counted twice
      money: live && r.stay && x && r.stay.isBooker ? { total: r.stay.total, paid: x.paid, due: x.elsewhere ? null : x.toBePaid, currency: r.stay.currency, elsewhere: x.elsewhere, estimate: x.estimate, toCheck: !!r.toCheck } : null,
      contact: { phone, email: given?.email ?? r.email, noWhatsapp: r.noWhatsapp }, next: r.nextStep, nextOn: r.nextStepOn,
    }
    return { id: p.id, row: r, profileId: pid, phone: phoneDigits(phone), here: where === 'here' || where === 'away', roomKeys: [place?.code, place?.name].filter(Boolean).map(n => roomKey(n!)), p }
  })

  const laundryOf = new Map<string, LaundryRow[]>(), loose: LaundryRow[] = []
  for (const l of (laundry.data ?? []) as LaundryRow[]) {
    const who = ownerOf(l, rows)
    if (!who) { loose.push(l); continue }
    laundryOf.set(who.id, [...(laundryOf.get(who.id) ?? []), l])
    const sum = who.p.laundry!
    if (l.status === 'requested' || l.status === 'out') { sum.waiting += 1; sum.waitingSince = l.requested_at }
    if (l.status === 'owed') { sum.owed += Number(l.amount ?? 0); sum.currency = l.currency }
    if (!sum.last) sum.last = l.requested_at
  }
  return { people: rows.map(r => r.p).sort(inOrder), today, stays, laundryOf, loose: loose.filter(l => laundryOpen(l.status)),
    panels: Object.fromEntries(rows.filter(r => ['here', 'away', 'coming'].includes(r.p.where)).map(r => [r.id, r.row])) }
}

