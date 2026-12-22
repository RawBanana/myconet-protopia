import { NextRequest, NextResponse } from 'next/server'
import { inboxAdmin } from '@/modules/inbox/gate'
import { EmailError, sendReply } from '@/modules/inbox/email'

/**
 * POST /api/admin/inbox/email { to, text, client_ref, subject? }: sends a real email from the community's address
 * (admins only). Without a subject it answers that person's newest email in the same thread. The page makes one
 * client_ref (uuid) per email, so a retry never sends twice.
 */
export async function POST(req: NextRequest) {
  const gate = await inboxAdmin()
  if (gate instanceof NextResponse) return gate
  const body = await req.json().catch(() => ({})) as { to?: string; text?: string; subject?: string; client_ref?: string }
  try {
    const ref = /^[0-9a-f-]{36}$/i.test(body.client_ref ?? '') ? body.client_ref! : crypto.randomUUID()
    const sent = await sendReply(gate.db, gate.id, { to: String(body.to ?? ''), text: String(body.text ?? ''), subject: body.subject ?? null, clientRef: ref })
    return NextResponse.json(sent, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    const status = e instanceof EmailError ? e.status : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not send the email.' }, { status })
  }
}
