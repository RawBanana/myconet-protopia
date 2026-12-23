import { NextResponse } from 'next/server'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import { isAdmin } from '@/core/lib/roles'
import { readChat } from '@/modules/chat/server'

/** An admin asks the portal to read the topics it may read now, instead of tomorrow morning */
export async function POST() {
  if (!moduleOn('chat')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  const { data: me } = await supabase.from('user_profiles').select('role').eq('id', user.id).maybeSingle()
  if (!isAdmin(me?.role ?? '')) return NextResponse.json({ error: 'Only admins do this.' }, { status: 403 })
  try { return NextResponse.json(await readChat()) } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'The portal couldn’t read the chat.' }, { status: 502 })
  }
}
