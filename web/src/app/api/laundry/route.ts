import { NextRequest, NextResponse } from 'next/server'
import { laundryApi, noStore } from '@/modules/laundry/gate'
import { createRequest, listRequests, readSettings } from '@/modules/laundry/store'
import { phoneDigits } from '@/modules/laundry/parse'

/**
 * GET /api/laundry: the signed-in person's laundry requests (an admin gets every room's), the price and the payment link.
 * POST /api/laundry { room, phone?, note?, for_someone? }: "I have laundry". An admin with for_someone logs it for a room
 * without tying it to their own account.
 */
export async function GET() {
  const who = await laundryApi()
  if (who instanceof NextResponse) return who
  try {
    const [requests, s] = await Promise.all([
      listRequests(who.db, who.admin ? {} : { profileId: who.id }),
      readSettings(who.db),
    ])
    return NextResponse.json({
      requests,
      settings: who.admin ? s : { price_per_kg: s.price_per_kg, currency: s.currency, payment_link: s.payment_link },
    }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the laundry.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const who = await laundryApi()
  if (who instanceof NextResponse) return who
  const body = await req.json().catch(() => ({})) as { room?: string; phone?: string; note?: string; for_someone?: boolean }
  const room = String(body.room ?? '').trim()
  if (!room) return NextResponse.json({ error: 'Which room is it for?' }, { status: 400 })
  if (room.length > 80) return NextResponse.json({ error: 'The room name is too long.' }, { status: 400 })
  const phone = phoneDigits(body.phone)
  if (body.phone && !/^\d{6,20}$/.test(phone)) return NextResponse.json({ error: 'That WhatsApp number doesn’t look right (country code and number).' }, { status: 400 })
  const forSomeone = !!body.for_someone && who.admin
  try {
    const s = await readSettings(who.db)
    const created = await createRequest(who.db, {
      room, phone, note: body.note, currency: s.currency, by: who.id,
      source: forSomeone ? 'admin' : 'portal',
      profileId: forSomeone ? null : who.id,
      name: forSomeone ? null : who.name,
    })
    return NextResponse.json({ request: created }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not save it.' }, { status: 500 })
  }
}
