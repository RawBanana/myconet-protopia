import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { moduleOn } from '@/core/lib/modules'
import { createClient } from '@/core/lib/supabase/server'
import { stayAccess } from '@/modules/m20-stays/lib/server'
import { todayIn } from './store'

/**
 * Who's asking, for the Schedule tab and its API: someone signed in, and whether they're on the team (an admin or the
 * hospitality lead: the same people the database lets change it, private.stays_host()). `db` is their own client, so
 * every read and write goes through the database's rules.
 */
export interface ScheduleUser { id: string; team: boolean; db: SupabaseClient; today: string }

export async function scheduleUser(): Promise<ScheduleUser | 'signed-out' | 'off'> {
  if (!moduleOn('schedule')) return 'off'
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 'signed-out'
  const access = await stayAccess(supabase, user.id)
  const today = todayIn(process.env.COMMUNITY_TIME_ZONE || 'America/Costa_Rica')
  return { id: user.id, team: access.admin || access.host, db: supabase as unknown as SupabaseClient, today }
}

export async function scheduleApi(opts: { team?: boolean } = {}): Promise<ScheduleUser | NextResponse> {
  const who = await scheduleUser()
  if (who === 'off') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (who === 'signed-out') return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  if (opts.team && !who.team) return NextResponse.json({ error: 'Only admins and the hospitality lead change the schedule. Raise it in person.' }, { status: 403 })
  return who
}
