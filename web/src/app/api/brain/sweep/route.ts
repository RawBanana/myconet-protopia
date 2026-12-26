import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sameSecret } from '@/core/lib/secret'
import { createServiceClient } from '@/core/lib/supabase/service'
import { saveNote, secondBrainOn } from '@/modules/m18-meetings/lib/second-brain'
import { aiReady, lookAround, saveSorted, sortNote } from '@/modules/brain/ai'
import { brainNote, CHECK_COLUMNS, NOTE_COLUMNS, path, STEP_COLUMNS, type Check, type Measure, type Note, type Step } from '@/modules/brain/lib'
import { beat } from '@/modules/ties/beat'
import { CHOICE_COLUMNS, choiceWords, type Chosen } from '@/modules/brain/session'

// Once a day (private.brain_daily, pg_cron, the meeting agent's key): sort what wasn't sorted yet, read the meetings of
// the last day, and write the brain to the community's second brain. Only meetings everyone may read: a circle's own
// meeting stays with that circle.
export async function POST(req: NextRequest) {
  const secret = process.env.MEETINGS_SWEEP_SECRET
  if (!secret || !sameSecret(req.headers.get('x-sweep-key'), secret)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const db = createServiceClient() as unknown as SupabaseClient
  const errors: string[] = []
  const report = { sorted: 0, meetings: 0, notes: 0, proposals: 0, written: false }

  if (aiReady()) {
    const { data: told } = await db.from('brain_notes').select('id, body, created_by').eq('kind', 'told').eq('status', 'kept').is('sorted_at', null).order('created_at').limit(3)
    // All at once: the database stops waiting after 180 s, and the AI can take a minute or two for each
    const sorting = (told ?? []).map(async n => {
      try {
        const s = await sortNote(db, n.body as string)
        // Claimed before saving, as in /api/brain/tell: the person's own page may be sorting it right now
        const { data: mine } = await db.from('brain_notes').update({ sorted_at: new Date().toISOString() }).eq('id', n.id).is('sorted_at', null).select('id')
        if (!mine?.length) return
        await saveSorted(db, s, { parent: n.id as string, source: 'person', by: n.created_by as string | null, signal: 'talk' })
        report.sorted++
      } catch (e) { errors.push(`note: ${(e as Error).message}`) }
    })
    const looking = (async () => { try {
      const since = new Date(Date.now() - 26 * 3600e3).toISOString()
      const { data: met } = await db.from('meeting_transcripts').select('title, summary').eq('visibility', 'community').gte('processed_at', since).not('summary', 'is', null).limit(4)
      const s = await lookAround(db, (met ?? []).map(m => `${m.title}\n${m.summary}`))
      await saveSorted(db, s, { source: 'meeting', signal: 'ai' })
      Object.assign(report, { meetings: met?.length ?? 0, notes: s.notes.length, proposals: s.proposals.length })
    } catch (e) { errors.push(`look: ${(e as Error).message}`) } })()
    await Promise.all([...sorting, looking])
  }

  if (secondBrainOn()) {
    try {
      const [steps, checks, notes, measures, readings, chosen] = await Promise.all([
        db.from('brain_steps').select(STEP_COLUMNS), db.from('brain_checks').select(CHECK_COLUMNS),
        db.from('brain_notes').select(NOTE_COLUMNS).eq('status', 'kept').neq('kind', 'told').order('created_at', { ascending: false }).limit(300),
        db.from('brain_measures').select('key, label, unit, hint, better, link').eq('admin_only', false).order('sort'),
        db.from('brain_readings').select('measure, value, day').order('day', { ascending: false }).limit(60),
        db.from('brain_choices').select(CHOICE_COLUMNS).is('undone_at', null).neq('choice', 'lead').order('decided_at', { ascending: false }).limit(40),
      ])
      const now: Measure[] = (measures.data ?? []).map(m => ({ ...m, value: readings.data?.find(r => r.measure === m.key)?.value ?? null, before: null, before_day: null }) as Measure)
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.COMMUNITY_TIME_ZONE || 'America/Costa_Rica' }).format(new Date())
      const text = brainNote(path((steps.data ?? []) as Step[], (checks.data ?? []) as Check[], new Map(now.map(m => [m.key, m]))), now, (notes.data ?? []) as Note[], day,
        `${(process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')}/brain`,
        ((chosen.data ?? []) as Chosen[]).map(c => `${c.decided_at.slice(0, 10)}: ${c.title} (${choiceWords(c)})`))
      await saveNote('community coordination operations/living-brain.md', text, 'The living brain, updated by the portal')
      report.written = true
    } catch (e) { errors.push(`second brain: ${(e as Error).message}`) }
  }
  await beat(db, 'portal-brain', 26, errors.join('; ') || undefined)
  return NextResponse.json({ ...report, errors })
}
