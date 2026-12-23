import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import { isAdmin } from '@/core/lib/roles'
import { loadBadges, loadGiven, loadMyAwards, nameOf } from './badges'
import AchievementsClient from './AchievementsClient'

/** /achievements: your badges and how to share them, the ones still to earn, and giving badges (admins) */
export default async function ContributionsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const [badges, mine, points, me] = await Promise.all([
    loadBadges(supabase),
    user ? loadMyAwards(supabase, user.id) : [],
    user && moduleOn('points') ? supabase.rpc('points_total', { p_user: user.id }).then(r => (typeof r.data === 'number' ? r.data : 0)) : null,
    user ? supabase.from('user_profiles').select('role, first_name').eq('id', user.id).maybeSingle().then(r => r.data) : null,
  ])
  const role = me?.role ?? 'explorer'
  // Who may give badges, as the database's is_admin() says
  const [given, people] = user && isAdmin(role) ? await Promise.all([
    loadGiven(supabase),
    supabase.from('user_profiles').select('id, first_name, last_name, username').order('first_name').limit(1000)
      .then(r => (r.data ?? []).map(p => ({ id: p.id, name: nameOf(p), username: p.username }))),
  ]) : [null, null]

  return (
    <AchievementsClient signedIn={!!user} badges={badges} mine={mine} points={points} firstName={me?.first_name ?? ''}
      given={given} people={people} />
  )
}
