/**
 * Admin › Stays, the team's sheets as views (Sonia, 28 Nov: "let's try to match the files the team is already using"):
 * - MonthGrid: the team sheet's "Availability and Occupancy" tabs, a month with one row per bed and a name across the nights.
 *   Requests that hold nothing are faint, "?Name" (the team sheet's prospects). Under it, per night: free beds, free if the requests
 *   book, and the requests that would lose their bed.
 * - MonthsTable: the team sheet's "Monthly Arrivals" and "Monthly Totals": who arrives, nights sold, total, paid, to be paid,
 *   occupancy.
 * Server components; the data is what loadStays read with the team's own session.
 */
import Link from 'next/link'
import { BOOKED, EARLY, STATUS_LABEL, statusOf, type Status } from '../lib/stages'
import type { ContactRow } from './contacts-server'
import type { Ctx } from './ContactsTable'
import { CalendarBoard } from './CalendarBoard'
import { whoIsThere, type Retreat, type Staying } from '../lib/retreats'
import { addDays, dates, fullName, money, partyName } from '../lib/show'
import { legsOf, type Leg } from '../lib/rooms'
import type { StayPersonRow, StayRow } from '../lib/types'
import type { StaysData } from './admin-server'
import '../sheets.css'
import { fmtDate } from '@/core/lib/format'
import { isCampsite, roomGroup, ROOM_GROUPS } from '../lib/room-group'

/** A room booking with no stay (made in Rooms, or brought in from the sheet before the import) */
export interface LooseBooking { id: string; item_id: string; starts_at: string; ends_at: string; status: string; name: string }

type Kind = 'booked' | 'hold' | 'request'
interface Seg { key: string; itemId: string; from: string; to: string; kind: Kind; name: string; href: string | null; title: string; status: Status; stayId: string | null; rowKey: string | null; stage: StayRow['stage'] | null; legs: Leg[]; leg: number }

const kindOf = (s: StayRow): Kind | null =>
  s.stage === 'confirmed' ? 'hold' : [...BOOKED, 'left'].includes(s.stage) ? 'booked' : [...EARLY, 'waiting_list'].includes(s.stage) ? 'request' : null

export function monthKey(d: string) { return d.slice(0, 7) }
export function monthStart(m: string) { return `${m}-01` }
export function nextMonth(m: string) { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}` }
export function prevMonth(m: string) { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}` }
const monthName = (m: string) => fmtDate(`${m}-01T12:00:00Z`, 'monthLongYear', { timeZone: 'UTC' })
const daysIn = (m: string) => { const out: string[] = []; for (let d = monthStart(m); monthKey(d) === m; d = addDays(d, 1)) out.push(d); return out }

function segments(data: StaysData, peopleOf: Map<string, StayPersonRow[]>, loose: LooseBooking[]): Seg[] {
  const segs: Seg[] = []
  for (const s of data.stays) {
    const k = kindOf(s)
    if (!k || !s.check_in || !s.check_out) continue
    const first = (peopleOf.get(s.id) ?? []).find(p => p.is_booker) ?? (peopleOf.get(s.id) ?? [])[0]
    const name = first ? fullName(first) : s.ref
    const booker = (peopleOf.get(s.id) ?? []).find(p => p.is_booker)
    // The same key contacts-server gives the person, so a bar opens their row in the side panel
    const rowKey = booker ? booker.profile_id ?? (booker.email ? `e:${booker.email}` : `p:${booker.id}`) : null
    const status = statusOf(s.stage, s.closed_as, s.booked_before, s.arrived_at)
    // One bar for each room they have. No room: only someone booked or here, who waits in "No room yet"
    const legs = legsOf(s, data.plans)
    legs.forEach((l, i) => {
      if (!l.item && !BOOKED.includes(s.stage)) return
      segs.push({ key: legs.length > 1 ? `${s.id}:${l.from}` : s.id, itemId: l.item ?? NO_ROOM, from: l.from, to: l.to, kind: k, name, href: `/admin/stays/${s.id}`,
        title: `${name} · ${s.ref} · ${dates(l.from, l.to)}${legs.length > 1 ? ` (room ${i + 1} of ${legs.length}, stay ${dates(s.check_in, s.check_out)})` : ''} · ${STATUS_LABEL[status]}`, status, stayId: s.id, rowKey, stage: s.stage, legs, leg: i })
    })
  }
  for (const b of loose) {
    segs.push({ key: b.id, itemId: b.item_id, from: b.starts_at.slice(0, 10), to: b.ends_at.slice(0, 10), kind: b.status === 'pending' ? 'request' : 'booked', name: b.name, href: null, title: `${b.name} · ${dates(b.starts_at.slice(0, 10), b.ends_at.slice(0, 10))} · a room booking with no stay yet`, status: b.status === 'pending' ? 'new' : 'fully_paid', stayId: null, rowKey: null, stage: null, legs: [], leg: 0 })
  }
  return segs
}
/** Where someone booked or here without a room is drawn: not a bed, so it counts in no number */
const NO_ROOM = ''
const holds = (k: Kind) => k !== 'request'
const on = (s: Seg, night: string) => s.from <= night && night < s.to

