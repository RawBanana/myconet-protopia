import { NextRequest, NextResponse } from 'next/server'
import { laundryApi, noStore } from '@/modules/laundry/gate'
import { billToStay, collect, getRequest, linkStay, markReturned, notifyReady, readSettings, setStatus, unbill, weigh } from '@/modules/laundry/store'

/**
 * PATCH /api/admin/laundry/<id> (the team that runs laundry: admins and the hosting circle's leads), one action:
 *   { action: 'collect' } · { action: 'uncollect' }: at the laundry, or back to waiting to be collected
 *   { action: 'weigh', weight_kg, notify }: the weight and price; with notify, "on its way" is queued for the room
 *   { action: 'notify' }: queue "on its way" again
 *   { action: 'returned' } · { action: 'unreturned' }: the bag is back in the room
 *   { action: 'paid', note? } · { action: 'unpaid' }
 *   { action: 'bill', stay_id } · { action: 'unbill' }: onto the guest's stay bill (a stay charge), or off it again
 *   { action: 'link', stay_id | null }: whose stay it is
 *   { action: 'cancel' } · { action: 'reopen' }
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const who = await laundryApi({ team: true })
  if (who instanceof NextResponse) return who
  const { id } = await params
  const b = await req.json().catch(() => ({})) as { action?: string; weight_kg?: number | string; notify?: boolean; note?: string; stay_id?: string | null }
  const stayId = typeof b.stay_id === 'string' && /^[0-9a-f-]{36}$/i.test(b.stay_id) ? b.stay_id : null
  try {
    const current = await getRequest(who.db, id)
    if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    let r = current
    switch (b.action) {
      case 'collect': {
        const [done] = await collect(who.db, [id], who.id)
        if (!done) throw new Error('Only laundry waiting to be collected can be collected.')
        r = done
        break
      }
      case 'uncollect': r = await setStatus(who.db, id, 'requested', who.id); break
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
      case 'returned': r = await markReturned(who.db, id, who.id, true); break
      case 'unreturned': r = await markReturned(who.db, id, who.id, false); break
      case 'paid': r = await setStatus(who.db, id, 'paid', who.id, b.note); break
      case 'unpaid': r = await setStatus(who.db, id, 'owed', who.id); break
      case 'bill': {
        const target = stayId ?? current.stay_id
        if (!target) throw new Error('Choose whose stay bill it goes on.')
        r = await billToStay(who.db, current, target, who.id)
        break
      }
      case 'unbill': r = await unbill(who.db, current, who.id); break
      case 'link': r = await linkStay(who.db, id, stayId, who.id); break
      case 'cancel': r = await setStatus(who.db, id, 'cancelled', who.id); break
      case 'reopen': r = await setStatus(who.db, id, current.weight_kg === null ? 'requested' : 'owed', who.id); break
      default: return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
    }
    return NextResponse.json({ request: r }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not change it.' }, { status: 400 })
  }
}
