import type { SupabaseClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { sameSecret } from '@/core/lib/secret'
import { createServiceClient } from '@/core/lib/supabase/service'
import { staysTeamApi } from '@/modules/m20-stays/admin/api-auth'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { loadMatching, runMatching } from '@/modules/m20-stays/lib/match-server'

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i

/**
 * Look at the rooms again (lib/match-server.ts). Two callers: the database's job when a booking changed
 * (private.room_match_poke, the meeting agent's key), and an admin on Bookings, for everyone or for one stay with the
 * kind of room it should have. An admin gets back what the page shows.
 */
export async function POST(req: NextRequest) {
  const key = req.headers.get('x-sweep-key'), secret = process.env.MEETINGS_SWEEP_SECRET
  if (key) {
    if (!STAYS_ON || !secret || !sameSecret(key, secret)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    try {
      return NextResponse.json(await runMatching(createServiceClient() as unknown as SupabaseClient))
    } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }) }
  }
  const who = await staysTeamApi({ admin: true })
  if (who instanceof NextResponse) return who
  const body = await req.json().catch(() => ({})) as { stay?: unknown; want?: unknown }
  const stay = typeof body.stay === 'string' && UUID.test(body.stay) ? body.stay : undefined
  const db = createServiceClient() as unknown as SupabaseClient
  try {
    if (stay) {
      const { error } = await db.from('room_asks').upsert({ stay_id: stay, want: typeof body.want === 'string' ? body.want.slice(0, 60) : null, by: who.userId, created_at: new Date().toISOString() })
      if (error) throw new Error(error.message)
    }
    const report = await runMatching(db, stay)
    return NextResponse.json({ ...report, view: await loadMatching(who.mine as unknown as SupabaseClient) })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }) }
}
