import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { NOT_COVERED, assistantPrompt, blueprintText, sourcesText, type LibraryDoc } from '@/modules/assistant/lib/context'
import { listPages } from '@/modules/playbook/store'
import { moduleOn } from '@/core/lib/modules'
import { brainSources, brainViewer } from '@/modules/assistant/lib/brain'

// Portal assistant: answers from the community's Blueprint and documents (MiniMax, streamed).
// Visitors get FREE_QUESTIONS before signing in; signed-in people a daily cap.
const FREE_QUESTIONS = 2
const DAILY_CAP = 200
const MAX_TURNS = 8
const MAX_MESSAGE_CHARS = 2000

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.MINIMAX_API_KEY
  if (!apiKey) return NextResponse.json({ error: 'The assistant is not set up yet (no AI key).' }, { status: 500 })

  let body: { messages?: unknown }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m): m is { role: 'user' | 'assistant'; content: string } =>
      !!m && typeof m === 'object' && ['user', 'assistant'].includes((m as { role: string }).role) && typeof (m as { content: unknown }).content === 'string')
    .slice(-MAX_TURNS)
    .map(m => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }))
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return NextResponse.json({ error: 'Ask a question.' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  // Count this question: visitors per hashed IP (30 days), people per account (24 h)
  const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  const key = user ? `user:${user.id}` : `anon:${await sha256(`${COMMUNITY_NAME}|${ip}`)}`
  // Counting and logging are the server's own calls: nobody can reach those functions from a browser
  let admin: ReturnType<typeof createServiceClient>
  try { admin = createServiceClient() } catch { return NextResponse.json({ error: 'The assistant is not available right now.' }, { status: 503 }) }
  const { data: count, error: countErr } = await admin.rpc('assistant_count_question', { p_key: key, p_window_hours: user ? 24 : 720 })
  if (countErr) return NextResponse.json({ error: 'The assistant is not available right now.' }, { status: 503 })
  if (!user && (count as number) > FREE_QUESTIONS) {
    return NextResponse.json({ error: `Sign in to keep asking — visitors get ${FREE_QUESTIONS} questions.`, needLogin: true }, { status: 401 })
  }
  if (user && (count as number) > DAILY_CAP) {
    return NextResponse.json({ error: "You've reached today's question limit. Try again tomorrow." }, { status: 429 })
  }
  const remaining = user ? null : Math.max(0, FREE_QUESTIONS - (count as number))

  // RLS returns only what this person may see: leads also get sensitive documents
  const [{ data: bp }, { data: docs }, playbook] = await Promise.all([
    supabase.from('blueprints').select('answers').eq('is_community', true).maybeSingle(),
    supabase.from('community_documents').select('title, visibility, content').order('created_at'),
    // The Playbook's pages, also only the ones this person may read; the assistant answers without them if they can't be read
    moduleOn('playbook') ? listPages(supabase as unknown as SupabaseClient).catch(() => []) : [],
  ])
  const library: LibraryDoc[] = [
    ...playbook.map(p => ({ title: `Playbook · ${p.title}`, visibility: p.audience === 'team' ? 'leads' as const : 'everyone' as const, content: p.body })),
    ...(docs ?? []) as LibraryDoc[],
  ]
  const conversation = messages.map(m => m.content).join('\n')
  // The second brain (v4.74.0), only what this person may read; the documents get the room that's left
  const brain = user ? await brainSources(conversation, await brainViewer(supabase, user.id), { budget: 90_000, maxFetch: 10, perNote: 15_000 }) : ''
  const sources = [sourcesText(blueprintText((bp?.answers ?? null) as Record<string, unknown> | null), library, conversation, 300_000 - brain.length), brain].filter(Boolean).join('\n\n')

  const upstream = await fetch('https://api.minimax.io/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      // The fast model with light reasoning: answers start in a second or two
      model: 'MiniMax-M3.1-Flash',
      reasoning_effort: 'low',
      stream: true,
      messages: [{ role: 'system', content: assistantPrompt(COMMUNITY_NAME, sources) }, ...messages],
      max_completion_tokens: 2000,
      temperature: 0.3,
    }),
  }).catch(() => null)
  if (!upstream?.ok || !upstream.body) {
    return NextResponse.json({ error: 'The assistant is busy. Try again in a moment.' }, { status: 502 })
  }

  // MiniMax sends server-sent events; pass on just the answer text. The last few characters
  // are held back so the NOT_COVERED marker can be removed even when split across chunks.
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  const HOLD = NOT_COVERED.length
  let buffer = ''
  let inThink = false
  let held = ''
  let full = ''
  const question = messages[messages.length - 1].content
  const stream = upstream.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const data = line.startsWith('data:') ? line.slice(5).trim() : ''
        if (!data || data === '[DONE]') continue
        try {
          let text: string = JSON.parse(data).choices?.[0]?.delta?.content ?? ''
          // Some models put their reasoning inline in <think> tags: drop it, even across chunks
          let out = ''
          while (text) {
            const i = text.indexOf(inThink ? '</think>' : '<think>')
            if (i < 0) { if (!inThink) out += text; break }
            if (!inThink) out += text.slice(0, i)
            text = text.slice(i + (inThink ? 8 : 7))
            inThink = !inThink
          }
          full += out
          held += out
          // Release everything except the tail, and never past a "[[" that could start the marker
          let cut = held.length - HOLD
          const mark = held.indexOf('[[')
          if (mark >= 0 && mark < cut) cut = mark
          if (cut > 0) {
            controller.enqueue(encoder.encode(held.slice(0, cut)))
            held = held.slice(cut)
          }
        } catch { /* partial or keep-alive line */ }
      }
    },
    async flush(controller) {
      const rest = held.split(NOT_COVERED).join('').trimEnd()
      if (rest) controller.enqueue(encoder.encode(rest))
      // Log the question for admins (Admin › Questions); a failed log never affects the answer
      const answered = !full.includes(NOT_COVERED)
      await admin.rpc('assistant_log_question', { p_question: question, p_answer: full.replace(NOT_COVERED, '').trim(), p_answered: answered, p_user_id: user?.id ?? null })
        .then(() => undefined, () => undefined)
    },
  }))

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(remaining != null ? { 'X-Assistant-Remaining': String(remaining) } : {}),
    },
  })
}
