import { after, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { appUrl, sendTeamNotice } from '@/modules/m20-stays/lib/mail'
import { toTeamNotice } from '@/modules/m20-stays/lib/messages'

const MIGRATION = 'instance/migrations/20270505900000_protopia_mobile_app.sql'

async function me() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  return { db: db as unknown as SupabaseClient, user }
}
const failed = (e: { code?: string; message: string }) => NextResponse.json(
  { error: e.code === 'PGRST202' ? `This needs a database change that hasn't been applied yet (${MIGRATION}).` : e.message }, { status: 500 })
const signIn = () => NextResponse.json({ error: 'Sign in first.' }, { status: 401 })

/** Has the person asked for their account to be deleted? */
export async function GET() {
  const { db, user } = await me()
  if (!user) return signIn()
  const { data, error } = await db.rpc('account_delete_asked')
  return error ? failed(error) : NextResponse.json({ asked: data === true }, { headers: { 'Cache-Control': 'no-store' } })
}

/** Asks for it. The team deletes the account by hand within 30 days, since stays and payments hang on it */
export async function POST() {
  const { db, user } = await me()
  if (!user) return signIn()
  const { data: fresh, error } = await db.rpc('account_delete_ask')
  if (error) return failed(error)
  if (fresh === true && user.email && process.env.NODE_ENV === 'production') {
    const email = user.email
    after(() => sendTeamNotice(createServiceClient(), toTeamNotice.deleteAccount({ email, url: `${appUrl()}/admin/people?everyone=1` })))
  }
  return NextResponse.json({ ok: true })
}

/** Changed their mind */
export async function DELETE() {
  const { db, user } = await me()
  if (!user) return signIn()
  const { error } = await db.rpc('account_delete_keep')
  return error ? failed(error) : NextResponse.json({ ok: true })
}
