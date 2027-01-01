import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/core/lib/supabase/service'
import { staysTeamApi } from '@/modules/m20-stays/admin/api-auth'
import { look, settle, wiseOn } from '@/modules/m20-stays/wise/server'

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/**
 * "Who is this from?" on the Money page, admins only. { action: 'match', id, stay, counts?, remember? } puts a payment on a stay and counts
 * it; { action: 'aside', id, remember? }: not a guest's; { action: 'undo', id } takes either back; { action: 'look' } reads the account now
 */
export async function POST(req: NextRequest) {
  const gate = await staysTeamApi({ admin: true })
  if (gate instanceof NextResponse) return gate
  const b = await req.json().catch(() => ({})) as { action?: string; id?: string; stay?: string; counts?: unknown; remember?: unknown }
  const service = createServiceClient(), db = service as unknown as SupabaseClient, wrong = (error: string, status = 400) => NextResponse.json({ error }, { status })
  try {
    if (b.action === 'look') return wiseOn() ? NextResponse.json(await look(service)) : wrong('Wise isn’t connected yet.')
    if (!b.id || !ID.test(b.id)) return wrong('Which payment?')
    if (b.action === 'match') {
      if (!b.stay || !ID.test(b.stay)) return wrong('Whose is it?')
      const { data: row } = await service.from('stay_incoming_payments').select('id, amount, currency, sender').eq('id', b.id).maybeSingle()
      if (!row) return wrong('That payment isn’t here any more.')
      const counts = Number(b.counts)
      const s = await settle(service, row, b.stay, 'hand', true, gate.userId, counts > 0 && counts < 1e7 ? counts : null, b.remember === true)
      return NextResponse.json({ ok: true, ...s })
    }
    if (b.action === 'aside' || b.action === 'undo') {
      const { error } = await db.rpc(b.action === 'aside' ? 'wise_aside' : 'wise_undo', { p_id: b.id, p_by: gate.userId, ...(b.action === 'aside' ? { p_remember: b.remember === true } : {}) })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return NextResponse.json({ ok: true })
    }
    return wrong('Unknown action.')
  } catch (e) {
    if ((e as { code?: string }).code === 'P0001') return wrong((e as Error).message)
    console.error('wise action', b.action, e)
    return wrong('That didn’t work. Try again in a minute.', 500)
  }
}
