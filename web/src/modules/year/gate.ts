import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { isAdmin } from '@/core/lib/roles'

/**
 * Who reads the year and the core team page: admins, circle and task leads, and the hospitality lead. The database has
 * the same rule (private.year_team) and decides; this only picks the page to show. `db` is the person's own client,
 * untyped because these tables aren't in the generated types yet.
 */
export interface TeamUser { id: string; admin: boolean; db: SupabaseClient }

export async function teamUser(): Promise<TeamUser | 'signed-out' | 'not-team'> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 'signed-out'
  const [{ data: profile }, { data: hosts }] = await Promise.all([
    supabase.from('user_profiles').select('role, lead_circles').eq('id', user.id).maybeSingle(),
    supabase.from('circles').select('slug').contains('duties', ['hosting']),
  ])
  const role = profile?.role ?? 'explorer'
  const hosting = (hosts ?? []).some(c => (profile?.lead_circles ?? []).includes(c.slug))
  if (!['admin', 'circle_lead', 'project_lead'].includes(role) && !hosting) return 'not-team'
  return { id: user.id, admin: isAdmin(role), db: supabase as unknown as SupabaseClient }
}

/** Everyone who can be picked as a lead, by name */
export async function pickable(db: SupabaseClient): Promise<{ id: string; name: string }[]> {
  const { data } = await db.from('user_profiles').select('id, first_name, last_name, username').order('first_name')
  return (data ?? []).map(p => ({ id: p.id as string, name: [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || (p.username as string) || '' })).filter(p => p.name)
}