/** Every stay with its dates, as a retreat's window lists them */
function staying(data: StaysData, peopleOf: Map<string, StayPersonRow[]>): Staying[] {
  const roomName = new Map(data.rooms.map(r => [r.id, r.name])), type = new Map(data.staff.map(s => [s.stay_id, s.guest_type ?? null]))
  return data.stays.flatMap(s => {
    const k = kindOf(s), legs = legsOf(s, data.plans)
    if (!k || s.stage === 'left' || !s.check_in || !s.check_out) return []
    return [{ stayId: s.id, name: partyName(peopleOf.get(s.id) ?? []), people: Math.max(1, peopleOf.get(s.id)?.length ?? 0), from: s.check_in, to: s.check_out, type: type.get(s.id) ?? null, request: k === 'request',
      room: [...new Set(legs.map(l => (l.item ? roomName.get(l.item) : null)).filter(Boolean))].join(', ') || null, roomed: legs.length > 0 && legs.every(l => !!l.item) }]
  })
}

/**
 * The Calendar (Bookings' page): the team sheet's Availability and Occupancy tabs, a month with one row per bed, grouped by kind of
 * room with free beds per group, requests as "?Name" (can be hidden), bars in their status's colour that open the
 * person's side panel. The data is worked out here; CalendarBoard draws it and filters it.
 */
