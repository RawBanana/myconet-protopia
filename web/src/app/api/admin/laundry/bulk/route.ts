import { NextRequest, NextResponse } from 'next/server'
import { laundryApi, noStore } from '@/modules/laundry/gate'
import { collect, getRequest, notifyReady, readSettings, setStatus, type LaundryRequest } from '@/modules/laundry/store'

/**
 * POST /api/admin/laundry/bulk { ids, action }: one step for many bags at once (the team that runs laundry).
 *   collect: every one still waiting is now at the laundry · paid: every owed one is paid (note optional) ·
 *   notify: queue "on its way" for every owed one not told yet
 * Answers the changed requests and, per id that didn't change, why.
 */
export async function POST(req: NextRequest) {
  const who = await laundryApi({ team: true })
  if (who instanceof NextResponse) return who
  const b = await req.json().catch(() => ({})) as { ids?: unknown; action?: string; note?: string }
  const ids = (Array.isArray(b.ids) ? b.ids : []).filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 100)
  if (!ids.length) return NextResponse.json({ error: 'Choose some laundry first.' }, { status: 400 })
  const changed: LaundryRequest[] = []
  const skipped: Record<string, string> = {}
  try {
    if (b.action === 'collect') {
      changed.push(...await collect(who.db, ids, who.id))
    } else if (b.action === 'paid' || b.action === 'notify') {
      const s = b.action === 'notify' ? await readSettings(who.db) : null
      for (const id of ids) {
        try {
          const r = await getRequest(who.db, id)
          if (!r || r.status !== 'owed') { skipped[id] = 'not owed'; continue }
          if (b.action === 'paid') changed.push(await setStatus(who.db, id, 'paid', who.id, b.note))
          else if (!r.notified_at) changed.push(await notifyReady(who.db, r, s!, `laundry-ready-${id}-${Date.now()}`))
        } catch (e) { skipped[id] = e instanceof Error ? e.message : 'failed' }
      }
    } else return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
    return NextResponse.json({ requests: changed, skipped }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not change them.' }, { status: 500 })
  }
}
