import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { staysTeamApi } from '@/modules/m20-stays/admin/api-auth'
import { toGuest } from '@/modules/m20-stays/lib/messages'
import { tellBooker } from '@/modules/m20-stays/lib/notify'

const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * An admin changes a booked stay's dates (Admin › Stays › a stay, from Deposit paid to On site): someone left early,
 * someone stays longer. The stay and its room booking move together in the database (stay_change_dates, which checks
 * it's an admin); a room already booked on those nights refuses it. The total doesn't change. With `tell` (the editor's
 * "Email them the new dates", Sonia, 11 Dec) the booker gets the new dates by email; without it, no email.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await staysTeamApi({ admin: true })
  if (gate instanceof NextResponse) return gate
  const { id } = await params
  const b = await req.json().catch(() => ({})) as { checkIn?: string; checkOut?: string; tell?: boolean }
  if (!DAY.test(b.checkIn ?? '') || !DAY.test(b.checkOut ?? '')) return NextResponse.json({ error: 'Pick both days.' }, { status: 400 })
  if (b.checkIn! >= b.checkOut!) return NextResponse.json({ error: 'Leaving is after arriving.' }, { status: 400 })
  const { data: before } = await gate.mine.from('stays').select('check_in, check_out').eq('id', id).maybeSingle()
  const { error } = await gate.mine.rpc('stay_change_dates', { p_stay: id, p_check_in: b.checkIn!, p_check_out: b.checkOut! })
  if (error) {
    const taken = error.code === '23P01'
    return NextResponse.json({ error: error.message.includes(' is taken: ') ? `${error.message}. Move that one first, or pick other days.` : taken ? 'The room is already booked on some of those nights. Move the other booking first, or pick other days.' : error.message }, { status: taken ? 409 : 400 })
  }
  if (b.tell && before) {
    await tellBooker(createServiceClient(), id, link => toGuest.datesChanged({ check_in: b.checkIn!, check_out: b.checkOut! }, before, link))
  }
  return NextResponse.json({ ok: true })
}
