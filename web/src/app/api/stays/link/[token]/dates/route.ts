import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { askError, CAN_ASK_DATES } from '@/modules/m20-stays/lib/asked-dates'
import { askedPriceChange, bedTakenFrom } from '@/modules/m20-stays/lib/asked-dates-server'
import { closedHit, closedSay } from '@/modules/m20-stays/lib/closed-days'
import { closedDays } from '@/modules/m20-stays/lib/closed-days-server'
import { nights } from '@/modules/m20-stays/lib/deal'
import { appUrl, sendStayMessage } from '@/modules/m20-stays/lib/mail'
import { toTeam } from '@/modules/m20-stays/lib/messages'
import { logStay, openByToken } from '@/modules/m20-stays/lib/server'
import { dates, day, money, todayKey } from '@/modules/m20-stays/lib/show'

/**
 * The booker asks for other dates on a booked stay (Change your dates, from Deposit paid to On site; Sonia, 8 Dec):
 * stay longer or leave earlier. Kept on the stay until the team answers (Approve moves the stay and its room,
 * Decline keeps the dates); the nights aren't held meanwhile. The team gets an email with what it changes: the nights,
 * the price by the price list, and whether their bed is booked by someone else on the new nights. DELETE withdraws it.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!STAYS_ON) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { token } = await params
  const service = createServiceClient()
  const opened = await openByToken(service, token)
  if (!opened || !opened.person.is_booker) return NextResponse.json({ error: 'Only the person who booked can change the dates.' }, { status: 403 })
  const { stay, person } = opened
  if (!CAN_ASK_DATES.includes(stay.stage)) return NextResponse.json({ error: 'Your stay can’t change its dates here now: write to us.' }, { status: 409 })

  const b = await req.json().catch(() => ({})) as { checkIn?: unknown; checkOut?: unknown; note?: unknown }
  const checkIn = typeof b.checkIn === 'string' ? b.checkIn : '', checkOut = typeof b.checkOut === 'string' ? b.checkOut : ''
  const bad = askError(stay, checkIn, checkOut, todayKey())
  if (bad) return NextResponse.json({ error: bad }, { status: 400 })
  const closed = closedHit(await closedDays(service), { checkIn, checkOut }, { checkIn: stay.check_in, checkOut: stay.check_out })
  if (closed) return NextResponse.json({ error: closedSay(closed, todayKey()) }, { status: 409 })
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) || null : null

  const { error } = await service.from('stays').update({ asked_check_in: checkIn, asked_check_out: checkOut, asked_at: new Date().toISOString(), asked_note: note }).eq('id', stay.id)
  if (error) return NextResponse.json({ error: 'Could not send it. Please try again.' }, { status: 500 })

  // What it changes, for the log and the team's email
  const to = { checkIn, checkOut }
  const [change, takenFrom] = await Promise.all([askedPriceChange(service, stay, to), bedTakenFrom(service, stay, to)])
  const was = nights(stay.check_in, stay.check_out), now = nights(checkIn, checkOut)
  const facts = [
    `Now: ${dates(stay.check_in, stay.check_out)}${was ? ` · ${was} nights` : ''}. Asked: ${dates(checkIn, checkOut)}${now ? ` · ${now} nights` : ''}.`,
    ...(change === null ? [] : [change === 0 ? 'By the price list it costs the same.' : `By the price list: about ${money(Math.abs(change), stay.currency)} ${change > 0 ? 'more' : 'less'}.`]),
    ...(takenFrom ? [`Their bed is booked by someone else from ${day(takenFrom)}: move them to another bed first, or decline.`] : []),
    ...(note ? [`They wrote: “${note}”`] : []),
  ]
  await logStay(service, stay.id, 'dates_asked', { body: `Asked for ${dates(checkIn, checkOut)}${note ? `: “${note}”` : ''}`, data: { check_in: checkIn, check_out: checkOut, price_change: change, bed_taken_from: takenFrom } })
  await sendStayMessage(service, stay.id, 'team', toTeam.asksDates(person.first_name, { check_in: checkIn, check_out: checkOut }, facts, `${appUrl()}/admin/stays/${stay.id}`), 'team')
  return NextResponse.json({ ok: true })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!STAYS_ON) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { token } = await params
  const service = createServiceClient()
  const opened = await openByToken(service, token)
  if (!opened || !opened.person.is_booker) return NextResponse.json({ error: 'Only the person who booked can change the dates.' }, { status: 403 })
  const { stay } = opened
  if (!stay.asked_check_in) return NextResponse.json({ ok: true })
  const { error } = await service.from('stays').update({ asked_check_in: null, asked_check_out: null, asked_at: null, asked_note: null }).eq('id', stay.id)
  if (error) return NextResponse.json({ error: 'Could not withdraw it. Please try again.' }, { status: 500 })
  await logStay(service, stay.id, 'dates_answered', { body: `They withdrew asking for ${dates(stay.asked_check_in, stay.asked_check_out ?? null)}` })
  return NextResponse.json({ ok: true })
}
