import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { teamUser } from '@/modules/year/gate'
import { SIGNAL_COLUMNS, type Signal } from '@/modules/brain/lib'
import OrderClient, { type Dated } from '@/modules/brain/OrderClient'
import { communityToday, dayFrom, loadOrder } from '@/modules/brain/order-server'
import { CHOICE_COLUMNS, SESSION_COLUMNS, type Chosen, type Session } from '@/modules/brain/session'
import { orderPosts } from '@/modules/marketing/plan/order'
import { readPicks } from '@/modules/brain/who'

export const metadata = { title: 'Order of events' }
export const dynamic = 'force-dynamic'

/** The order of events towards the vision: what's now, what's next, what each step unlocks and how it's measured (team only) */
export default async function OrderPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const who = await teamUser()
  if (who === 'signed-out') redirect('/auth/login?next=/order')
  if (who === 'not-team') redirect('/dashboard')

  const q = await searchParams
  const today = communityToday()
  const day = dayFrom(q.on, today)
  const loading = loadOrder(who.db, day)
  const [order, open, answered, dates, sessions, posts] = await Promise.all([
    loading,
    who.db.from('brain_signals').select(SIGNAL_COLUMNS).eq('status', 'open').order('created_at', { ascending: false }).limit(60),
    who.db.from('brain_signals').select(SIGNAL_COLUMNS).in('status', ['yes', 'no']).order('decided_at', { ascending: false }).limit(15),
    who.db.from('year_items').select('id, title, status, starts_on, ends_on').in('status', ['held', 'confirmed']).gte('ends_on', today).order('starts_on').limit(5),
    // No rows until its database file is run (20270303900000): the page works without
    who.db.from('brain_sessions').select(`${SESSION_COLUMNS}, brain_choices(${CHOICE_COLUMNS}, undone_at)`).order('started_at', { ascending: false }).limit(8),
    orderPosts(who.db, loading),
  ])
  if (order.missing) {
    return (
      <div className="v4-page">
        <PageHeader title="Order of events" />
        <EmptyState icon="sprout" title="The order of events isn’t set up yet" text="Its database file still has to be run: 20270217900000_protopia_living_brain.sql, then 20270226900000_protopia_brain_order.sql." />
      </div>
    )
  }
  const held = (sessions.data ?? []) as unknown as (Session & { brain_choices: (Chosen & { undone_at: string | null })[] })[]
  return (
    <OrderClient
      me={who.id} admin={who.admin} today={today} world={order.world} open={order.open} first={{ picks: readPicks(typeof q.who === 'string' ? q.who : undefined), here: q.here === '1' }}
      sessions={held} chosen={held.flatMap(s => s.brain_choices).filter(c => !c.undone_at).sort((a, b) => b.decided_at.localeCompare(a.decided_at))}
      work={order.work} dates={(dates.data ?? []) as Dated[]} projects={order.projects} steps={order.steps}
      measures={order.measures} posts={posts} signals={(open.data ?? []) as Signal[]} answered={(answered.data ?? []) as Signal[]}
    />
  )
}
