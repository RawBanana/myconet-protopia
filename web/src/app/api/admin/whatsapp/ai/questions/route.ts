import { NextRequest, NextResponse } from 'next/server'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'
import { WhatsAppError } from '@/modules/whatsapp/api'
import { answerQuestion, readQuestions, setQuestionStatus } from '@/modules/whatsapp/ai/store'

/**
 * GET /api/admin/whatsapp/ai/questions?show=open|all: the questions people asked the WhatsApp AI, and how many are open.
 * POST { id, do: 'answer', answer, send, teach, client_ref } | { id, do: 'dismiss' | 'reopen' } (admins only).
 */
export async function GET(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const show = req.nextUrl.searchParams.get('show') === 'all' ? 'all' : 'open'
  try {
    return NextResponse.json(await readQuestions(gate.db, show), { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the questions.' }, { status: 503, headers: noStore })
  }
}

export async function POST(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const b = await req.json().catch(() => ({})) as { id?: string; do?: string; answer?: string; send?: boolean; teach?: boolean; client_ref?: string }
  const id = String(b.id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'No question.' }, { status: 400 })
  try {
    if (b.do === 'answer') {
      const ref = /^[0-9a-f-]{36}$/i.test(b.client_ref ?? '') ? b.client_ref! : crypto.randomUUID()
      await answerQuestion(gate.db, id, String(b.answer ?? ''), { send: b.send === true, teach: b.teach === true, clientRef: ref }, gate.id)
    } else if (b.do === 'dismiss' || b.do === 'reopen') {
      await setQuestionStatus(gate.db, id, b.do === 'dismiss' ? 'dismissed' : 'open')
    } else {
      return NextResponse.json({ error: 'Bad request.' }, { status: 400 })
    }
    return NextResponse.json({ ok: true }, { headers: noStore })
  } catch (e) {
    const status = e instanceof WhatsAppError ? e.status : 400
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Not saved.' }, { status, headers: noStore })
  }
}
