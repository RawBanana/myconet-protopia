/**
 * Admin › Stays › Contacts (Sonia, 28 Nov: "all contacts in one very well organized table with immediate actions"):
 * one row per person who asked for or booked a stay (bookers and companions, with or without an account), and with
 * "Everyone" also the portal's people who have no stay. Server only, after requireStaysTeam(): it reads what the
 * team may read with their own session, plus the sign-in list (service role, one call) to tell who has an account.
 */
import { startMonth } from '../lib/show'
import { signInList } from './sign-ins'
import { balanceDue, chargesTotal } from '../lib/deal'
import { wisePayMe } from '../lib/config'
import { inclVat, moneyElsewhere } from '../lib/money'
import { addDays, fullName, realEmail, sourceLabel, todayKey } from '../lib/show'
import { GUEST_TYPE_LABEL, guestTypeOf, nightsBetween, type GuestType } from '../lib/guest-type'
import { kindOf } from '../book/kinds'
import { stayPrice, workTradeOf, type PricedRoom } from '../lib/work-trade'
import { toStayPrices } from '@/modules/m15-bookings/lib/pricing'
import { EVENT_LABEL } from '../lib/event-words'
import { clashMap, type Clash } from '../lib/clash'
import { byRoom } from '../lib/rooms'
import { closedHit, type ClosedDays } from '../lib/closed-days'
import { MIN_STAY } from '../lib/config'
import { shortRequest } from '../lib/min-stay'
import { closedDays } from '../lib/closed-days-server'
import { statusOf, type Stage, type Status } from '../lib/stages'
import { PAY_METHOD_LABEL, type StayEventRow, type StayPaymentRow, type StayRow } from '../lib/types'
import type { StaysData } from './admin-server'
import type { Db } from '@/core/types/database'

export type Account = 'guest' | 'account' | 'shown' | 'none'
export type Needs = 'new' | 'payment' | 'overdue' | 'link' | 'missing' | 'deposit'

export interface ContactRow {
  key: string
  name: string
  avatar: string | null
  email: string | null
  phone: string | null
  /** "I don't have WhatsApp" on their stay: call or text, never wa.me */
  noWhatsapp: boolean
  profileId: string | null
  /** This person on that stay (stay_people.id): their address in People when they have no profile yet */
  personId: string | null
  /** The current or next stay, else the latest one; null = no stay */
  stay: null | {
    id: string; ref: string; stage: Stage
    /** The status (Miro's list): the stage, with Declined told apart from Cancelled */
    status: Status
    /** Ready to arrive with something still missing (the Miro board's "Missing items"): agreements, balance… */
    missing: string[]
    checkIn: string | null; checkOut: string | null; room: string | null
    nothingFree: boolean; isBooker: boolean; people: number
    /** An application to the apprentice program (answers.apprentice), in a line: "From March 2027 · Permaculture · asks
     *  for a scholarship"; null for a stay request */
    application: string | null
    total: number | null; deposit: number | null; currency: string
    /** Admins confirm a stay that has a room and dates */
    canConfirm: boolean
    /** Other dates the booker asked for on their private link, waiting for the team (lib/asked-dates.ts) */
    askedDates?: { checkIn: string; checkOut: string } | null
    holdUntil: string | null
    /** What's still to pay after checked payments */
    due: number | null
    /** Other stays that want the same place on some of the same nights (lib/clash.ts: the stay page's rule) */
    clash?: Clash[]
    /** Nights of theirs that an event closed to other guests (lib/closed-days.ts): Approve warns */
    closedOn?: ClosedDays | null
    /** A request for fewer nights than the shortest stay (lib/min-stay.ts) */
    short?: boolean
    /** The booker agreed in Finish booking, or opened their private link: the link is no longer what's missing */
    agreed: boolean; linkOpened: boolean
  }
  stays: number
  nextStep: string | null
  nextStepOn: string | null
  /** "Deposit due $500", "I paid: check", "Balance due $900", "Paid" */
  money: { label: string; tone: 'attention' | 'good' | 'neutral' } | null
  /** The payment an admin can mark checked from the row */
  toCheck: { id: string; amount: number | null; currency: string } | null
  cameFrom: string | null
  account: Account
  lastTouch: { at: string; what: string } | null
  needs: Needs[]
  /** The team's word over the bookings (member tiers, public.presence): on site, away, or a test account; null =
   *  what the bookings say */
  presence: { kind: 'on_site' | 'away' | 'test'; note: string; endsOn: string | null } | null
  /** the team's sheet's columns (Sonia, 28 Nov: "match the files the team is already using"); null without a stay */
  sheet: null | {
    guestType: GuestType; guestTypeLabel: string; guestTypeSet: boolean
    nights: number | null; days: number | null
    paid: number; toBePaid: number | null
    /** Booked before: the money is in the team's sheet, so Paid and To be paid stay blank (lib/money.ts) */
    elsewhere: boolean
    /** To be paid is the price list's estimate (no total yet): "About $304 · incl. 10% VAT", whole dollars, as on the stay page */
    estimate: boolean
    /** "incl. 10% VAT" for an estimate, else '' */
    vat: string
    /** The kind of place ("Female dorm", "Glass house"), the team sheet's "accommodation" */
    roomType: string | null
    /** Only where it was asked: a women's or men's dorm bed */
    gender: 'F' | 'M' | null
    hours: number | null
    /** They answered the booking's work-trade question with "Not this time" (no hours, not added by hand) */
    noWorkTrade: boolean
    /** Work-trade (lib/work-trade.ts): 20+ hours a week cover the bed, and food is $20 a day */
    covered: boolean
    /** Food for the stay when the bed is covered (perDay × nights) */
    food: number | null
    /** No total set yet: To be paid is what work-trade leaves (#128): "food" for a dorm bed, "difference + food" for a nicer
     *  place; null = the total is set, or no work-trade */
    owedNote: 'food' | 'difference + food' | 'difference' | 'hours off' | 'apprentice' | null
    /** The team set a total or wrote the deal down: Bed and food says "As agreed with the team", as the stay page does */
    agreed: boolean
    /** Under the work-trade hours: what their hours take off (lib/work-trade.ts › hoursOff), with no total yet */
    hoursOff: { hours: number; perMonth: number } | null
    /** The team made the stay an apprentice's: their price a month (food included), with no total yet or not */
    apprentice: number | null
    /** A food charge is on the stay: it replaces work-trade's automatic food */
    foodCharged: boolean
    /** Fully paid, here or gone, but no amount was ever recorded (the stays imported from the room bookings) */
    noAmount: boolean
    role: string | null
    payMethod: string | null
  }
}

