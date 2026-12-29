import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/core/lib/supabase/service'
import { teamUser } from '@/modules/year/gate'
import { aiReady, saveSorted, sortNote } from '@/modules/brain/ai'
import { fromLine } from '@/modules/brain/intake'

// Tell the brain: { text } (with { file } when it came from one, and { quiet } to remember only) or { id } (a note that wasn't sorted yet). The words are saved first, as the person, so
// nothing is lost when the AI can't answer; then they're taken apart into notes and proposals.
export async function POST(req: NextRequest) {
  const who = await teamUser()
  if (who === 'signed-out') return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  if (who === 'not-team') return NextResponse.json({ error: 'Only the team can tell the brain things.' }, { status: 403 })
  const { text, id, file, quiet } = await req.json().catch(() => ({})) as { text?: unknown; id?: unknown; file?: unknown; quiet?: unknown }

  let note: { id: string; body: string; sorted_at: string | null } | null = null
  if (typeof id === 'string') {
    note = (await who.db.from('brain_notes').select('id, body, sorted_at').eq('id', id).eq('kind', 'told').maybeSingle()).data
    if (!note) return NextResponse.json({ error: 'That note is gone.' }, { status: 404 })
    if (note.sorted_at) return NextResponse.json({ sorted: true, notes: 0, proposals: 0 })
  } else {
    const words = typeof text === 'string' ? text.trim() : ''
    const body = words && typeof file === 'string' && file.trim() ? `${fromLine(file)}\n\n${words}` : words
    if (!body) return NextResponse.json({ error: 'Write something first.' }, { status: 400 })
    if (body.length > 12_000) return NextResponse.json({ error: 'That’s too long. Send it in parts of up to 12,000 characters.' }, { status: 400 })
    // The same file again (a folder of notes added twice): nothing new
    if (body !== words) {
      const { data: had } = await who.db.from('brain_notes').select('body').eq('kind', 'told').like('body', `${fromLine(file as string).replace(/[\\%_]/g, '\\$&')}%`).limit(20)
      if (had?.some(n => n.body === body)) return NextResponse.json({ sorted: true, notes: 0, proposals: 0 })
    }
    const { data, error } = await who.db.from('brain_notes').insert({ body, kind: 'told', source: 'person', created_by: who.id }).select('id, body, sorted_at').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 400 })
    note = data
  }
  if (!aiReady()) return NextResponse.json({ sorted: false })
  try {
    const s = await sortNote(who.db, note!.body)
    // A whole folder of notes is there to remember, not to ask about
    if (quiet === true) s.proposals = []
    const admin = createServiceClient() as unknown as SupabaseClient
    // Claimed before saving, so two runs never sort the same note twice
    const { data: mine } = await admin.from('brain_notes').update({ sorted_at: new Date().toISOString() }).eq('id', note!.id).is('sorted_at', null).select('id')
    if (!mine?.length) return NextResponse.json({ sorted: true, notes: 0, proposals: 0 })
    await saveSorted(admin, s, { parent: note!.id, source: 'person', by: who.id, signal: 'talk' })
    return NextResponse.json({ sorted: true, notes: s.notes.length, proposals: s.proposals.length })
  } catch (e) {
    console.error('[brain] not sorted:', (e as Error).message)
    return NextResponse.json({ sorted: false })
  }
}
