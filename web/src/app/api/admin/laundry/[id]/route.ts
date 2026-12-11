import { NextRequest, NextResponse } from 'next/server'
import { laundryApi, noStore } from '@/modules/laundry/gate'
import { getRequest, notifyReady, readSettings, setStatus, weigh } from '@/modules/laundry/store'

/**
 * PATCH /api/admin/laundry/<id> (admins), one action:
 *   { action: 'weigh', weight_kg, notify }: the weight and price; with notify, "on its way" goes to the room on WhatsApp
 *   { action: 'notify' }: send "on its way" again
 *   { action: 'paid', note? } · { action: 'unpaid' } · { action: 'cancel' } · { action: 'reopen' }
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const who = await laundryApi({ admin: true })
  if (who instanceof NextResponse) return who
  const { id } = await params
  const b = await req.json().catch(() => ({})) as { action?: string; weight_kg?: number | string; notify?: boolean; note?: string }
  try {
    const current = await getRequest(who.db, id)
    if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    let r = current
    switch (b.action) {
      case 'weigh': {
        const kg = Number(String(b.weight_kg ?? '').replace(',', '.'))
        const s = await readSettings(who.db)
        r = await weigh(who.db, id, kg, s, { by: who.id })
        if (b.notify) r = await notifyReady(who.db, r, s, `laundry-ready-${id}-${Date.now()}`)
        break
      }
      case 'notify':
        r = await notifyReady(who.db, current, await readSettings(who.db), `laundry-ready-${id}-${Date.now()}`)
        break
      case 'paid': r = await setStatus(who.db, id, 'paid', who.id, b.note); break
      case 'unpaid': r = await setStatus(who.db, id, 'owed', who.id); break
      case 'cancel': r = await setStatus(who.db, id, 'cancelled', who.id); break
      case 'reopen': r = await setStatus(who.db, id, current.weight_kg === null ? 'requested' : 'owed', who.id); break
      default: return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
    }
    return NextResponse.json({ request: r }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not change it.' }, { status: 400 })
  }
}