const EVENT = EVENT_LABEL
const OPEN: Stage[] = ['lead', 'new', 'talking', 'call_booked', 'waiting_list', 'confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site']
// The private link only matters before they come: once On site, an unopened link is no reason to write (Sonia, 9 Dec: "send the link again for oscar? he was on site")
const BEFORE_ARRIVAL: Stage[] = OPEN.filter(x => x !== 'on_site' && x !== 'lead')

export async function loadContacts(supabase: Db, data: StaysData, everyone: boolean): Promise<ContactRow[]> {
  const today = todayKey()
  const stayIds = data.stays.map(s => s.id)
  // The stay page's rule (lib/clash.ts): same place, same nights, asking or booked, not a room shared on purpose
  const clashes = clashMap(byRoom(data.stays, data.plans))
  const bookerIds = data.people.filter(p => p.is_booker).map(p => p.id)
  // Profiles of everyone on a stay (photo, shown to members), and with "Everyone" the rest of the portal
  const pids = [...new Set(data.people.map(p => p.profile_id).filter(Boolean))] as string[]
  const PROFILE = 'id, first_name, last_name, avatar_url, show_to_members'
  // Together, not one after the other: each was its own trip to the database
  const [{ data: events }, { data: contacts }, signIns, { data: profs }, { data: pres }, closed] = await Promise.all([
    stayIds.length ? supabase.from('stay_events').select('stay_id, at, kind, body').order('at', { ascending: false }).limit(3000) : Promise.resolve({ data: [] }),
    bookerIds.length ? supabase.from('stay_contacts').select('person_id, phone, arrival').in('person_id', data.people.map(p => p.id)) : Promise.resolve({ data: [] }),
    // Without it, everyone with a profile shows as "guest"
    signInList().catch(() => []),
    everyone ? supabase.from('user_profiles').select(PROFILE).order('first_name').limit(2000)
      : pids.length ? supabase.from('user_profiles').select(PROFILE).in('id', pids) : Promise.resolve({ data: [] }),
    // Where they are, by the team's word (readable by admins and the hospitality lead only)
    supabase.from('presence').select('profile_id, presence, note, ends_on'),
    closedDays(supabase),
  ])
  const lastEvent = new Map<string, Pick<StayEventRow, 'at' | 'kind' | 'body'>>()
  for (const e of (events ?? []) as StayEventRow[]) if (!lastEvent.has(e.stay_id)) lastEvent.set(e.stay_id, e)
  const phoneOf = new Map(((contacts ?? []) as { person_id: string; phone: string | null }[]).map(c => [c.person_id, c.phone]))
  const arrivalOf = new Map(((contacts ?? []) as { person_id: string; arrival: unknown }[]).map(c => [c.person_id, c.arrival]))

  // Who has an account (a confirmed email that isn't a placeholder)
  const accounts = new Map<string, { email: string | null; confirmed: boolean }>()
  // Ghost profiles (people from the old sheets, app_metadata.ghost) have no account and no email we can write to
  for (const u of signIns) accounts.set(u.id, { email: realEmail(u.email), confirmed: !!u.email_confirmed_at && !u.user_metadata?.placeholder && !u.app_metadata?.ghost })

  const profile = new Map((profs ?? []).map(p => [p.id as string, p as { id: string; first_name: string | null; last_name: string | null; avatar_url: string | null; show_to_members: boolean | null }]))

  const presenceOf = new Map<string, ContactRow['presence']>()
  for (const p of (pres ?? []) as { profile_id: string; presence: 'on_site' | 'away' | 'test'; note: string; ends_on: string | null }[]) {
    if (!p.ends_on || p.ends_on >= today) presenceOf.set(p.profile_id, { kind: p.presence, note: p.note, endsOn: p.ends_on })
  }
  const stayById = new Map(data.stays.map(s => [s.id, s]))
  const chargesOf = new Map<string, StaysData['charges']>()
  for (const c of data.charges ?? []) chargesOf.set(c.stay_id, [...(chargesOf.get(c.stay_id) ?? []), c])
  const payOf = new Map<string, StayPaymentRow[]>()
  for (const p of data.payments) payOf.set(p.stay_id, [...(payOf.get(p.stay_id) ?? []), p])
  const staffOf = new Map(data.staff.map(s => [s.stay_id, s]))
  const roomName = new Map(data.rooms.map(r => [r.id, r.name]))
  const roomTags = new Map(data.rooms.map(r => [r.id, r.tags ?? []]))
  const priced = new Map<string, PricedRoom>(data.rooms.map(r => [r.id, { tags: r.tags ?? [], prices: toStayPrices(r.stay_prices) }]))
  const allPriced = [...priced.values()]
  const countOn = new Map<string, number>()
  for (const p of data.people) countOn.set(p.stay_id, (countOn.get(p.stay_id) ?? 0) + 1)

  // One person, many stays: group by profile, else by email, else they're only on that stay
  const groups = new Map<string, typeof data.people>()
  for (const p of data.people) {
    if (p.is_child) continue
    const key = p.profile_id ?? (p.email ? `e:${p.email}` : `p:${p.id}`)
    groups.set(key, [...(groups.get(key) ?? []), p])
  }

  const accountOf = (pid: string | null): Account => {
    if (!pid) return 'none'
    if (!accounts.get(pid)?.confirmed) return 'guest'
    return profile.get(pid)?.show_to_members ? 'shown' : 'account'
  }

  const rows: ContactRow[] = []
  for (const [key, list] of groups) {
    const mine = list.map(p => ({ p, s: stayById.get(p.stay_id) })).filter((x): x is { p: (typeof list)[number]; s: StayRow } => !!x.s)
    if (!mine.length) continue
    // Current or next stay: open and not over, soonest first; else the latest
    const open = mine.filter(x => OPEN.includes(x.s.stage) && (!x.s.check_out || x.s.check_out >= today))
      .sort((a, b) => (a.s.check_in ?? '9999').localeCompare(b.s.check_in ?? '9999'))
    const pick = open[0] ?? [...mine].sort((a, b) => b.s.created_at.localeCompare(a.s.created_at))[0]
    const s = pick.s, person = pick.p
    const pid = list.find(x => x.profile_id)?.profile_id ?? null
    const prof = pid ? profile.get(pid) : undefined
    const pays = payOf.get(s.id) ?? []
    const pending = pays.find(x => !x.checked_at && (x.claimed_at || x.wise_seen))
    // Booked before: the money is in the team's sheet, so no figure here (no due, no Paid, no Balance due)
    const due = s.booked_before ? null : balanceDue(s.total_amount, pays, chargesOf.get(s.id))
    let money: ContactRow['money'] = null
    if (s.booked_before && !pending) money = { label: moneyElsewhere(), tone: 'neutral' }
    else if (pending) money = { label: pending.claimed_at ? 'I paid: check' : 'Wise received: check', tone: 'attention' }
    else if (s.stage === 'confirmed' && s.deposit_amount !== null) money = { label: `Deposit due ${fmt(s.deposit_amount, s.currency)}`, tone: 'neutral' }
    else if (['deposit_paid', 'arriving', 'on_site'].includes(s.stage) && due && due > 0) money = { label: `Balance due ${fmt(due, s.currency)}`, tone: 'neutral' }
    else if (['fully_paid', 'arriving', 'on_site', 'left'].includes(s.stage) && s.total_amount !== null && due === 0) money = { label: 'Paid', tone: 'good' }
    const staff = staffOf.get(s.id)
    const ev = lastEvent.get(s.id)
    const booker = data.people.find(x => x.stay_id === s.id && x.is_booker)
    const needs: Needs[] = []
    // The stay's needs are the booker's: a companion's row would count one request twice (the review of 9 Dec)
    if (s.stage === 'new' && person.is_booker) needs.push('new')
    if (pending && person.is_booker) needs.push('payment')
    if (person.is_booker && staff?.next_step && staff.next_step_on && staff.next_step_on <= today && OPEN.includes(s.stage)) needs.push('overdue')
    // The Miro board's "Missing items" before arrival: a flag on Ready to arrive
    const missing: string[] = []
    if (s.stage === 'arriving') {
      // Booked before: agreed outside the portal, before Finish booking existed
      if (!s.agreed_at && !s.booked_before) missing.push('agreements')
      if (due && due > 0) missing.push('balance')
      if (booker && !arrivalOf.get(booker.id)) missing.push('arrival time')
      if (booker && !phoneOf.get(booker.id)) missing.push(s.answers?.no_whatsapp ? 'phone number' : 'WhatsApp')
    }
    if (missing.length && person.is_booker) needs.push('missing')
    // Approved but no deposit yet, and they arrive within 3 days (the coordinator's re-test: STAY-8665 arrived the next
    // day with the deposit unpaid and wasn't under Needs action)
    if (person.is_booker && s.stage === 'confirmed' && !s.booked_before && s.check_in && s.check_in <= addDays(today, 3) && s.check_out && s.check_out >= today) needs.push('deposit')
    if (person.is_booker && booker?.link_sent_at && !booker.link_opened_at && booker.link_sent_at < addDays(today, -2) && BEFORE_ARRIVAL.includes(s.stage)) needs.push('link')
    rows.push({
      key,
      name: prof ? fullName({ first_name: prof.first_name ?? person.first_name, last_name: prof.last_name ?? person.last_name }) : fullName(person),
      // The profile's photo, else the one sent with the booking (stay-photos, a signed link)
      avatar: prof?.avatar_url ?? list.map(x => data.photos?.[x.id]).find(Boolean) ?? null,
      email: list.map(x => realEmail(x.email)).find(Boolean) ?? (pid ? accounts.get(pid)?.email ?? null : null),
      phone: list.map(x => phoneOf.get(x.id)).find(Boolean) ?? null,
      noWhatsapp: s.answers?.no_whatsapp === true,
      profileId: pid, personId: person.id,
      stay: {
        id: s.id, ref: s.ref, stage: s.stage, status: statusOf(s.stage, s.closed_as, s.booked_before, s.arrived_at), missing, checkIn: s.check_in, checkOut: s.check_out, room: s.item_id ? roomName.get(s.item_id) ?? null : null,
        nothingFree: s.nothing_free, isBooker: person.is_booker, people: countOn.get(s.id) ?? 1,
        application: s.answers?.apprentice ? [`From ${startMonth(s.answers.apprentice.start)}`, s.answers.apprentice.tracks.join(', '), s.answers.apprentice.scholarship ? 'asks for a scholarship' : ''].filter(Boolean).join(' · ') : null,
        total: s.total_amount, deposit: s.deposit_amount, currency: s.currency,
        canConfirm: !!s.item_id && !!s.check_in && !!s.check_out && ['new', 'talking', 'call_booked', 'waiting_list'].includes(s.stage),
        holdUntil: s.hold_until, due, clash: clashes.get(s.id), closedOn: closedHit(closed, { checkIn: s.check_in, checkOut: s.check_out }),
        short: shortRequest(MIN_STAY, s, !!s.item_id && !!roomTags.get(s.item_id)?.includes('campsite')),
        askedDates: s.asked_check_in && s.asked_check_out ? { checkIn: s.asked_check_in, checkOut: s.asked_check_out } : null,
        agreed: !!s.agreed_at, linkOpened: !!booker?.link_opened_at,
      },
      stays: mine.length,
      nextStep: staff?.next_step ?? null, nextStepOn: staff?.next_step_on ?? null,
      money,
      toCheck: pending ? { id: pending.id, amount: pending.amount, currency: pending.currency } : null,
      cameFrom: s.source_channel || s.source_note ? sourceLabel(s.source_channel, s.source_note, null, s.answers?.heard_from) : null,
      account: accountOf(pid),
      lastTouch: ev ? { at: ev.at, what: EVENT[ev.kind] ?? ev.kind } : null,
      needs,
      presence: pid ? presenceOf.get(pid) ?? null : null,
      sheet: sheetOf(s, pays, chargesOf.get(s.id) ?? [], staff, s.item_id ? roomName.get(s.item_id) ?? null : null, s.item_id ? roomTags.get(s.item_id) ?? [] : [],
        stayPrice(s.item_id ? priced.get(s.item_id) ?? null : null, allPriced, Math.max(1, (countOn.get(s.id) ?? 1)), s.check_in, s.check_out, s.hours_per_week, { guestType: staff?.guest_type })),
    })
  }

  // Someone the team marked On site (who lives here, with no stay) is listed even without "Everyone" (Sonia, 28 Nov:
  // "we agreed that [the hospitality lead] is on-site now - where are they here?")
  const onStays = new Set(rows.map(r => r.profileId).filter(Boolean))
  if (!everyone) {
    const missing = [...presenceOf.entries()].filter(([pid, p]) => p?.kind === 'on_site' && !onStays.has(pid)).map(([pid]) => pid)
    if (missing.length) {
      const { data: more } = await supabase.from('user_profiles').select('id, first_name, last_name, avatar_url, show_to_members').in('id', missing)
      for (const p of (more ?? []) as { id: string; first_name: string | null; last_name: string | null; avatar_url: string | null; show_to_members: boolean | null }[]) profile.set(p.id, p)
    }
  }
  {
    for (const p of profile.values()) {
      if (!everyone && presenceOf.get(p.id)?.kind !== 'on_site') continue
      if (onStays.has(p.id)) continue
      const name = fullName({ first_name: p.first_name ?? '', last_name: p.last_name })
      rows.push({
        key: p.id, name: name || 'Someone', avatar: p.avatar_url, email: accounts.get(p.id)?.email ?? null, phone: null, noWhatsapp: false, profileId: p.id, personId: null,
        stay: null, stays: 0, nextStep: null, nextStepOn: null, money: null, toCheck: null, cameFrom: null,
        account: accountOf(p.id), lastTouch: null, needs: [], presence: presenceOf.get(p.id) ?? null, sheet: null,
      })
    }
  }
  return rows
}

