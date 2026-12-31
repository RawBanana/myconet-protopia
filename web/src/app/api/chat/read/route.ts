import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import { isAdmin } from '@/core/lib/roles'
import { sameSecret } from '@/core/lib/secret'
import { readChat, sweepFiles } from '@/modules/chat/server'

/** The portal reads the topics it may read: every hour (web/worker.ts, with the key of the timed jobs), or now when an admin asks */
export async function POST(req: NextRequest) {
  if (!moduleOn('chat')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const timed = sameSecret(req.headers.get('x-stays-key'), process.env.STAYS_DAILY_SECRET)
  if (timed) {
    await sweepFiles().catch(e => console.error('[chat] files:', e instanceof Error ? e.message : e))
    return read(true)
  }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  const { data: me } = await supabase.from('user_profiles').select('role').eq('id', user.id).maybeSingle()
  if (!isAdmin(me?.role ?? '')) return NextResponse.json({ error: 'Only admins do this.' }, { status: 403 })
  return read(false)
}

async function read(quiet: boolean) {
  try { return NextResponse.json(await readChat({ quiet })) } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'The portal couldn’t read the chat.' }, { status: 502 })
  }
}
