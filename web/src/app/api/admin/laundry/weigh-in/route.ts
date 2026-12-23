import { NextRequest, NextResponse } from 'next/server'
import { laundryApi, noStore } from '@/modules/laundry/gate'
import { createRequest, notifyReady, openRequestFor, readSettings, weigh } from '@/modules/laundry/store'

/**
 * POST /api/admin/laundry/weigh-in { room, weight_kg, bags?, notify }: what the laundry person sends on WhatsApp, typed
 * here (the team that runs laundry). Weighs the room's oldest open request, or logs one when there's none, and with
 * notify queues "on its way" for the room.
 */
export async function POST(req: NextRequest) {
  const who = await laundryApi({ team: true })
  if (who instanceof NextResponse) return who
  const b = await req.json().catch(() => ({})) as { room?: string; weight_kg?: number | string; bags?: number; notify?: boolean }
  const room = String(b.room ?? '').trim().slice(0, 80)
  const kg = Number(String(b.weight_kg ?? '').replace(',', '.'))
  if (!room) return NextResponse.json({ error: 'Which room?' }, { status: 400 })
  if (!(kg > 0) || kg > 100) return NextResponse.json({ error: 'The weight should be between 0 and 100 kg.' }, { status: 400 })
  try {
    const s = await readSettings(who.db)
    const open = await openRequestFor(who.db, room)
    const target = open ?? await createRequest(who.db, { room, source: 'staff', currency: s.currency, by: who.id, bags: b.bags })
    let r = await weigh(who.db, target.id, kg, s, { by: who.id })
    if (b.notify) r = await notifyReady(who.db, r, s, `laundry-ready-${r.id}-${Date.now()}`)
    return NextResponse.json({ request: r, logged: !open }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not record it.' }, { status: 400 })
  }
}
