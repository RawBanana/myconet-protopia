import { arrivalToConfirm, BOOKED, type Stage } from '../lib/stages'
import { addDays, fullName, money, partyName } from '../lib/show'
import { balanceDue, nights } from '../lib/deal'
import type { StayPersonRow, StayRow } from '../lib/types'
import { byRoom, legsOf } from '../lib/rooms'
import type { StaysData } from './admin-server'
import type { LooseBooking } from './SheetViews'
import type { ContactRow } from './contacts-server'
import type { Ctx } from './ContactsTable'
import { ComingGoingList } from './ComingGoingList'
import type { Db } from '@/core/types/database'

/**
 * Bookings › Arriving & leaving (decision #125; was "Arrivals" for both lists): who comes and goes in the next seven
 * days, one row per stay, with what the team needs on the day, in Sonia's order of value: the date and arrival time,
 * the room, nights, what's still to pay, WhatsApp, and for a leaver whether the room is taken again that day. Diet
 * and allergies only when given. Only admins and the hospitality lead open it (requireStaysTeam), the people who read
 * phones in Contacts already.
 */

export interface DayRow {
  stayId: string
  name: string
  /** The booker's key in People (contacts-server), so the name opens their side panel */
  rowKey: string | null
  stage: Stage
  date: string
  /** Arrivals only: the day has passed and the stay isn't On site yet (nobody pressed Arrived) */
  late?: boolean
  /** Arrivals only: Arrived? The daily job moved it On site and nobody has confirmed the arrival (decision #157) */
  toConfirm?: boolean
  /** Arrivals only: stay_contacts.arrival.time of the booker. Nothing asks for it yet, so it's empty today */
  time: string | null
  room: string | null
  nights: number | null
  /** Still to pay (the total plus extra charges) after the checked payments, only when more than 0 */
  due: string | null
  phone: string | null
  noWhatsapp: boolean
  /** Leavers only: someone else's stay or booking starts in the same room that day */
  turnover?: boolean
  /** Leavers only: the room is shared and the other guest stays on, so it isn't free after */
  stillShared?: boolean
  /** In both lists this week (arrives and leaves within 7 days): the other day, so the two rows read as one person */
  alsoOn?: string
  food: { who: string | null; diet: string; allergies: string | null }[]
}

type Food = Record<string, { diet: string[]; diet_other: string | null; allergies: string | null }>

/** Phones and arrival details for the people on these stays (admins and the hospitality lead may read them) */
export async function loadDayContacts(supabase: Db, personIds: string[]) {
  if (!personIds.length) return new Map<string, { phone: string | null; time: string | null }>()
  const { data } = await supabase.from('stay_contacts').select('person_id, phone, arrival').in('person_id', personIds)
  return new Map(((data ?? []) as { person_id: string; phone: string | null; arrival: Record<string, unknown> | null }[])
    .map(c => [c.person_id, { phone: c.phone, time: typeof c.arrival?.time === 'string' && c.arrival.time.trim() ? c.arrival.time.trim() : null }]))
}

