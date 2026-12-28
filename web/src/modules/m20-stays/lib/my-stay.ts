/**
 * The signed-in person's current or next stay (Sonia, 28 Nov: "for portal members that are not booked for a stay - we
 * should have a button to 'stay with us'"): the Dashboard and the menu show Your stay when there is one, else Stay
 * with us. Read with the person's own session: RLS lets them read only the stays they booked;
 * one they're a companion on comes from stays_with_me(). Server only.
 */
import { cache } from 'react'
import { createServiceClient } from '@/core/lib/supabase/service'
import { balanceDue } from './deal'
import { dates, money, todayKey } from './show'
import { stayPos, type StayPos } from './journey'
import { OPEN, type Stage } from './stages'
import { staysWithMe } from './stays-with-me'
import { fmtDate, fmtDateRange } from '@/core/lib/format'
import type { Db } from '@/core/types/database'

export { STAY_STEPS, stayPos, type StayPos, type Turn } from './journey'

export interface MyStay {
  id: string
  stage: Stage
  checkIn: string | null
  checkOut: string | null
  room: string | null
  /** Their own row on the stay, to open their private page */
  personId: string | null
  /** Confirmed: the room is held until then for Finish booking */
  holdUntil?: string | null
  /** Booked, and they're the one who pays: what is still to pay, as their private page says it (0 while the team
   *  checks a payment they said they made). Null when there's nothing for them to pay */
  due?: number | null
  /** They said they paid and the team hasn't checked it yet */
  waiting?: boolean
  currency?: string
  /** An application to the apprentice program the team hasn't turned into a stay yet (no dates): its own words */
  application?: boolean
  /** They booked it: only the booker finishes booking and pays (a companion has nothing to do) */
  booker?: boolean
}

/** Booked: the deposit is in, so what's left is "the rest" (the private page's Pay the rest) */
const BOOKED: Stage[] = ['deposit_paid', 'fully_paid', 'arriving']

/**
 * What the booker still has to pay on a booked stay, the private page's own sum (book/private-server.ts: the total
 * plus extra charges, less checked payments). Payments and charges are the team's to read, so this uses the service
 * client, only after the person's own session has read the stay (RLS) and only for the one who booked it.
 */
async function dueFor(stay: { id: string; total_amount: number | null }): Promise<{ due: number | null; waiting: boolean }> {
  try {
    const service = createServiceClient()
    const [{ data: payments }, { data: charges }] = await Promise.all([
      service.from('stay_payments').select('amount, claimed_at, checked_at').eq('stay_id', stay.id),
      service.from('stay_charges').select('amount').eq('stay_id', stay.id),
    ])
    // They said they paid and the team hasn't checked it yet: nothing to ask of them now
    if ((payments ?? []).some(p => p.claimed_at && !p.checked_at)) return { due: 0, waiting: true }
    return { due: balanceDue(stay.total_amount === null ? null : Number(stay.total_amount),
      (payments ?? []).map(p => ({ amount: p.amount === null ? null : Number(p.amount), checked_at: p.checked_at as string | null })), charges ?? []), waiting: false }
  } catch {
    return { due: null, waiting: false } // the button still says where the stay stands
  }
}

/** Asked once per request: the layout, the menu and the Dashboard all show it */
export const loadMyStay = cache(async (supabase: Db, userId: string): Promise<MyStay | null> => {
  const [{ data: people }, { data: booked }] = await Promise.all([
    supabase.from('stay_people').select('id, stay_id, is_booker').eq('profile_id', userId).limit(30),
    supabase.from('stays').select('id').eq('booker_id', userId).limit(30),
  ])
  const ids = [...new Set([...(people ?? []).map(p => p.stay_id as string), ...(booked ?? []).map(s => s.id as string)])]
  if (!ids.length) return null
  const today = todayKey()
  const [{ data: stays }, withMe] = await Promise.all([
    supabase.from('stays').select('id, stage, check_in, check_out, item_id, hold_until, booker_id, total_amount, currency, booked_before, answers').in('id', ids).in('stage', OPEN),
    staysWithMe(supabase, people),
  ])
  const own = new Set((stays ?? []).map(s => s.id))
  const next = [...(stays ?? []), ...withMe.filter(s => !own.has(s.id) && OPEN.includes(s.stage as Stage)).map(s => ({ ...s, total_amount: null, answers: null }))]
    .filter(s => !s.check_out || s.check_out >= today)
    .sort((a, b) => (a.check_in ?? '9999').localeCompare(b.check_in ?? '9999'))[0]
  if (!next) return null
  const { data: item } = next.item_id ? await supabase.from('booking_items').select('name').eq('id', next.item_id).maybeSingle() : { data: null }
  const mine = (people ?? []).find(p => p.stay_id === next.id)
  // Money booked before the portal kept stays is in the team's sheet: nothing to ask for here
  const isBooker = next.booker_id === userId || !!mine?.is_booker
  const pays = BOOKED.includes(next.stage as Stage) && !next.booked_before && isBooker
  // Confirmed: a payment they said they made is the team's to check (their private page's "Almost booked")
  const paying = pays ? await dueFor(next)
    : next.stage === 'confirmed' ? { due: null, waiting: await claimed(next.id) } : { due: null, waiting: false }
  return {
    id: next.id, stage: next.stage as Stage, checkIn: next.check_in, checkOut: next.check_out, room: item?.name ?? null,
    personId: mine?.id ?? null,
    holdUntil: (next as { hold_until?: string | null }).hold_until ?? null,
    due: paying.due, waiting: paying.waiting, currency: next.currency ?? undefined,
    application: !!(next.answers as { apprentice?: unknown } | null)?.apprentice && !next.check_in,
    booker: isBooker,
  }
})

