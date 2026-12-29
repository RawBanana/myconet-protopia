import { after, NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import { chatError, tellDevices } from '@/modules/chat/server'

/** Posts a message as the person signed in (the database checks the topic is theirs), then tells phones once it's saved */
export async function POST(req: NextRequest) {
  if (!moduleOn('chat')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  const b = await req.json().catch(() => null) as { topic?: string; body?: string; ref?: string; reply?: number | null; mentions?: string[]; gif?: unknown } | null
  if (!b?.topic || !b.ref || typeof b.body !== 'string') return NextResponse.json({ error: 'Write something first.' }, { status: 400 })
  const { data, error } = await (supabase as unknown as SupabaseClient).rpc('chat_post', {
    p_topic: b.topic, p_body: b.body, p_ref: b.ref, p_reply: b.reply ?? null, p_mentions: Array.isArray(b.mentions) ? b.mentions : [],
    // Left out without one, so a plain message also goes through before the database knows GIFs
    ...(b.gif && typeof b.gif === 'object' ? { p_gif: b.gif } : {}),
  })
  if (error) return NextResponse.json({ error: chatError(error) }, { status: error.code === '42501' ? 403 : 400 })
  after(async () => {
    try { await tellDevices((data as { id: number }).id) } catch (e) { console.error('[chat] notifications:', e instanceof Error ? e.message : e) }
  })
  return NextResponse.json({ message: data }, { headers: { 'Cache-Control': 'no-store' } })
}
