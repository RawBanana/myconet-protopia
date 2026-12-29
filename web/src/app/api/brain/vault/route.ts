import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/core/lib/supabase/service'
import { fetchNote, list } from '@/modules/assistant/lib/brain'
import { secondBrainOn } from '@/modules/m18-meetings/lib/second-brain'
import { teamUser, type TeamUser } from '@/modules/year/gate'
import { aiReady, saveSorted, sortNote } from '@/modules/brain/ai'
import { forTeam, MAX_PARTS, parts, portalWrote, VAULT, vaultLine } from '@/modules/brain/intake'

// Brings the community's own notes (the second brain, a folder of notes people open in Obsidian) into the living brain:
// GET says how many it hasn't read yet, POST reads the next one. The note itself stays where it is; here it leaves what
// was worth remembering, under a line that says which note it came from.

/** The notes that weren't read yet, the newest path last */
async function waiting(db: SupabaseClient) {
  const read = new Set<string>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('brain_notes').select('id, body').eq('kind', 'told').like('body', `${VAULT}%`).order('id').range(from, from + 999)
    if (error) throw new Error(error.message)
    data.forEach(n => read.add(n.body as string))
    if (data.length < 1000) break
  }
  const all = (await list()).filter(e => !portalWrote(e.path, [process.env.KNOWLEDGE_BOARD_FOLDER, process.env.KNOWLEDGE_REPORTS_FOLDER]))
  return { all: all.length, left: all.filter(e => !read.has(vaultLine(e.path)) && !read.has(vaultLine(e.sha))) }
}

async function gate(): Promise<TeamUser | NextResponse> {
  const who = await teamUser()
  if (who === 'signed-out') return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  if (who === 'not-team') return NextResponse.json({ error: 'Only the team can do this.' }, { status: 403 })
  return who
}

export async function GET() {
  const who = await gate()
  if (who instanceof NextResponse) return who
  if (!secondBrainOn() || !aiReady()) return NextResponse.json({ on: false })
  try {
    const { all, left } = await waiting(who.db)
    return NextResponse.json({ on: true, all, left: left.length })
  } catch (e) {
    console.error('[brain] notes not listed:', (e as Error).message)
    return NextResponse.json({ on: false })
  }
}

export async function POST(req: NextRequest) {
  const who = await gate()
  if (who instanceof NextResponse) return who
  if (!secondBrainOn() || !aiReady()) return NextResponse.json({ error: 'The community’s notes aren’t connected.' }, { status: 503 })
  // The ones that failed a moment ago, so one bad note doesn't hold up the rest
  const { skip } = await req.json().catch(() => ({})) as { skip?: unknown }
  const later = new Set(Array.isArray(skip) ? skip.slice(0, 50) : [])
  let sha: string | null = null
  try {
    const { left } = await waiting(who.db)
    const next = left.find(e => !later.has(e.sha))
    if (!next) return NextResponse.json({ left: left.length, done: true })
    sha = next.sha
    const note = await fetchNote(next)
    if (!note) throw new Error('GitHub didn’t give the note')
    const admin = createServiceClient() as unknown as SupabaseClient
    const now = new Date().toISOString()
    // A note only its circle may read leaves no trace of its name here, only that it was looked at
    const mine = forTeam(note.visibility) && note.body.length > 40
    const sorted = mine ? await Promise.all(parts(note.body).slice(0, MAX_PARTS).map(p => sortNote(who.db, `${note.title}\n\n${p}`, { old: note.date ?? 'an unknown day' }))) : []
    const notes = sorted.flatMap(s => s.notes)
    const { data: parent, error } = await admin.from('brain_notes')
      .insert({ body: vaultLine(forTeam(note.visibility) ? next.path : next.sha), kind: 'told', source: 'person', sorted_at: now, created_by: who.id }).select('id').single()
    if (error) throw new Error(error.message)
    try { await saveSorted(admin, { notes, proposals: [] }, { parent: parent.id as string, source: 'person', by: who.id, signal: 'talk' }) } catch (e) {
      // Not half read: it comes up again next time
      await admin.from('brain_notes').delete().eq('id', parent.id)
      throw e
    }
    return NextResponse.json({ left: left.length - 1, notes: notes.length })
  } catch (e) {
    console.error('[brain] note not read:', (e as Error).message)
    return NextResponse.json({ error: 'This note couldn’t be read just now.', sha }, { status: 502 })
  }
}
