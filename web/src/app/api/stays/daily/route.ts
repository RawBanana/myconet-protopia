import { sameSecret } from '@/core/lib/secret'
import type { SupabaseClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { STAY_SETTINGS, STAYS_ON } from '@/modules/m20-stays/lib/config'
import { thankable } from '@/modules/m20-stays/lib/after-stay'
import { balanceDue } from '@/modules/m20-stays/lib/deal'
import { appUrl, sendStayMessage } from '@/modules/m20-stays/lib/mail'
import { toGuest, toTeamDaily } from '@/modules/m20-stays/lib/messages'
import { tellBooker } from '@/modules/m20-stays/lib/notify'
import { logStay } from '@/modules/m20-stays/lib/server'
import { EARLY } from '@/modules/m20-stays/lib/stages'
import { addDays, partyName, todayKey } from '@/modules/m20-stays/lib/show'
import type { StayPaymentRow, StayRow } from '@/modules/m20-stays/lib/types'
import { moduleOn } from '@/core/lib/modules'
import { readChat } from '@/modules/chat/server'
import { beat } from '@/modules/ties/beat'

/**
 * Stays' daily jobs, once a morning: POST with the x-stays-key header = the STAYS_DAILY_SECRET secret. The Worker's
 * own Cron Trigger calls it at "stays.dailyHour" in the community's time zone (web/worker.ts; instance config), and
 * anyone with the key can call it by hand. Safe to call again the same day: each reminder is sent once per stay and
 * the morning summary once a day (the log says so), and the stages only move forward.
 * Test stays (someone on them is a test account: public.presence = 'test') still get the guest's emails, so the
 * journey can be tried, but never the team's emails and never a number in the summary.
 * Stays with no money here (booked before Stays, imported from room bookings, no total) never get a payment reminder.
 *   1. Holds: a day before a confirmed stay's hold ends, remind the guest; once it has ended with no "I paid", let
 *      the room go (the booking is cancelled, the stay goes back to Talking) and tell the team. Not when the guest
 *      arrives today or is already here: the summary asks the team instead.
 *   2. The balance (Sonia, 29 Nov: "3 days before you arrive we sent email with a reminder if it wasnt paid - then we
 *      remind them one day after, then when they arrive we make sure in pern"): 3 days before arrival, remind a guest
 *      whose deposit is checked of what's still to pay; if it's still unpaid a day later (2 days before), remind once
 *      more. Nothing after that and nothing on the day: the team checks in person. Not for test stays.
 *   3. Stages that follow the calendar: paid stays arriving within 2 days become Arriving; on their arrival day a
 *      booked stay (Deposit paid, Fully paid, Ready to arrive) becomes On site, not confirmed (Arrived?, decision #157:
 *      Sonia, 8 Dec, a guest arrived on 4 Dec and was still Ready to arrive on the 8th) until the team taps Confirm
 *      arrival; once only (a stay the team moved back with "Not arrived yet" stays where they put it); stays on site
 *      whose departure has passed become Left.
 *   3b. Emails that follow the calendar, each once per stay: two days before arrival the guest gets how to get here
 *      (only with stays.arrivalGuide); one to three days after they left, a thank you with the review link (only with
 *      stays.reviewUrl, never to team or staff), so a community turns each on by setting its link; the
 *      day after an arrival day nobody confirmed, the team is asked whether they came (never for test stays).
 *   4. Forget what is due (stays_forget_due).
 *   5. The morning summary to admins and the hospitality lead, only when something waits (arrivals to confirm too).
 *   6. The portal reads the chat topics it may read and files ideas in Admin › Reports (modules/chat/server.ts).
 * Not here yet: the 48-hour form (step 8). The Wise email reader posts to /api/stays/payments/incoming on its own.
 * A Worker may make about 50 outside calls per request, so each job does a few stays per run.
 */
const PER_JOB = 6

export async function POST(req: NextRequest) {
  const secret = process.env.STAYS_DAILY_SECRET
  if (!STAYS_ON || !secret || !sameSecret(req.headers.get('x-stays-key'), secret)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const service = createServiceClient()
  const today = todayKey()
  const now = new Date()
  const done: Record<string, number> = {}
  const count = (k: string) => { done[k] = (done[k] ?? 0) + 1 }

  // Which reminders a stay has had (the log keeps them as email lines with data.job)
  const sent = async (stayId: string, job: string) => {
    const { count: n } = await service.from('stay_events').select('id', { count: 'exact', head: true }).eq('stay_id', stayId).eq('data->>job', job)
    return (n ?? 0) > 0
  }
  const mark = (stayId: string, job: string) => logStay(service, stayId, 'changed', { body: `Daily: ${job.replaceAll('_', ' ')}`, data: { job, day: today } })
  // The day (community time) a reminder was first sent, or null
  const sentOn = async (stayId: string, job: string): Promise<string | null> => {
    const { data } = await service.from('stay_events').select('data, at').eq('stay_id', stayId).eq('data->>job', job).order('at').limit(1)
    const e = data?.[0] as { data: { day?: string }; at: string } | undefined
    return e ? (e.data?.day ?? todayKey(undefined, new Date(e.at))) : null
  }
  const peopleOf = async (stayId: string) => ((await service.from('stay_people').select('*').eq('stay_id', stayId).order('sort_order')).data ?? [])

  // Test stays: someone on them is a test account (member tiers' public.presence; none when it isn't there yet)
  const { data: testers } = await service.from('presence').select('profile_id, ends_on').eq('presence', 'test')
  const testIds = (testers ?? []).filter(t => !t.ends_on || t.ends_on >= today).map(t => t.profile_id as string)
  const { data: testPeople } = testIds.length ? await service.from('stay_people').select('stay_id').in('profile_id', testIds) : { data: [] }
  const testStays = new Set((testPeople ?? []).map(p => p.stay_id as string))
  const notTest = `(${[...testStays].join(',')})`
  let holdsToDecide = 0

  // 1. Holds
  const { data: held } = await service.from('stays').select('*').eq('stage', 'confirmed').not('hold_until', 'is', null).order('hold_until').limit(40)
  for (const s of (held ?? []) as StayRow[]) {
    const ends = new Date(s.hold_until!)
    if (ends > now && ends.getTime() - now.getTime() < 26 * 3600e3 && !noMoneyHere(s) && (done.hold_reminder ?? 0) < PER_JOB && !(await sent(s.id, 'hold_reminder'))) {
      await tellBooker(service, s.id, link => toGuest.holdReminder(s, link), { wait: true })
      await mark(s.id, 'hold_reminder'); count('hold_reminder')
    }
    if (ends <= now && (done.hold_ended ?? 0) < PER_JOB) {
      // No money here, or the guest arrives today or is here already: the team decides, not the clock
      if (noMoneyHere(s) || (s.check_in && s.check_in <= today)) { if (!testStays.has(s.id)) holdsToDecide++; continue }
      const { data: claims } = await service.from('stay_payments').select('id').eq('stay_id', s.id).not('claimed_at', 'is', null).limit(1)
      if (claims?.length) continue // they say they paid: the team checks first
      // The stay lets go of its bed first, so the bed's cancel doesn't log "no bed" on it
      await service.from('stays').update({ stage: 'talking', hold_until: null, booking_id: null }).eq('id', s.id)
      // A room another open stay shares stays booked for them
      const { count: sharing } = s.booking_id
        ? await service.from('stays').select('id', { count: 'exact', head: true }).eq('booking_id', s.booking_id).not('stage', 'in', '(left,not_coming)')
        : { count: 0 }
      if (s.booking_id && !sharing) await service.from('bookings').update({ status: 'cancelled' }).eq('id', s.booking_id).in('status', ['pending', 'confirmed'])
      await logStay(service, s.id, 'changed', { body: 'The hold ran out without a payment: the room is available again', data: { job: 'hold_ended' } })
      if (!testStays.has(s.id)) await sendStayMessage(service, s.id, 'team', toTeamDaily.holdEnded(partyName(await peopleOf(s.id)), `${appUrl()}/admin/stays/${s.id}`), 'team', { wait: true })
      count('hold_ended')
    }
  }

  // 2. The balance: 3 days before arrival, then once more a day later if it's still unpaid (never on the day itself).
  // Ready to arrive too: a stay becomes it 2 days before, after the first reminder
  const { data: owing } = await service.from('stays').select('*').in('stage', ['deposit_paid', 'arriving']).gte('check_in', addDays(today, 1)).lte('check_in', addDays(today, 3)).limit(30)
  for (const s of (owing ?? []) as StayRow[]) {
    if ((done.balance_due ?? 0) + (done.balance_due_again ?? 0) >= PER_JOB) break
    if (noMoneyHere(s) || testStays.has(s.id)) continue
    const { data: pays } = await service.from('stay_payments').select('*').eq('stay_id', s.id)
    // Extra charges (food, laundry) count too; none until the stay_charges migration is applied
    const { data: charges } = await service.from('stay_charges').select('amount').eq('stay_id', s.id)
    const due = balanceDue(s.total_amount, (pays ?? []) as StayPaymentRow[], charges ?? []) ?? 0
    const claimed = ((pays ?? []) as StayPaymentRow[]).some(p => p.kind === 'balance' && p.claimed_at && !p.checked_at)
    if (due <= 0 || claimed) continue
    // Which reminder: the first, or the second a day after it (only if the first went on an earlier day, and only 2 or 1
    // days before arrival); each once, however often the job runs
    const first = await sentOn(s.id, 'balance_due')
    const job = !first ? 'balance_due' : first < today && s.check_in! <= addDays(today, 2) ? 'balance_due_again' : null
    if (!job || (job === 'balance_due_again' && await sent(s.id, job))) continue
    await tellBooker(service, s.id, link => toGuest.balanceDue(s, due, s.check_in!, link), { wait: true })
    await mark(s.id, job); count(job)
  }

  // 3. Stages that follow the calendar
  const { data: arriving } = await service.from('stays').select('id').in('stage', ['deposit_paid', 'fully_paid']).lte('check_in', addDays(today, 2)).gte('check_out', today).limit(20)
  for (const s of arriving ?? []) { await service.from('stays').update({ stage: 'arriving' }).eq('id', s.id); count('arriving') }
  // The arrival day: On site, for the team to confirm (the service role leaves arrived_at empty: private.stays_arrival).
  // Never twice: a stay that was On site before and was moved back stays as the team left it
  const { data: here } = await service.from('stays').select('id').in('stage', ['deposit_paid', 'fully_paid', 'arriving']).lte('check_in', today).gt('check_out', today).limit(20)
  for (const s of here ?? []) {
    const { count: before } = await service.from('stay_events').select('id', { count: 'exact', head: true }).eq('stay_id', s.id).eq('kind', 'stage').eq('data->>to', 'on_site')
    if (before) continue
    await service.from('stays').update({ stage: 'on_site' }).eq('id', s.id); count('on_site')
  }
  // Only arrivals the team confirmed: an Arrived? nobody confirmed may be a no-show, so it stays in "arrivals to confirm"
  // for the team to decide, never quietly Departed (the review of 9 Dec)
  const { data: gone } = await service.from('stays').select('id').eq('stage', 'on_site').not('arrived_at', 'is', null).lt('check_out', today).limit(20)
  for (const s of gone ?? []) { await service.from('stays').update({ stage: 'left' }).eq('id', s.id); count('left') }

  // 3b. Guest and team emails that follow the calendar (Sonia, 11 Dec: "all of them"), each once per stay. Only for
  // stays whose day comes after this was added, so no old stay gets one. Three of each a run (a Worker makes about 50
  // outside calls a request); the windows are two or three days wide, so the rest go the next morning
  // Two days before arrival: getting here and the welcome guide (only with stays.arrivalGuide set)
  const { data: soon } = !STAY_SETTINGS?.arrivalGuide.url ? { data: [] } : await service.from('stays').select('*').in('stage', ['deposit_paid', 'fully_paid', 'arriving']).gte('check_in', addDays(today, 1)).lte('check_in', addDays(today, 2)).limit(20)
  for (const s of (soon ?? []) as StayRow[]) {
    if ((done.before_arrival ?? 0) >= 3) break
    if (await sent(s.id, 'before_arrival')) continue
    await tellBooker(service, s.id, link => toGuest.beforeArrival(s, STAY_SETTINGS?.arrivalGuide ?? null, link), { wait: true })
    await mark(s.id, 'before_arrival'); count('before_arrival')
  }
  // A day to three after they left: thank you, and the review link (only with stays.reviewUrl set)
  const { data: left } = !STAY_SETTINGS?.reviewUrl ? { data: [] } : await service.from('stays').select('*').eq('stage', 'left').gte('check_out', addDays(today, -3)).lt('check_out', today).limit(20)
  // Never to team or staff. When their types can't be read nobody gets it today: the window is three days wide
  const leftIds = (left ?? []).map(s => s.id as string)
  let toThank: StayRow[] = []
  if (leftIds.length) {
    const [types, bookers] = await Promise.all([
      service.from('stay_staff').select('stay_id, guest_type').in('stay_id', leftIds),
      service.from('stay_people').select('stay_id, profile_id').eq('is_booker', true).in('stay_id', leftIds),
    ])
    const who = (bookers.data ?? []).map(b => b.profile_id as string | null).filter((x): x is string => !!x)
    const persons = who.length ? await (service as unknown as SupabaseClient).from('schedule_people').select('profile_id, stay_type').in('profile_id', who) : { data: [], error: null }
    const failed = types.error ?? bookers.error ?? persons.error
    if (failed) console.error('after stay: types', failed.message)
    else toThank = thankable((left ?? []) as StayRow[], types.data ?? [], bookers.data ?? [], persons.data ?? [])
  }
  for (const s of toThank) {
    if ((done.after_stay ?? 0) >= 3) break
    if (await sent(s.id, 'after_stay')) continue
    await tellBooker(service, s.id, link => toGuest.afterStay(s, STAY_SETTINGS?.reviewUrl ?? '', link), { wait: true })
    await mark(s.id, 'after_stay'); count('after_stay')
  }
  // The day after an arrival day nobody confirmed: ask the team (test stays left out)
  const { data: unconfirmed } = await service.from('stays').select('*').eq('stage', 'on_site').is('arrived_at', null).eq('check_in', addDays(today, -1)).limit(20)
  for (const s of (unconfirmed ?? []) as StayRow[]) {
    if ((done.not_arrived ?? 0) >= 3) break
    if (testStays.has(s.id) || await sent(s.id, 'not_arrived')) continue
    await sendStayMessage(service, s.id, 'team', toTeamDaily.notArrived(partyName(await peopleOf(s.id)), s.check_in!, `${appUrl()}/admin/stays/${s.id}`), 'team', { wait: true })
    await mark(s.id, 'not_arrived'); count('not_arrived')
  }

  // 4. Forget what is due
  const { data: forgot } = await service.rpc('stays_forget_due')

  // 5. The morning summary, only when something waits, once a day, test stays left out
  const tests = testStays.size > 0
  const [{ count: newOnes }, { data: toCheck }, { count: arrivals }, { count: stepsDue }, { count: noStay }, { count: toConfirm }] = await Promise.all([
    (q => tests ? q.not('id', 'in', notTest) : q)(service.from('stays').select('id', { count: 'exact', head: true }).eq('stage', 'new')),
    (q => tests ? q.not('stay_id', 'in', notTest) : q)(service.from('stay_payments').select('id').not('claimed_at', 'is', null).is('checked_at', null).limit(50)),
    (q => tests ? q.not('id', 'in', notTest) : q)(service.from('stays').select('id', { count: 'exact', head: true }).in('stage', ['deposit_paid', 'fully_paid', 'arriving']).gte('check_in', today).lte('check_in', addDays(today, 2))),
    (q => tests ? q.not('stay_id', 'in', notTest) : q)(service.from('stay_staff').select('stay_id', { count: 'exact', head: true }).lte('next_step_on', today).not('next_step', 'is', null)),
    service.from('stay_incoming_payments').select('id', { count: 'exact', head: true }).is('stay_id', null).is('set_aside_at', null),
    (q => tests ? q.not('id', 'in', notTest) : q)(service.from('stays').select('id', { count: 'exact', head: true }).eq('stage', 'on_site').is('arrived_at', null)),
  ])
  const lines = [
    // The statuses' words (Miro's list): Applied, Ready to arrive
    newOnes ? `${newOnes} applied` : '', toCheck?.length ? `${toCheck.length} ${toCheck.length === 1 ? 'payment' : 'payments'} to check` : '', noStay ? `${noStay} money with no stay found` : '',
    arrivals ? `${arrivals} ready to arrive` : '', toConfirm ? `${toConfirm} ${toConfirm === 1 ? 'arrival' : 'arrivals'} to confirm` : '', stepsDue ? `${stepsDue} ${stepsDue === 1 ? 'next step' : 'next steps'} due` : '',
    holdsToDecide ? `${holdsToDecide} ${holdsToDecide === 1 ? 'hold ran out for a guest' : 'holds ran out for guests'} arriving or here: you decide` : '',
  ].filter(Boolean)
  // Once a day: a second run the same day finds today's summary in the log
  let summary = lines.length ? 'already sent today' : 'nothing waits'
  const { count: summaryToday } = await service.from('stay_events').select('id', { count: 'exact', head: true }).eq('data->>job', 'summary').eq('data->>day', today)
  if (lines.length && !summaryToday) {
    // The summary has no stay of its own: it's logged on the oldest new request, or the first stay with something waiting
    const anchorQ = service.from('stays').select('id').in('stage', [...EARLY, 'confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site'])
    const { data: anchor } = await (tests ? anchorQ.not('id', 'in', notTest) : anchorQ).order('created_at').limit(1)
    if (anchor?.[0]) {
      await sendStayMessage(service, anchor[0].id, 'team', toTeamDaily.morning(lines, `${appUrl()}/admin/people`), 'team', { keepStayPeople: true, wait: true })
      await logStay(service, anchor[0].id, 'changed', { body: 'Daily: the morning summary went to the team', data: { job: 'summary', day: today } })
      count('summary'); summary = 'sent'
    }
  }

  // 6. Ideas from the chat. A failure is reported here and tried again tomorrow; the stays' jobs are done by now
  const chat = moduleOn('chat') ? await readChat().catch(e => (e instanceof Error ? e.message : String(e))) : 'off'

  await beat(service, 'portal-daily', 26)
  return NextResponse.json({ ok: true, day: today, done, summary, forgot, chat })
}

/** No money goes through Stays for this one: Booked before (stays.booked_before: the money is in the team's sheet), or no
 *  total yet. An imported stay whose money the team now keeps here (Set the money clears the flag) gets reminders */
function noMoneyHere(s: StayRow): boolean {
  return s.total_amount == null || !!s.booked_before
}
