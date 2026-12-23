import { NextRequest, NextResponse } from 'next/server'
import { laundryApi, noStore } from '@/modules/laundry/gate'
import { createRequest, listRequests, readSettings } from '@/modules/laundry/store'
import { phoneDigits } from '@/modules/laundry/parse'

/**
 * GET /api/laundry: the signed-in person's laundry requests (the team gets every room's), the price and the payment link.
 * POST /api/laundry { room, phone?, note?, bags?, for_someone?, stay_id?, name? }: "I have laundry". The team with
 * for_someone logs it for a room or a guest's stay without tying it to their own account.
 */
export async function GET() {
  const who = await laundryApi()
  if (who instanceof NextResponse) return who
  try {
    const [requests, s] = await Promise.all([
      listRequests(who.db, who.team ? {} : { profileId: who.id }),
      readSettings(who.db),
    ])
    return NextResponse.json({
      requests,
      settings: who.team ? s : { price_per_kg: s.price_per_kg, currency: s.currency, payment_link: s.payment_link },
    }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the laundry.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const who = await laundryApi()
  if (who instanceof NextResponse) return who
  const body = await req.json().catch(() => ({})) as { room?: string; phone?: string; note?: string; for_someone?: boolean; bags?: number; stay_id?: string; name?: string }
  const room = String(body.room ?? '').trim()
  if (!room) return NextResponse.json({ error: 'Which room is it for?' }, { status: 400 })
  if (room.length > 80) return NextResponse.json({ error: 'The room name is too long.' }, { status: 400 })
  const phone = phoneDigits(body.phone)
  if (body.phone && !/^\d{6,20}$/.test(phone)) return NextResponse.json({ error: 'That WhatsApp number doesn’t look right (country code and number).' }, { status: 400 })
  const forSomeone = !!body.for_someone && who.team
  const stayId = typeof body.stay_id === 'string' && /^[0-9a-f-]{36}$/i.test(body.stay_id) ? body.stay_id : null
  try {
    const s = await readSettings(who.db)
    const created = await createRequest(who.db, {
      room, phone, note: body.note, currency: s.currency, by: who.id, bags: Number(body.bags) || null,
      source: forSomeone ? 'admin' : 'portal',
      profileId: forSomeone ? null : who.id,
      name: forSomeone ? (body.name?.trim() || null) : who.name,
      // The team picks whose stay it is; a guest's own request finds their stay when the page shows it
      stayId: forSomeone ? stayId : null,
    })
    return NextResponse.json({ request: created }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not save it.' }, { status: 500 })
  }
}
