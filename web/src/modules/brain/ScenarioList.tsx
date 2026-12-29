'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, PageHeader, Tag } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate, plural } from '@/core/lib/format'
import type { Measure } from './lib'
import ScenarioAsk from './ScenarioAsk'
import { lines, noChanges, numbers, play, type Changes, type Numbers, type Plan, type Scenario } from './scenario'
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

  async function start(changes: Changes, name: string) {
    setMaking(true); setOops('')
    const { data, error: e } = await db().from('brain_scenarios').insert({ name: name.slice(0, 80), changes }).select('id').single()
    if (e) { setOops(e.message); setMaking(false) } else router.push(`/order/scenarios?s=${data.id}`)
  }
  const columns = [{ key: 'plan', name: 'The plan', n: numbers(plan) }, ...open.slice(0, 5).map(s => ({
    key: s.id, name: <Link href={`/order/scenarios?s=${s.id}`} prefetch={false}>{s.name}</Link>,
    n: numbers(play({ ...plan, world: { ...plan.world, here: here[dayOf(s)] ?? plan.world.here } }, s.changes, measures)),
  }))]
  return (
    <div className="v4-page brn">
      <PageHeader title="Scenarios" back={{ href: '/order', label: 'Order of events' }}
        subtitle="Ask what would happen, and see what we’d do about it. The plan stays as it is until you say so." />
      {oops && <p className="brn-error" role="alert">{oops}</p>}
      {said && <p role="status">{said}</p>}
      <section>
        <div className="brn-head"><h2>What if…</h2></div>
        <ScenarioAsk plan={plan} played={plan} c={noChanges()} busy={making} go="Show me what happens" label="What if" onStart={(c, n) => void start(c, n)} />
      </section>
      {open.length > 0 && (
        <section>
          <div className="brn-head"><h2>What we’re trying out</h2></div>
          <div className="v4-card brn-numbers brn-has">
            {open.map(s => (
              <Link key={s.id} href={`/order/scenarios?s=${s.id}`} prefetch={false}>
                <span>{s.name}<small>{[plural(lines({ ...plan, world: { ...plan.world, here: here[dayOf(s)] ?? plan.world.here } }, s.changes).length, 'change'), s.day && s.day > today && `on ${fmtDate(s.day)}`, name(s.created_by)].filter(Boolean).join(' · ')}</small></span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {open.length > 0 && <details className="brn-more brs-more"><summary>Compare them with the plan</summary><Compare columns={columns} /></details>}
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
