'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, EmptyState, PageHeader, Tag } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate, plural } from '@/core/lib/format'
import type { Measure } from './lib'
import { lines, numbers, play, type Numbers, type Plan, type Scenario } from './scenario'
import { useRun } from './parts'
import './brain.css'

const db = () => createClient() as unknown as SupabaseClient

const ROWS: { label: string; of: (n: Numbers) => string }[] = [
  { label: 'What we do now', of: n => n.now ?? 'Nothing' },
  { label: 'Then', of: n => n.next ?? 'Nothing' },
  { label: 'Stuck, now and next', of: n => String(n.stuckFront) },
  { label: 'Stuck, in all', of: n => String(n.stuckAll) },
  { label: 'Steps with no lead', of: n => String(n.noLead) },
  { label: 'Most on one person', of: n => (n.most ? `${n.most.n}, ${n.most.name}` : 'Nobody has any') },
  { label: 'Here with nothing to do', of: n => String(n.idle) },
]
/** The plan and what's tried next to it, one column each */
export function Compare({ columns }: { columns: { key: string; name: React.ReactNode; n: Numbers }[] }) {
  return (
    <div className="v4-card brs-compare" tabIndex={0} role="region" aria-label="Side by side">
      <table>
        <thead><tr><td />{columns.map(c => <th key={c.key} scope="col">{c.name}</th>)}</tr></thead>
        <tbody>{ROWS.map(r => <tr key={r.label}><th scope="row">{r.label}</th>{columns.map((c, i) => <td key={c.key} className={i && r.of(c.n) !== r.of(columns[0].n) ? 'is-other' : undefined}>{r.of(c.n)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

/** Every scenario beside the plan, and the ones that became the plan */
export default function ScenarioList({ all, plan, measures, here, today }: { all: Scenario[]; plan: Plan; measures: Measure[]; here: Record<string, string[]>; today: string }) {
  const router = useRouter()
  const { busy, error, run } = useRun()
  const [making, setMaking] = useState(false)
  const [oops, setOops] = useState('')
  const [said, setSaid] = useState('')
  const open = all.filter(s => !s.applied_at), past = all.filter(s => s.applied_at)
  const name = (id: string | null) => plan.world.people.find(p => p.id === id)?.name
  const dayOf = (s: Scenario) => (s.day && s.day > today ? s.day : today)

  async function start() {
    setMaking(true); setOops('')
    const { data, error: e } = await db().from('brain_scenarios').insert({ name: `What if ${open.length + 1}` }).select('id').single()
    if (e) { setOops(e.message); setMaking(false) } else router.push(`/order/scenarios?s=${data.id}`)
  }
  const columns = [{ key: 'plan', name: 'The plan', n: numbers(plan) }, ...open.slice(0, 5).map(s => ({
    key: s.id, name: <Link href={`/order/scenarios?s=${s.id}`} prefetch={false}>{s.name}</Link>,
    n: numbers(play({ ...plan, world: { ...plan.world, here: here[dayOf(s)] ?? plan.world.here } }, s.changes, measures)),
  }))]
  return (
    <div className="v4-page brn">
      <PageHeader title="Scenarios" back={{ href: '/order', label: 'Order of events' }}
        subtitle="Try out who does what, who is here and what comes first. Nothing changes in the plan until you choose to."
        actions={<Button icon="plus" disabled={making} onClick={() => void start()}>{making ? 'One moment…' : 'Try something out'}</Button>} />
      {oops && <p className="brn-error" role="alert">{oops}</p>}
      {said && <p role="status">{said}</p>}
      {!all.length && <EmptyState title="Nothing tried out yet" text="What if someone leaves, a farm lead arrives, or camping goes first? Start one and see what gets stuck." />}
      {open.length > 0 && <section><div className="brn-head"><h2>Side by side</h2></div><Compare columns={columns} /></section>}
      {open.length > 0 && (
        <section>
          <div className="brn-head"><h2>Being tried</h2></div>
          <div className="v4-card brn-numbers brn-has">
            {open.map(s => (
              <Link key={s.id} href={`/order/scenarios?s=${s.id}`} prefetch={false}>
                <span>{s.name}<small>{[plural(lines({ ...plan, world: { ...plan.world, here: here[dayOf(s)] ?? plan.world.here } }, s.changes).length, 'change'), s.day && s.day > today && `on ${fmtDate(s.day)}`, name(s.created_by)].filter(Boolean).join(' · ')}</small></span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {past.length > 0 && (
        <section>
          <div className="brn-head"><h2>Became the plan</h2></div>
          {past.map(s => (
            <div className="brn-line" key={s.id}>
              <span>{s.name}<small>{[fmtDate(s.applied_at!), name(s.applied_by)].filter(Boolean).join(', ')}</small>{error(s.id) && <small className="brn-error" role="alert">{error(s.id)}</small>}</span>
              {s.undone_at ? <Tag>Undone</Tag> : <Button size="sm" variant="quiet" disabled={busy(s.id)} aria-label={`Undo “${s.name}”`} onClick={() => void run(s.id, async () => {
                const r = await db().rpc('brain_scenario_undo', { p_id: s.id })
                if (!r.error) setSaid(r.data ? `Put back, except ${plural(r.data as number, 'thing')} someone changed since.` : 'Everything is as it was before.')
                return r
              })}>Undo</Button>}
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