export function MonthGrid({ data, peopleOf, loose, month, today, rows, ctx, retreats }: {
  data: StaysData; peopleOf: Map<string, StayPersonRow[]>; loose: LooseBooking[]; month: string; today: string; rows: ContactRow[]; ctx: Ctx; retreats: Retreat[]
}) {
  // Three months from the chosen one, so the Calendar scrolls sideways to later dates (Sonia, 29 Nov: "cannot scroll
  // to the side to reveal more dates"); the arrows still move it a month at a time.
  const second = nextMonth(month), third = nextMonth(second)
  const days = [...daysIn(month), ...daysIn(second), ...daysIn(third)]
  const first = days[0], end = addDays(days[days.length - 1], 1)
  // A place taken out of use still shows while someone is booked in it (camping closed with campers to come)
  const all = segments(data, peopleOf, loose).filter(x => x.from < end && x.to > first)
  const used = new Set(all.map(x => x.itemId))
  const rooms = data.rooms.filter(r => r.is_active !== false || used.has(r.id)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .map(r => ({ id: r.id, name: r.name, group: roomGroup(r), capacity: r.capacity ?? 1 }))
  const losing = all.filter(x => x.kind === 'request' && x.itemId && all.some(o => o !== x && o.itemId === x.itemId && holds(o.kind) && o.from < x.to && x.from < o.to))
  const roomName = new Map(rooms.map(r => [r.id, r.name]))
  const keys = new Set(all.map(x => x.rowKey).filter(Boolean))
  const stays = retreats.length ? staying(data, peopleOf) : []
  return (
    <CalendarBoard month={month} monthLabel={monthName(month)} rangeLabel={`${monthName(month).split(' ')[0]} to ${monthName(third)}`} prev={prevMonth(month)} next={nextMonth(month)} prevLabel={monthName(prevMonth(month)).split(' ')[0]} nextLabel={monthName(nextMonth(month)).split(' ')[0]}
      days={days} today={today} rooms={rooms} groups={ROOM_GROUPS}
      segs={all.map(x => ({ key: x.key, itemId: x.itemId, from: x.from, to: x.to, request: x.kind === 'request', name: x.name, title: x.title, status: x.status, stayId: x.stayId, rowKey: x.rowKey, stage: x.stage, legs: x.legs, leg: x.leg }))}
      losing={losing.map(x => ({ key: x.key, name: x.name, dates: dates(x.from, x.to), room: roomName.get(x.itemId) ?? '', stayId: x.stayId }))}
      rows={rows.filter(r => keys.has(r.key))} ctx={ctx} retreats={retreats.map(r => ({ ...r, ...whoIsThere(r, stays) }))} />
  )
}

/** The team sheet's Monthly Arrivals and Monthly Totals, from three months back to six ahead */
export function MonthsTable({ data, peopleOf, loose, today }: { data: StaysData; peopleOf: Map<string, StayPersonRow[]>; loose: LooseBooking[]; today: string }) {
  let m = monthKey(today)
  for (let i = 0; i < 3; i++) m = prevMonth(m)
  const months: string[] = []
  for (let i = 0; i < 10; i++) { months.push(m); m = nextMonth(m) }
  // Beds only: campers' nights and pitches would hide how full the house is
  const camp = new Set(data.rooms.filter(isCampsite).map(r => r.id))
  const rooms = data.rooms.filter(r => r.is_active !== false && !camp.has(r.id))
  const segs = segments(data, peopleOf, loose).filter(s => holds(s.kind) && s.itemId && !camp.has(s.itemId))
  const currency = data.stays.find(s => s.currency)?.currency ?? 'USD'
  const checked = (stayId: string) => data.payments.filter(p => p.stay_id === stayId && p.checked_at).reduce((n, p) => n + Number(p.amount ?? 0), 0)
  const rows = months.map(mo => {
    const days = daysIn(mo), first = days[0], end = addDays(days[days.length - 1], 1)
    const nights = segs.reduce((n, s) => n + days.filter(d => on(s, d)).length, 0)
    const arriving = data.stays.filter(s => s.check_in && monthKey(s.check_in) === mo && (kindOf(s) === 'booked' || kindOf(s) === 'hold'))
    const total = arriving.reduce((n, s) => n + Number(s.total_amount ?? 0), 0)
    const paid = arriving.reduce((n, s) => n + checked(s.id), 0)
    const looseArriving = loose.filter(b => b.status === 'confirmed' && monthKey(b.starts_at) === mo && b.starts_at.slice(0, 10) >= first && b.starts_at.slice(0, 10) < end)
    return {
      mo, nights, total, paid, due: Math.max(0, total - paid),
      occupancy: rooms.length ? Math.round((nights / (rooms.length * days.length)) * 100) : 0,
      who: [...arriving.map(s => ({ key: s.id, name: (peopleOf.get(s.id) ?? []).find(p => p.is_booker)?.first_name ?? s.ref, href: `/admin/stays/${s.id}`, on: s.check_in! })),
        ...looseArriving.map(b => ({ key: b.id, name: b.name, href: null as string | null, on: b.starts_at.slice(0, 10) }))].sort((a, b) => a.on.localeCompare(b.on)),
    }
  })
  return (
    <div className="mt">
      <p className="sty-quiet">Like the Monthly Arrivals and Monthly Totals tabs: approved and booked stays (requests hold nothing). Nights sold count every bed-night; the money is for stays arriving that month; occupancy is nights sold over {rooms.length} beds × the days.</p>
      <div className="sh-scroll">
        <table className="sh-table mt-table">
          <thead><tr><th>Month</th><th>Arrivals</th><th className="num">Nights sold</th><th className="num">Total</th><th className="num">Paid</th><th className="num">To be paid</th><th className="num">Occupancy</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.mo} className={r.mo === monthKey(today) ? 'now' : undefined}>
                <th scope="row"><Link href={`/admin/bookings?month=${r.mo}`}>{monthName(r.mo)}</Link></th>
                <td className="mt-who">{r.who.length ? r.who.map((w, i) => <span key={w.key}>{i ? ', ' : ''}{w.href ? <Link href={w.href}>{w.name}</Link> : w.name} <small>{Number(w.on.slice(8))}</small></span>) : <span className="sh-none">–</span>}</td>
                <td className="num">{r.nights}</td>
                <td className="num">{r.total ? money(r.total, currency) : '–'}</td>
                <td className="num">{r.paid ? money(r.paid, currency) : '–'}</td>
                <td className="num">{r.due ? money(r.due, currency) : '–'}</td>
                <td className="num">{r.occupancy}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
