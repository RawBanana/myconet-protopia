import { NextRequest, NextResponse } from 'next/server'
import { sameSecret } from '@/core/lib/secret'
import { createServiceClient } from '@/core/lib/supabase/service'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { look, wiseOn } from '@/modules/m20-stays/wise/server'

/** Wise's hourly look, called by the Worker's Cron Trigger (web/worker.ts) with the same key as Stays' jobs. Off until Wise is connected */
export async function POST(req: NextRequest) {
  if (!sameSecret(req.headers.get('x-stays-key'), process.env.STAYS_DAILY_SECRET)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  if (!STAYS_ON || !wiseOn()) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(await look(createServiceClient()))
}