export function dayRows({ data, today, peopleOf, roomName, food, contacts, loose }: {
  data: StaysData; today: string; peopleOf: Map<string, StayPersonRow[]>; roomName: Map<string, string>; food: Food
  contacts: Map<string, { phone: string | null; time: string | null }>; loose: LooseBooking[]
}): { arriving: DayRow[]; leaving: DayRow[]; people: { arriving: number; leaving: number; total: number } } {
  const booked = data.stays.filter(s => [...BOOKED, 'left'].includes(s.stage))
  const arriving = booked.filter(s => isArriving(s, today)).sort((a, b) => a.check_in!.localeCompare(b.check_in!))
  const leaving = booked.filter(s => isLeaving(s, today)).sort((a, b) => a.check_out!.localeCompare(b.check_out!))
  const paysOf = new Map<string, StaysData['payments']>()
  for (const p of data.payments) paysOf.set(p.stay_id, [...(paysOf.get(p.stay_id) ?? []), p])
  const chargesOf = new Map<string, StaysData['charges']>()
  for (const c of data.charges ?? []) chargesOf.set(c.stay_id, [...(chargesOf.get(c.stay_id) ?? []), c])

  // A room taken again the day a leaver goes: another booked stay, or a booking made in Rooms, starting that day
  const starts = new Map<string, string[]>()
  const starting = (item: string, date: string, stayId: string) => starts.set(`${item}|${date}`, [...(starts.get(`${item}|${date}`) ?? []), stayId])
  // Someone in several rooms: each on its own nights, and they leave the last one
  const inRooms = byRoom(data.stays, data.plans)
  const roomOf = (s: StayRow, last: boolean) => { const l = legsOf(s, data.plans); return (last ? l[l.length - 1] : l[0])?.item ?? (l.length ? null : s.item_id) }
  for (const s of inRooms) if (BOOKED.includes(s.stage) && s.item_id && s.check_in) starting(s.item_id, s.check_in, s.id)
  for (const b of loose) starting(b.item_id, b.starts_at.slice(0, 10), '')
  const takenAgain = (s: StayRow) => (starts.get(`${roomOf(s, true)}|${s.check_out}`) ?? []).some(id => id !== s.id)
  // A shared room (a bed for 2): another booked stay in the same room goes on past this one's last night
  const staysOn = (s: StayRow) => !!roomOf(s, true) && !!s.check_out && inRooms.some(o => o.id !== s.id && o.item_id === roomOf(s, true) && BOOKED.includes(o.stage)
    && !!o.check_in && !!o.check_out && o.check_in < s.check_out! && o.check_out > s.check_out!)

  const row = (s: StayRow, date: string, leaver: boolean): DayRow => {
    const people = peopleOf.get(s.id) ?? []
    const booker = people.find(p => p.is_booker) ?? people[0]
    const due = ['confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site'].includes(s.stage) ? balanceDue(s.total_amount, paysOf.get(s.id) ?? [], chargesOf.get(s.id)) : null
    return {
      stayId: s.id,
      name: partyName(people) || s.ref,
      rowKey: booker ? booker.profile_id ?? (booker.email ? `e:${booker.email}` : `p:${booker.id}`) : null,
      stage: s.stage,
      date,
      late: !leaver && date < today && s.stage !== 'on_site' ? true : undefined,
      toConfirm: !leaver && arrivalToConfirm(s) ? true : undefined,
      time: !leaver && booker ? contacts.get(booker.id)?.time ?? null : null,
      room: roomName.get(roomOf(s, leaver) ?? '') ?? null,
      nights: nights(s.check_in, s.check_out),
      due: due && due > 0 ? money(due, s.currency) : null,
      phone: (booker && contacts.get(booker.id)?.phone) || people.map(p => contacts.get(p.id)?.phone).find(Boolean) || null,
      noWhatsapp: s.answers?.no_whatsapp === true,
      turnover: leaver && !staysOn(s) ? takenAgain(s) : undefined,
      stillShared: leaver && staysOn(s) ? true : undefined,
      alsoOn: leaver ? (arriving.includes(s) ? s.check_in! : undefined) : (leaving.includes(s) ? s.check_out! : undefined),
      food: people.flatMap(p => {
        const f = p.profile_id ? food[p.profile_id] : undefined
        const diet = f ? [...f.diet.filter(d => d !== 'none'), f.diet_other].filter(Boolean).join(', ') : ''
        if (!diet && !f?.allergies) return []
        const who = people.length > 1 ? p.first_name || fullName(p) || null : null
        return [{ who, diet: diet ? diet[0].toUpperCase() + diet.slice(1) : '', allergies: f?.allergies ?? null }]
      }),
    }
  }
  const count = (list: StayRow[]) => list.reduce((n, s) => n + Math.max(1, peopleOf.get(s.id)?.length ?? 0), 0)
  return {
    arriving: arriving.map(s => row(s, s.check_in!, false)),
    leaving: leaving.map(s => row(s, s.check_out!, true)),
    people: { arriving: count(arriving), leaving: count(leaving), total: count([...new Set([...arriving, ...leaving])]) },
  }
}

/** The tab's number: the people arriving or leaving this week, each counted once (someone who comes and goes within
 *  the week is in both lists) */
export function comingGoingCount(data: StaysData, peopleOf: Map<string, StayPersonRow[]>, today: string) {
  return data.stays.filter(s => isArriving(s, today) || isLeaving(s, today)).reduce((n, s) => n + Math.max(1, peopleOf.get(s.id)?.length ?? 0), 0)
}

/** Arriving this week, or due already and not marked On site yet, or On site by the daily job and not confirmed (so
 *  Arrived can still be pressed the day after) */
export function isArriving(s: StayRow, today: string) {
  if (!s.check_in || (!BOOKED.includes(s.stage) && s.stage !== 'left')) return false
  if (s.check_in >= today) return s.check_in < addDays(today, 7)
  return (s.stage !== 'on_site' || arrivalToConfirm(s)) && s.stage !== 'left' && !!s.check_out && s.check_out > today
}
export function isLeaving(s: StayRow, today: string) {
  return !!s.check_out && (BOOKED.includes(s.stage) || s.stage === 'left') && s.check_out >= today && s.check_out < addDays(today, 7)
}

export function ComingGoing({ rows, ready, today, people, ctx }: { rows: ReturnType<typeof dayRows>; ready: boolean; today: string; people: ContactRow[]; ctx: Ctx }) {
  const keys = new Set([...rows.arriving, ...rows.leaving].map(r => r.rowKey).filter(Boolean))
  return <ComingGoingList rows={rows} ready={ready} today={today} people={people.filter(p => keys.has(p.key))} ctx={ctx} />
}
