import Link from 'next/link'
import { createClient } from '@/core/lib/supabase/server'
import { isAdmin } from '@/core/lib/roles'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { isMarketingTeam } from '../assets'
import { postizOn } from '../postiz-server'
import { mondayOf, plan, plus, weekOf } from './lib'
import { loadPlan, onOurClock } from './server'
import PlanView from './PlanView'

/** Which post goes out when, a week at a time (Roux, 1 Jan 2027). Nothing leaves without a yes */
export default async function PlanPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const sp = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const title = <PageHeader title="Posting plan" />
  if (!user) return <div className="v4-page">{title}<p className="v4-hint"><Link href="/auth/login?next=/marketing/plan">Sign in</Link> to see it.</p></div>
  const now = onOurClock(Date.now()), today = now.slice(0, 10), asked = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) && !Number.isNaN(Date.parse(sp.week)) ? sp.week : today
  const first = mondayOf(today)
  const monday = [plus(first, -7 * 8), [mondayOf(asked), plus(first, 7 * 26)].sort()[0]].sort()[1]
  const [{ data: me }, accepted] = await Promise.all([supabase.from('user_profiles').select('role').eq('id', user.id).maybeSingle(), supabase.rpc('can_add_finds')])
  const role = me?.role ?? 'explorer', team = isMarketingTeam(role)
  if (accepted.data !== true) return <div className="v4-page">{title}<EmptyState icon="calendar" title="For the community" text="It opens once you have a stay, a role or a task here." /></div>
  const [ctx, people] = await Promise.all([loadPlan(supabase, monday, plus(monday, 6), team), supabase.from('user_profiles').select('id, first_name, username').eq('approved', true).order('first_name')])
  if (!ctx) return <div className="v4-page">{title}<EmptyState icon="calendar" title="Not ready yet" text="Try again in a few minutes." /></div>
  return (
    <PlanView key={monday} monday={monday} now={now} items={plan(weekOf(monday), ctx)} ctx={ctx} team={team} admin={isAdmin(role)} userId={user.id} postiz={postizOn()}
      people={(people.data ?? []).map(p => ({ id: p.id, name: p.first_name || p.username || '' })).filter(p => p.name)} />
  )
}
