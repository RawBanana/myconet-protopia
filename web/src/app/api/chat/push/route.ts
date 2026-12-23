import { NextResponse } from 'next/server'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import { pushKeys, service } from '@/modules/chat/server'

/** The public key a browser needs before it can receive notifications */
export async function GET() {
  if (!moduleOn('chat')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  try {
    return NextResponse.json({ key: (await pushKeys(service())).public }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Notifications aren’t set up.' }, { status: 500 }) }
}
