import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { teamUser } from '@/modules/year/gate'
import { NOTE_COLUMNS, RULE_COLUMNS, type Measure, type Note, type Rule } from '@/modules/brain/lib'
import BrainClient from '@/modules/brain/BrainClient'

export const metadata = { title: 'Living brain' }
export const dynamic = 'force-dynamic'

/** What the brain knows and the numbers it counts (team only). The order of events is on /order */
export default async function BrainPage() {
  const who = await teamUser()
  if (who === 'signed-out') redirect('/auth/login?next=/brain')
  if (who === 'not-team') redirect('/dashboard')
  const [now, open, notes, rules] = await Promise.all([
    who.db.rpc('brain_now'),
    who.db.from('brain_signals').select('id', { count: 'exact', head: true }).eq('status', 'open').neq('source', 'rule'),
    who.db.from('brain_notes').select(NOTE_COLUMNS).eq('status', 'kept').or('kind.neq.told,sorted_at.is.null').order('created_at', { ascending: false }).limit(1000),
    who.db.from('brain_rules').select(RULE_COLUMNS).order('key'),
  ])
  if (open.error) {
    return (
      <div className="v4-page">
        <PageHeader title="Living brain" />
        <EmptyState icon="sprout" title="The living brain isn’t set up yet" text="Its database file still has to be run: 20270217900000_protopia_living_brain.sql, then 20270226900000_protopia_brain_order.sql." />
      </div>
    )
  }
  const measures = ((now.data ?? []) as Measure[]).map(m => ({ ...m, value: m.value == null ? null : Number(m.value), before: m.before == null ? null : Number(m.before) }))
  return (
    <BrainClient admin={who.admin} measures={measures} waiting={open.count ?? 0}
      notes={(notes.data ?? []) as Note[]} rules={((rules.data ?? []) as Rule[]).map(r => ({ ...r, threshold: Number(r.threshold) }))} />
  )
}
