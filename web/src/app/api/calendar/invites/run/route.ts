import { NextRequest, NextResponse } from 'next/server'
import { sameSecret } from '@/core/lib/secret'
import { runInvites } from '@/modules/m14-events/lib/invites'

/** Calendar invites' hourly run, called by the Worker's Cron Trigger (web/worker.ts) with the same key as Stays' jobs */
export async function POST(req: NextRequest) {
  if (!sameSecret(req.headers.get('x-stays-key'), process.env.STAYS_DAILY_SECRET)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  return NextResponse.json(await runInvites())
}
