import { NextRequest, NextResponse } from 'next/server'
import { sameSecret } from '@/core/lib/secret'
import { createServiceClient } from '@/core/lib/supabase/service'
import { runInvites } from '@/modules/m14-events/lib/invites'
import { beat } from '@/modules/ties/beat'

/** Calendar invites' hourly run, called by the Worker's Cron Trigger (web/worker.ts) with the same key as Stays' jobs */
export async function POST(req: NextRequest) {
  if (!sameSecret(req.headers.get('x-stays-key'), process.env.STAYS_DAILY_SECRET)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const done = await runInvites()
  await beat(createServiceClient(), 'portal-invites', 3, done.failed ? `${done.failed} not sent` : undefined)
  return NextResponse.json(done)
}