/** A payment they said they made that the team hasn't checked yet (service client, after RLS let them read the stay) */
async function claimed(stayId: string): Promise<boolean> {
  try {
    const { data } = await createServiceClient().from('stay_payments').select('id').eq('stay_id', stayId).not('claimed_at', 'is', null).is('checked_at', null).limit(1)
    return !!data?.length
  } catch { return false }
}

/** Where it stands, in the guest's words (the same as their private page, StayStatus) */
export function myStayLine(s: MyStay): { label: string; line: string } {
  const when = s.checkIn ? dates(s.checkIn, s.checkOut) : 'Dates to agree'
  const where = [when, s.room].filter(Boolean).join(' · ')
  if (s.application) return { label: 'Application sent', line: 'The apprentice program' }
  switch (s.stage) {
    case 'lead': case 'new': case 'talking': case 'call_booked': return { label: 'Request sent', line: where }
    case 'waiting_list': return { label: 'On the waiting list', line: where }
    case 'confirmed': return { label: s.waiting ? 'Almost booked' : 'Confirmed: finish booking', line: where }
    case 'on_site': return { label: "You're here", line: where }
    default: return { label: s.waiting ? "We're checking your payment" : "You're coming", line: where }
  }
}

/**
 * Which buttons someone sees (Sonia, 28 Nov: "it is a button, should show up as such. And for people that have not
 * joined there should also be a button prompting them too. People that joined but are not currently booked to stay
 * should see the stay with us button"):
 * - visitor, or explorer (hasn't finished joining): Join the portal (primary) and Stay with us
 * - joined (joining member and up), no current or upcoming stay: Stay with us (primary)
 * - joined with a stay: Your stay (with its dates), never Stay with us
 * Staff are members here, by their own stays.
 */
export interface StayCta {
  who: 'visitor' | 'explorer' | 'member'
  /** Your stay: its dates, where it stands in the guest's words, and what's theirs to do now, if anything */
  stay: StayButton | null
}
export interface StayButton {
  /** "7–14 Dec", short enough for a button in the menu */
  line: string
  /** Where it stands, in the guest's words ("Request sent", "You're coming") */
  status: string
  /** What's theirs to do now, as the button says it ("Pay the rest · $177.50", "Finish booking by 9 Dec"); null with
   *  nothing to do */
  action: string | null
  tone: StayTone
  pos: StayPos | null
}

export function stayCta(signedIn: boolean, joined: boolean, stay: MyStay | null): StayCta {
  if (!signedIn) return { who: 'visitor', stay: null }
  if (!stay) return { who: joined ? 'member' : 'explorer', stay: null }
  return { who: joined ? 'member' : 'explorer', stay: stayButton(stay) }
}

export type StayTone = 'wait' | 'act' | 'good'
/**
 * Your stay as one line (Sonia, 6 Dec, option C: the tag inside the button went, #152 replaced): with something to do
 * the button says it, the private page's own words and sum (Sonia, 5 Dec: "there is an action to be performed… pay
 * money - so it should be clearly indicated"); with nothing to do, "Your stay · 7–14 Dec" and a dot, yellow while the
 * team has the next move, green once they're coming or here.
 */
export function stayButton(s: Pick<MyStay, 'stage' | 'holdUntil' | 'due' | 'waiting' | 'currency' | 'checkIn' | 'checkOut' | 'application' | 'booker'>): StayButton {
  const line = s.checkIn ? shortDates(s.checkIn, s.checkOut) : ''
  const pos = stayPos(s.stage, s)
  const status = s.application ? 'Application sent'
    : s.stage === 'confirmed' ? (s.waiting ? 'Almost booked' : 'Confirmed')
    : ['lead', 'new', 'talking', 'call_booked'].includes(s.stage) ? 'Request sent'
    : s.stage === 'waiting_list' ? 'On the waiting list'
    : s.stage === 'on_site' ? "You're here"
    : s.waiting ? "We're checking your payment" : "You're coming"
  // Booked with money still to pay: the private page's main button, as the thing to do
  if (s.due && s.due > 0 && BOOKED.includes(s.stage)) return { line, status, action: `Pay the rest · ${money(s.due, s.currency)}`, tone: 'act', pos }
  // A companion has nothing to finish (the review of 9 Dec): only when we know they booked it
  if (s.stage === 'confirmed' && !s.waiting && s.booker !== false) return { line, status, action: s.holdUntil ? `Finish booking by ${shortDay(s.holdUntil)}` : 'Finish your booking', tone: 'act', pos }
  return { line, status, action: null, tone: pos?.turn === 'us' ? 'wait' : 'good', pos }
}
const shortDay = (d: string) => fmtDate(d, 'day', { timeZone: process.env.NEXT_PUBLIC_COMMUNITY_TIME_ZONE || 'UTC' })

/** "10–24 Jan", or "28 Jan – 3 Feb": short enough for a button in the menu */
function shortDates(a: string, b: string | null): string {
  return b ? fmtDateRange(a, b, { year: false }) : `from ${fmtDate(a)}`
}
