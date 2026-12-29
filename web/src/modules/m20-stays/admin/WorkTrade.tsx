'use client'

/**
 * Admin › Bookings › Work-trade: the Contributions tab of the team's Availability sheet (Sonia, 28 Nov), named for the
 * arrangement (LEXICON: work-trade, decision #125). Everyone who gives hours: room, dates, stay option (the guest
 * type), hours a week, where they'd help, and their role, which the team sets here (stay_staff.role).
 * Sonia, 29 Nov: "we should list people are work-trading and how many hours a week": grouped Here now · Coming ·
 * Asking, with the hours a week each group gives; admins set or change anyone's hours here (stays.hours_per_week, the
 * same field the booking asks), including booked stays that came from the old sheets with no hours yet.
 */
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button, EmptyState } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { useEach } from '@/core/lib/use-each'
import { Fold } from './Fold'
import '../sheets.css'

export interface WorkTradeRow {
  stayId: string; name: string; ref: string; room: string | null; dates: string; option: string; hours: number | null; skills: string[]
  role: string | null; stage: string; when: 'here' | 'coming' | 'asking'
}
/** A booked stay (here now or coming) with no hours recorded, to add to work-trade */
export interface WorkTradeCandidate { stayId: string; label: string }

const GROUPS: { key: WorkTradeRow['when']; title: string }[] = [
  { key: 'here', title: 'Here now' }, { key: 'coming', title: 'Coming' }, { key: 'asking', title: 'Asking (not booked yet)' },
]

export function WorkTrade({ rows, others, canSet, canSetHours }: { rows: WorkTradeRow[]; others: WorkTradeCandidate[]; canSet: boolean; canSetHours: boolean }) {
  const router = useRouter()
  const [error, setError] = useState('')
  const [pick, setPick] = useState('')
  const [hours, setHours] = useState('')
  const { run, busy, error: failed } = useEach()
  async function saveRole(stayId: string, role: string) {
    const { error: e } = await createClient().from('stay_staff').upsert({ stay_id: stayId, role: role.trim() || null }, { onConflict: 'stay_id' })
    if (e) setError(`That didn't save: ${e.message}`)
    else router.refresh()
  }
  /** An admin sets a stay's work-trade hours (0 takes it off work-trade); the change goes in the stay's log */
  async function saveHours(stayId: string, value: string, was: number | null) {
    const n = Math.round(Number(value))
    if (value.trim() === '' || !(n >= 0 && n <= 80)) return setError('Hours a week: a number from 0 to 80.')
    if (n === (was ?? 0)) return
    setError('')
    const ok = await run(stayId, async () => {
      const supabase = createClient()
      const { error: e } = await supabase.from('stays').update({ hours_per_week: n || null }).eq('id', stayId)
      if (!e) await supabase.from('stay_events').insert({ stay_id: stayId, kind: 'changed', body: n ? `Work-trade: ${n} hours a week${was ? ` (was ${was})` : ''}` : `No work-trade (was ${was ?? 0} hours a week)` })
      return { error: e && { message: `That didn't save: ${e.message}` } }
    })
    if (ok && was === null) { setPick(p => (p === stayId ? '' : p)); setHours('') }
  }

  const add = canSetHours && others.length > 0 && (
    <div className="cb-add">
      <label className="sr-only" htmlFor="cb-pick">Someone booked</label>
      <select id="cb-pick" className="v4-select" value={pick} onChange={e => setPick(e.target.value)}>
        <option value="">Add someone on work-trade…</option>
        {others.map(o => <option key={o.stayId} value={o.stayId}>{o.label}</option>)}
      </select>
      <input className="v4-input cb-hours" inputMode="numeric" value={hours} onChange={e => setHours(e.target.value)} placeholder="Hours a week" aria-label="Hours a week" />
      <Button size="sm" disabled={busy(pick) || !pick || !(Number(hours) > 0)} onClick={() => void saveHours(pick, hours, null)}>Add</Button>
      {pick && failed(pick) && <p className="ct-error" role="alert">{failed(pick)}</p>}
    </div>
  )
  if (!rows.length) return (
    <div className="cb">
      {error && <p className="ct-error" role="alert">{error}</p>}
      <EmptyState icon="handshake" title="Nobody on work-trade yet" text="People who offer hours a week when they ask for a stay show here, with where they'd help and their role." />
      {add}
    </div>
  )
  return (
    <div className="cb">
      {error && <p className="ct-error" role="alert">{error}</p>}
      {GROUPS.map(g => {
        const list = rows.filter(r => r.when === g.key)
        if (!list.length) return null
        const total = list.reduce((n, r) => n + (r.hours ?? 0), 0)
        return (
          <Fold key={g.key} id={`work-${g.key}`} className="cb-group" title={g.title} count={`${list.length === 1 ? '1 stay' : `${list.length} stays`} · ${total} hours a week`}>
            <div className="sh-scroll">
              <table className="sh-table">
                <thead><tr><th>Name</th><th className="num">Hours a week</th><th>Room</th><th>Dates</th><th>Type</th><th>Would help with</th><th>Role</th><th>Status</th></tr></thead>
                <tbody>
                  {list.map(r => (
                    <tr key={r.stayId}>
                      <th scope="row"><Link prefetch={false} href={`/admin/stays/${r.stayId}`}>{r.name}</Link> <small className="sh-none">{r.ref}</small></th>
                      <td className="num">{canSetHours
                        ? <input className="v4-input cb-hours" inputMode="numeric" defaultValue={r.hours ?? ''} aria-label={`Hours a week for ${r.name}`} disabled={busy(r.stayId)}
                            onBlur={e => { if (e.target.value !== String(r.hours ?? '')) void saveHours(r.stayId, e.target.value, r.hours) }} />
                        : r.hours ?? '–'}{failed(r.stayId) && <small className="ct-error" role="alert">{failed(r.stayId)}</small>}</td>
                      <td>{r.room ?? <span className="sh-none">–</span>}</td>
                      <td>{r.dates}</td>
                      <td>{r.option}</td>
                      <td>{r.skills.length ? r.skills.join(', ') : <span className="sh-none">–</span>}</td>
                      <td>{canSet
                        ? <input className="v4-input cb-role" defaultValue={r.role ?? ''} placeholder="Kitchen, garden…" maxLength={120} aria-label={`Role for ${r.name}`}
                            onBlur={e => { if (e.target.value.trim() !== (r.role ?? '')) void saveRole(r.stayId, e.target.value) }} />
                        : r.role ?? <span className="sh-none">–</span>}</td>
                      <td>{r.stage}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>
        )
      })}
      {add}
      {canSetHours && <p className="sty-quiet">Change someone&apos;s hours in their row; 0 takes them off work-trade. Each change goes in the stay&apos;s log.</p>}
    </div>
  )
}
