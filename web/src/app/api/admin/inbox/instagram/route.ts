import { NextRequest, NextResponse } from 'next/server'
import { inboxAdmin } from '@/modules/inbox/gate'
import { InstagramError, sendDm } from '@/modules/inbox/instagram'

/**
 * POST /api/admin/inbox/instagram { to, text, client_ref }: sends an Instagram DM from the community's account (admins
 * only), inside the 24 hours after the person's last message. One client_ref (uuid) per message, so a retry sends once.
 */
export async function POST(req: NextRequest) {
  const gate = await inboxAdmin()
  if (gate instanceof NextResponse) return gate
  const body = await req.json().catch(() => ({})) as { to?: string; text?: string; client_ref?: string }
  try {
    const ref = /^[0-9a-f-]{36}$/i.test(body.client_ref ?? '') ? body.client_ref! : crypto.randomUUID()
    const sent = await sendDm(gate.db, gate.id, { to: String(body.to ?? ''), text: String(body.text ?? ''), clientRef: ref })
    return NextResponse.json(sent, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    const status = e instanceof InstagramError ? e.status : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not send the message.' }, { status })
  }
}
