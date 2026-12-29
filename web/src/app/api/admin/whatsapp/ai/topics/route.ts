import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'
import { answerTopics, dismissTopics, groupQuestions, matchSpoken, needsAnswer, readTopics, splitQuestion, undoTopics, type AnswerInput } from '@/modules/whatsapp/ai/topics-server'

/**
 * Guests' open questions as topics (admins only).
 * GET: { topics, loose, ai }
 * POST { do }:
 *   group                    puts the new ones with the ones that ask the same
 *   spoken { text }          matches what was said to the topics; saves nothing; returns { answers }
 *   answer { items }         saves [{ id, answer, send? }] and teaches the assistant; sends only to who `send` names
 *   dismiss | undo { ids }   off the list; back as it was
 *   need { id }              set aside, but it does need an answer
 *   split { id }             this question isn't the same as the others
 */
export async function GET() {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  try { return NextResponse.json(await readTopics(gate.db), { headers: noStore }) }
  catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the questions.' }, { status: 503, headers: noStore }) }
}

export async function POST(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  const id = String(b.id ?? '')
  const ids = Array.isArray(b.ids) ? b.ids.map(String) : []
  try {
    let out: object = { ok: true }
    if (b.do === 'group') await groupQuestions(gate.db, await createClient() as unknown as SupabaseClient)
    else if (b.do === 'spoken') out = { answers: await matchSpoken(gate.db, String(b.text ?? '').slice(0, 6000)) }
    else if (b.do === 'answer') out = await answerTopics(gate.db, cleanItems(b.items), gate.id)
    else if (b.do === 'dismiss') out = { ids: await dismissTopics(gate.db, ids) }
    else if (b.do === 'undo') await undoTopics(gate.db, ids, gate.id)
    else if (b.do === 'need') await needsAnswer(gate.db, id)
    else if (b.do === 'split') await splitQuestion(gate.db, id)
    else return NextResponse.json({ error: 'Bad request.' }, { status: 400 })
    return NextResponse.json(out, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Not saved.' }, { status: 400, headers: noStore })
  }
}

const cleanItems = (raw: unknown): AnswerInput[] => (Array.isArray(raw) ? raw as Record<string, unknown>[] : []).map(i => ({
  id: String(i?.id ?? ''), answer: String(i?.answer ?? ''),
  send: (Array.isArray(i?.send) ? i.send as Record<string, unknown>[] : []).map(s => ({ phone: String(s?.phone ?? ''), ref: String(s?.ref ?? '') })),
}))
