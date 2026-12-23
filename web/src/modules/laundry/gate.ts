import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { moduleOn } from '@/core/lib/modules'
import { isAdmin } from '@/core/lib/roles'
import { createClient } from '@/core/lib/supabase/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { stayAccess } from '@/modules/m20-stays/lib/server'

/**
 * Who's asking, for the Laundry tab and its API: a signed-in person, and whether they're an admin. Reads and writes go
 * through the service client after this check (the laundry tables aren't in the generated types).
 */
export interface LaundryUser {
  id: string
  admin: boolean
  /** Runs laundry: an admin or a lead of a circle that hosts guests (the stays team) */
  team: boolean
  name: string
  db: SupabaseClient
}

export async function laundryUser(): Promise<LaundryUser | 'signed-out' | 'off'> {
  if (!moduleOn('laundry')) return 'off'
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 'signed-out'
  const [{ data: profile }, access] = await Promise.all([
    supabase.from('user_profiles').select('role, first_name, last_name, username').eq('id', user.id).maybeSingle(),
    stayAccess(supabase, user.id).catch(() => ({ admin: false, host: false })),
  ])
  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || profile?.username || ''
  const admin = isAdmin(profile?.role ?? '')
  return { id: user.id, admin, team: admin || access.host, name, db: createServiceClient() as unknown as SupabaseClient }
}

/** For the API routes: the person, or the response to send back */
export async function laundryApi(opts: { admin?: boolean; team?: boolean } = {}): Promise<LaundryUser | NextResponse> {
  const who = await laundryUser()
  if (who === 'off') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (who === 'signed-out') return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  if (opts.admin && !who.admin) return NextResponse.json({ error: 'Only admins change the laundry settings.' }, { status: 403 })
  if (opts.team && !who.team) return NextResponse.json({ error: 'Only the team that runs laundry changes the ledger.' }, { status: 403 })
  return who
}

export const noStore = { 'Cache-Control': 'no-store' }
