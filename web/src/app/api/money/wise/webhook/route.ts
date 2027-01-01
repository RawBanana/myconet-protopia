import { after, NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { wiseToken } from '@/modules/m20-stays/wise/api'
import { readEvent, signedByWise } from '@/modules/m20-stays/wise/parse'
import { decide, heard, keep, look, ourProfiles, refPrefix, wiseOn } from '@/modules/m20-stays/wise/server'

/**
 * Wise says that money came in. Signed by Wise (X-Signature-SHA256), and about our own account: anyone with a Wise account can have
 * Wise send its notices here, so the signature alone isn't enough. Kept before we answer (Wise waits five seconds and otherwise tries
 * again for two weeks); matched after. A test notice only gets its answer.
 */
export async function POST(req: NextRequest) {
  const body = await req.text()
  if (!STAYS_ON) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (body.length > 50_000 || !await signedByWise(body, req.headers.get('x-signature-sha256'), process.env.WISE_WEBHOOK_KEY || undefined)) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  if (req.headers.get('x-test-notification') === 'true') return NextResponse.json({ ok: true })
  // Not connected yet: Wise keeps it and tries again
  if (!wiseOn()) return NextResponse.json({ error: 'Not connected yet' }, { status: 503 })
  let event: ReturnType<typeof readEvent>
  try { event = readEvent(JSON.parse(body)) } catch { return NextResponse.json({ error: 'Not JSON' }, { status: 400 }) }
  const { profile, fact } = event
  try {
    const service = createServiceClient()
    if (profile === null || !(await ourProfiles(service)).includes(profile)) return NextResponse.json({ ok: true, ignored: true })
    await heard(service)
    const row = fact ? await keep(service, fact) : null
    if (row) after(async () => {
      try {
        await decide(service, row, await refPrefix(service), fact!.returned)
        // The notice has no message from the payer, and sometimes no name: the account may
        if (wiseToken() && !fact!.returned && !(row.sender && row.reference)) await look(service)
      } catch (e) { console.error('wise webhook, after', e) }
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('wise webhook', e)
    return NextResponse.json({ error: 'Could not save it.' }, { status: 500 })
  }
}