function sheetOf(s: StayRow, pays: StayPaymentRow[], charges: StaysData['charges'], staff: { guest_type?: string | null; role?: string | null } | undefined, room: string | null, tags: string[], price: ReturnType<typeof stayPrice>): ContactRow['sheet'] {
  const nights = nightsBetween(s.check_in, s.check_out)
  const gt = guestTypeOf(nights, s.hours_per_week, staff?.guest_type)
  const paid = pays.filter(p => p.checked_at).reduce((n, p) => n + Number(p.amount ?? 0), 0)
  // An apprentice the team approved pays the apprentice price, food included: no dorm bed rule, no food on top
  const ap = price?.apprentice ?? null
  const wt0 = workTradeOf(s.hours_per_week, nights)
  const wt = ap ? { ...wt0, covered: false, food: null } : wt0
  const total = s.total_amount === null ? null : Number(s.total_amount)
  // Without a total yet, work-trade still leaves something to pay (#128): a dorm bed its food, a nicer place the
  // difference plus food (stayPrice); that's what's to be paid until the team sets the deal
  // Under 20 hours (#141 follow-up): every `everyHours` a week take `offPerMonth` off a month, so the place less that
  const off = !wt.covered ? price?.hoursOff ?? null : null
  // Every stay gets the price list's estimate (re-test 29 Nov: a plain guest showed "–" here and a blank Approve total
  // while the panel said "About $390"): work-trade, hours off or the plain price, as the stay page's stayEstimate. Only
  // without prices does work-trade fall back to its food
  const autoTotal = price ? price.total : wt.food
  // Food charges replace the automatic food (Sonia, 29 Nov: "food charges replace the auto food"): once the team adds
  // one, work-trade leaves only the difference for a nicer place (nothing for a dorm bed) and the charges say the food
  const foodCharged = charges.some(c => c.kind === 'food')
  const autoFood = price?.workTrade ? price.workTrade.food : wt.food
  const wtTotal = autoTotal === null || !foodCharged ? autoTotal : Math.max(0, autoTotal - (autoFood ?? 0))
  // A deal the team wrote down beats the estimate (lib/money.ts): with a deal note and no total, no estimate here either
  const byNote = total === null && !!s.deal_note?.trim()
  const owed = total ?? (byNote ? null : wtTotal)
  // No total yet, so what's owed is the price list's estimate: whole dollars and the VAT said, like the stay page's "About"
  const estimate = !s.booked_before && total === null && !byNote && wtTotal !== null
  const vat = estimate && price?.base.vat && !ap ? inclVat(price.base.vat.percent) : ''
  // Nothing is to be paid on a cancelled or declined stay (the review of 9 Dec: "about $304" on a cancelled one)
  const toBePaid = s.booked_before || s.stage === 'not_coming' || (owed === null && !charges.length) ? null : Math.max(0, (owed ?? 0) + chargesTotal(charges) - paid)
  // How it was paid: what the team said when recording it by hand (Sonia, 8 Dec), else Wise when Wise saw it or the
  // stay has its own Wise link
  const methods = [...new Set(pays.filter(p => p.checked_at || p.wise_seen).map(p => (p.method ? PAY_METHOD_LABEL[p.method] : p.source === 'wise-email' || p.wise_seen || s.pay_link ? 'Wise' : 'Other')))]
  return {
    guestType: gt.type, guestTypeLabel: GUEST_TYPE_LABEL[gt.type], guestTypeSet: gt.set,
    nights, days: nights === null ? null : nights + 1,
    // His To be paid: what's owed (the total, or work-trade's food / difference before a deal) plus extra charges
    // (food, laundry), less what's checked
    paid, toBePaid: toBePaid !== null && estimate ? Math.round(toBePaid) : toBePaid,
    elsewhere: !!s.booked_before, estimate, vat,
    roomType: room ? kindOf(room) : null,
    gender: tags.includes('female') ? 'F' : tags.includes('male') ? 'M' : null,
    hours: s.hours_per_week, noWorkTrade: !s.hours_per_week && s.entered_via !== 'hand', role: staff?.role ?? null,
    covered: wt.covered, food: wt.food, agreed: total !== null || byNote, owedNote: total === null && !byNote && autoTotal !== null
      ? (ap ? 'apprentice' : off ? 'hours off'
        : price?.workTrade ? (price.workTrade.dorm ? (foodCharged ? null : 'food') : (foodCharged ? 'difference' : 'difference + food'))
        : !price && wt.covered && !foodCharged ? 'food' : null)
      : null,
    hoursOff: off ? { hours: off.hours, perMonth: off.perMonth } : null,
    apprentice: ap ? ap.perMonth : null,
    foodCharged,
    noAmount: !s.booked_before && total === null && !wt.covered && ['fully_paid', 'arriving', 'on_site', 'left'].includes(s.stage) && !paid,
    payMethod: methods.length ? methods.join(', ') : s.pay_link || (wisePayMe() && s.total_amount !== null) ? 'Wise' : null,
  }
}

function fmt(n: number, currency: string) {
  const whole = Math.abs(n - Math.round(n)) < 0.005
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(n) }
  catch { return `${currency} ${n}` }
}
