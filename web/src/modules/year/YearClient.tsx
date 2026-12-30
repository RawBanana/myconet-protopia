'use client'

import { useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Icon, PageHeader, Result } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate, fmtDateRange, plural } from '@/core/lib/format'
import { addDays, freeByMonth, isLate, LAYERS, place, stack, stillNeeded, YEAR_COLUMNS, YEAR_STATUS_LABEL, type BedWeek, type Layer, type YearItem, type YearPerson } from './lib'
import { KIND, type Kind } from '@/modules/m20-stays/lib/retreats'
import { tr } from '@/core/i18n/current'
import { ItemModal } from './ItemModal'
import './year.css'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export default function YearClient({ year, today, admin, userId, initial, interest, beds, rhythm, people, kinds }: {
  year: number; today: string; admin: boolean; userId: string
  initial: YearItem[]
  /** Item id → how many said they're interested */
  interest: Record<string, number>
  beds: BedWeek[]
  /** What the calendar repeats now: the open-space layer */
  rhythm: string[]
  people: YearPerson[]
  /** Item id → who has the place on its nights: held and confirmed dates of groups from outside (set on Bookings) */
  kinds: Record<string, Kind>
}) {
  const [items, setItems] = useState(initial)
  const [open, setOpen] = useState<YearItem | { layer: Layer } | null>(null)
  const db = useMemo(() => createClient() as unknown as SupabaseClient, [])
  const nameOf = (i: YearItem) => people.find(p => p.id === i.lead_id)?.name ?? i.lead_name

  const kindOf = (i: YearItem) => (i.status === 'held' || i.status === 'confirmed' ? KIND[kinds[i.id]] : undefined)

  const first = `${year}-01-01`, last = `${year}-12-31`
  const live = items.filter(i => i.status !== 'dropped')
  const dated = live.filter(i => i.starts_on && i.ends_on && i.starts_on <= last && i.ends_on >= first)
  const undated = live.filter(i => !i.starts_on || !i.ends_on)
  const dropped = items.filter(i => i.status === 'dropped')
  const free = freeByMonth(beds, year)
  const now = place(today, today, year)

  async function save(patch: Partial<YearItem>, id: string | null): Promise<string | null> {
    const q = id
      ? db.from('year_items').update(patch).eq('id', id)
      : db.from('year_items').insert({ ...patch, created_by: userId })
    const { data, error } = await q.select(YEAR_COLUMNS)
    if (error) return error.message
    if (!data?.length) return 'You can’t change this one.'
    const saved = data[0] as unknown as YearItem
    setItems(list => (id ? list.map(i => (i.id === id ? saved : i)) : [...list, saved]))
    setOpen(null)
    return null
  }
  async function remove(id: string): Promise<string | null> {
    const { data, error } = await db.from('year_items').delete().eq('id', id).select('id')
    if (error || !data?.length) return error?.message ?? 'Only admins delete.'
    setItems(list => list.filter(i => i.id !== id))
    setOpen(null)
    return null
  }

  const sub = (i: YearItem) => [
    i.starts_on && i.ends_on ? fmtDateRange(i.starts_on, i.ends_on, { year: false }) : i.when_text ?? (i.starts_on ? `From ${fmtDate(i.starts_on)}` : null),
    nameOf(i), i.people ? plural(i.people, 'person', 'people') : null,
  ].filter(Boolean).join(' · ')

  return (
    <div className="v4-page v4-page--wide yr">
      <PageHeader
        back={{ href: '/calendar', label: 'Calendar' }} title={String(year)}
        subtitle="The year in three layers. Only the team sees this page; confirmed dates go on the public calendar."
        actions={<>
          <Button variant="secondary" icon="left" href={`/calendar/year?y=${year - 1}`}>{year - 1}</Button>
          <Button variant="secondary" href={`/calendar/year?y=${year + 1}`}>{year + 1}</Button>
          <Button icon="plus" onClick={() => setOpen({ layer: 'flagship' })}>Add</Button>
        </>}
      />

      <div className="yr-key" aria-hidden>
        <span className="yr-bar yr-bar--idea">Idea</span><span className="yr-bar yr-bar--held">Held</span><span className="yr-bar yr-bar--confirmed">Confirmed</span>
      </div>

      <div className="yr-scroll">
        <div className="yr-grid">
          <div className="yr-row yr-row--head">
            <div className="yr-name" />
            <div className="yr-line yr-months">{MONTHS.map(m => <b key={m}>{m}</b>)}</div>
          </div>

          {LAYERS.map(l => {
            const rows = stack(dated.filter(i => i.layer === l.id), year, i => kindOf(i)?.label ?? '')
            return (
              <div className="yr-row" key={l.id}>
                <div className="yr-name"><b>{l.label}</b><small>{l.hint}</small></div>
                <div className="yr-line">
                  <span className="yr-lines" aria-hidden>{MONTHS.map(m => <i key={m} />)}</span>
                  {now && <span className="yr-today" style={{ left: `${now.left}%` }} title="Today" />}
                  {l.id === 'open_space' && (
                    <div className="yr-always">{rhythm.length ? <><b>Always running:</b> {rhythm.join(', ')}</> : 'Nothing repeats on the calendar yet.'}</div>
                  )}
                  {rows.map((row, n) => (
                    <div className="yr-stack" key={n}>
                      {row.map(i => {
                        const at = place(i.starts_on!, i.ends_on!, year)!
                        const need = i.status === 'confirmed' ? [] : stillNeeded(i)
                        const late = isLate(at.left)
                        return (
                          <button key={i.id} type="button" className={`yr-item${late ? ' yr-item--late' : ''}`} onClick={() => setOpen(i)}
                            style={late ? { right: `${Math.max(0, 100 - at.left - at.width)}%` } : { left: `${at.left}%` }}
                            title={`${i.title} · ${YEAR_STATUS_LABEL[i.status]} · ${sub(i)}${need.length ? ` · Still needs ${need.join(', ')}` : ''}${kindOf(i) ? ` · ${tr(kindOf(i)!.label)}` : ''}`}>
                            <span className={`yr-bar yr-bar--${i.status}`} style={{ width: `calc(var(--yr-w) * ${at.width / 100})` }} />
                            <span className="yr-words"><b>{i.title}</b><small>{fmtDateRange(i.starts_on!, i.ends_on!, { year: false })}</small>{kindOf(i) && <small className="yr-kind"><Icon name={kindOf(i)!.icon} size={11} />{kindOf(i)!.label}</small>}</span>
                          </button>
                        )
                      })}
                    </div>
                  ))}
                  {!rows.length && l.id !== 'open_space' && <p className="v4-hint yr-none">Nothing with dates yet.</p>}
                </div>
              </div>
            )
          })}

          <div className="yr-row yr-row--beds">
            <div className="yr-name"><b>Free</b><small>Beds and rooms, on the month’s fullest night</small></div>
            <div className="yr-line yr-months">
              {free.map((n, m) => <span key={m} className={n !== null && n <= 5 ? 'yr-full' : ''} title={beds[0] && n !== null ? `${n} of ${beds[0].places} free on the fullest night of ${MONTHS[m]}` : undefined}>{n ?? '–'}</span>)}
            </div>
          </div>
        </div>
      </div>

      <div className="yr-lists">
        <section className="v4-card">
          <h2 className="yr-h2">Dates held</h2>
          {dated.filter(i => i.status === 'held').map(i => {
            const need = stillNeeded(i)
            return (
              <button key={i.id} type="button" className="yr-li" onClick={() => setOpen(i)}>
                <b>{i.title}</b><small>{sub(i)}</small>
                <span className="yr-li__tags">
                  {kindOf(i) && <Result tone="neutral" icon={kindOf(i)!.icon}>{kindOf(i)!.label}</Result>}
                  {i.decide_by && <Result tone={i.decide_by < today ? 'bad' : 'neutral'} icon={null}>{i.decide_by < today ? 'Decision was due' : 'Decide by'} {fmtDate(i.decide_by)}</Result>}
                  {need.length > 0 && <Result tone="attention">Still needs {need.join(', ')}</Result>}
                </span>
              </button>
            )
          })}
          {!dated.some(i => i.status === 'held') && <p className="v4-hint">No dates are held in {year}.</p>}
        </section>
        <section className="v4-card">
          <h2 className="yr-h2">Ideas without dates</h2>
          {undated.map(i => (
            <button key={i.id} type="button" className="yr-li" onClick={() => setOpen(i)}>
              <b>{i.title}</b><small>{[LAYERS.find(l => l.id === i.layer)!.label, sub(i)].filter(Boolean).join(' · ')}</small>
              {(i.interest_open || interest[i.id]) && <span className="yr-li__tags"><Result tone="neutral" icon="users">{interest[i.id] ? `${plural(interest[i.id], 'person', 'people')} interested` : 'Open on Coming up, no one yet'}</Result></span>}
            </button>
          ))}
          {!undated.length && <p className="v4-hint">No ideas waiting. Add one, and open it for interest to see who’d come.</p>}
          <Button variant="quiet" href="/coming-up">Open Coming up, the public page →</Button>
        </section>
      </div>
      {dropped.length > 0 && (
        <details className="yr-dropped"><summary>{plural(dropped.length, 'dropped idea')}</summary>
          {dropped.map(i => <button key={i.id} type="button" className="yr-li" onClick={() => setOpen(i)}><b>{i.title}</b><small>{sub(i)}</small></button>)}
        </details>
      )}

      {open && (
        <ItemModal
          key={'id' in open ? open.id : 'new'}
          item={'id' in open ? open : null} layer={open.layer} all={items} beds={beds} people={people} admin={admin} userId={userId}
          interest={'id' in open ? interest[open.id] ?? 0 : 0} db={db} lastBedDay={beds.length ? addDays(beds[beds.length - 1].week_start, 6) : null}
          onClose={() => setOpen(null)} onSave={save} onDelete={remove}
        />
      )}
    </div>
  )
}
