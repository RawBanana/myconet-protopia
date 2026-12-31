import { NextResponse } from 'next/server'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import { sweepFiles } from '@/modules/chat/server'

/** Someone just removed a message with a file: it's deleted now, not at the next full hour. It only deletes what must go anyway */
export async function POST() {
  if (!moduleOn('chat')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  try { await sweepFiles() } catch (e) { console.error('[chat] files:', e instanceof Error ? e.message : e) }
  return NextResponse.json({ ok: true })
}
