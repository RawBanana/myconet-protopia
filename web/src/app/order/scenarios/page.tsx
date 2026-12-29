import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { teamUser } from '@/modules/year/gate'
import { communityToday, dayFrom, hereOn, loadOrder } from '@/modules/brain/order-server'
import { readChanges, SCENARIO_COLUMNS, type Plan, type Scenario } from '@/modules/brain/scenario'
import ScenarioEditor from '@/modules/brain/ScenarioEditor'
import ScenarioList from '@/modules/brain/ScenarioList'

export const metadata = { title: 'Scenarios' }
export const dynamic = 'force-dynamic'

/** What if: the order of events with other people or in another order, next to the plan as it is (team only) */
export default async function ScenariosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const who = await teamUser()
  if (who === 'signed-out') redirect('/auth/login?next=/order/scenarios')
  if (who === 'not-team') redirect('/dashboard')
  const q = await searchParams
  const today = communityToday()
  const saved = await who.db.from('brain_scenarios').select(SCENARIO_COLUMNS).order('updated_at', { ascending: false }).limit(40)
  if (saved.error) {
    return (
      <div className="v4-page">
        <PageHeader title="Scenarios" back={{ href: '/order', label: 'Order of events' }} />
        <EmptyState icon="sprout" title="Scenarios aren’t set up yet" text="Their database file still has to be run: 20270418900000_protopia_brain_scenarios.sql." />
      </div>
    )
  }
  const all = ((saved.data ?? []) as unknown as Scenario[]).map(s => ({ ...s, changes: readChanges(s.changes) }))
  const one = typeof q.s === 'string' ? all.find(s => s.id === q.s) : undefined
  // The day in the address wins: it is what someone is trying right now
  const day = dayFrom(typeof q.on === 'string' ? q.on : one?.day ?? undefined, today)
  const others = one ? [] : [...new Set(all.filter(s => !s.applied_at).map(s => dayFrom(s.day ?? undefined, today)))].filter(d => d !== day).slice(0, 5)
  const [order, here] = await Promise.all([loadOrder(who.db, day), hereOn(who.db, others)])
  if (order.missing) redirect('/order')
  const plan: Plan = {
    steps: order.steps, work: order.open, world: order.world,
    lead: Object.fromEntries(order.steps.map(s => [s.id, s.lead_id ?? order.projects.find(p => p.id === s.initiative_id)?.lead_user_id ?? null])),
  }
  return one && !one.applied_at
    ? <ScenarioEditor key={one.id} scenario={one} plan={plan} measures={order.measures} today={today} />
    : <ScenarioList all={all} plan={plan} measures={order.measures} here={{ ...here, [day]: order.world.here }} today={today} />
}
