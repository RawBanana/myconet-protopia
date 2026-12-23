import { NextResponse, type NextRequest } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { cleanSettings } from '@/modules/gaps/store'

const noStore = { 'Cache-Control': 'no-store' }
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore })

/**
 * POST /api/data-gaps { action, … }, with the caller's own session (the database decides who may):
 *   answer { id, text }                      fill a gap in; returns { status }: 'answered', or 'check' when it couldn't be read
 *   skip | reopen | undo { id }              we don't need it; put it back; take a saved answer out again
 *   ask { id, user_id? }                     send the question on WhatsApp now, to this person or whoever is most likely to know
 *   capture { id, what }                     something said on WhatsApp: undo it, or mark it 'sorted' or 'drop' (admins)
 *   settings { settings }                    admins
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('Sign in first.', 401)
  const db = supabase as unknown as SupabaseClient
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  const id = typeof b.id === 'string' ? b.id : null

  if (b.action === 'settings') {
    let change
    try { change = cleanSettings(b.settings) } catch (e) { return fail(e instanceof Error ? e.message : 'Check the settings.', 400) }
    if (!Object.keys(change).length) return fail('Nothing to change.', 400)
    const { data, error } = await db.from('data_gap_settings').update(change).eq('id', true).select('id')
    if (error) return fail(error.code === '23514' ? 'The last time must be after the first.' : error.message, 400)
    if (!data?.length) return fail('Only admins change this.', 403)
    return NextResponse.json({ ok: true }, { headers: noStore })
  }
  if (!id) return fail('Which one?', 400)
  if (b.action === 'capture') {
    const { error } = await db.rpc('whatsapp_capture_act', { p_id: id, p_action: String(b.what ?? '') })
    return error ? fail(error.message, error.code === '42501' ? 403 : 400) : NextResponse.json({ ok: true }, { headers: noStore })
  }
  if (b.action === 'answer') {
    const { data, error } = await db.rpc('data_gap_answer', { p_id: id, p_text: String(b.text ?? '').slice(0, 1000) })
    return error ? fail(error.message, error.code === '42501' ? 403 : 400) : NextResponse.json({ status: data }, { headers: noStore })
  }
  if (b.action === 'skip' || b.action === 'reopen' || b.action === 'undo' || b.action === 'ask') {
    const { error } = await db.rpc('data_gap_act', { p_id: id, p_action: b.action, p_user: typeof b.user_id === 'string' && b.user_id ? b.user_id : null })
    return error ? fail(error.message, error.code === '42501' ? 403 : 400) : NextResponse.json({ ok: true }, { headers: noStore })
  }
  return fail('Unknown action.', 400)
}
