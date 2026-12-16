import { NextRequest, NextResponse } from 'next/server'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'
import { readConversation, setConversationStatus } from '@/modules/whatsapp/ai/store'

/**
 * GET /api/admin/whatsapp/ai/conversation?phone=…: where this number is in the AI's funnel, and what the AI did.
 * POST { phone, to: 'ai' | 'handed_off' }: hand the number back to the AI, or stop the AI for it (admins only).
 */
export async function GET(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const phone = (req.nextUrl.searchParams.get('phone') ?? '').replace(/\D/g, '')
  if (phone.length < 6) return NextResponse.json({ error: 'No number.' }, { status: 400 })
  try {
    return NextResponse.json(await readConversation(gate.db, phone), { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the conversation.' }, { status: 503, headers: noStore })
  }
}

export async function POST(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const body = await req.json().catch(() => ({})) as { phone?: string; to?: string }
  const phone = (body.phone ?? '').replace(/\D/g, '')
  if (phone.length < 6 || (body.to !== 'ai' && body.to !== 'handed_off')) return NextResponse.json({ error: 'Bad request.' }, { status: 400 })
  try {
    await setConversationStatus(gate.db, phone, body.to, gate.id)
    return NextResponse.json(await readConversation(gate.db, phone), { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Not saved.' }, { status: 503, headers: noStore })
  }
}
