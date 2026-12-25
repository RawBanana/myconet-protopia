'use client'

import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, Result } from '@/core/components/v4'
import { fmtDateRange, plural } from '@/core/lib/format'
import { addDays, LAYERS, sameDays, stillNeeded, YEAR_STATUS_LABEL, type BedWeek, type Layer, type YearItem, type YearPerson, type YearStatus } from './lib'

type Draft = Omit<YearItem, 'id' | 'people'> & { people: string }

/** `answers`: what they wrote on the website's incubator form, oldest first. Empty for a plain "I'm interested" */
type Interested = { email: string; name: string | null; phone: string | null; answers: Partial<Record<'making' | 'finish' | 'place' | 'heard', string>>[] }
const ASKED = [['making', 'Wants to work on'], ['finish', 'Finished by the end'], ['place', 'Would sleep in'], ['heard', 'Heard about us']] as const

/** Add or change one program or event, and move it: idea → held → confirmed, or dropped */
export function ItemModal({ item, layer, all, beds, lastBedDay, people, admin, userId, interest, db, onClose, onSave, onDelete }: {
  item: YearItem | null; layer: Layer; all: YearItem[]; beds: BedWeek[]; lastBedDay: string | null; people: YearPerson[]
  admin: boolean; userId: string; interest: number; db: SupabaseClient
  onClose: () => void
  onSave: (patch: Partial<YearItem>, id: string | null) => Promise<string | null>
  onDelete: (id: string) => Promise<string | null>
}) {
  const [d, setD] = useState<Draft>(() => item ? { ...item, people: item.people ? String(item.people) : '' } : {
    title: '', blurb: null, notes: null, layer, status: 'idea', starts_on: null, ends_on: null, when_text: null, decide_by: null,
    lead_id: layer === 'outside' ? null : userId, lead_name: null, people: '', price: null, yes_at: null, interest_open: false,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sure, setSure] = useState(false)
  const [who, setWho] = useState<Interested[] | null>(null)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD(x => ({ ...x, [k]: v }))
  const text = (k: 'title' | 'blurb' | 'notes' | 'when_text' | 'lead_name' | 'price' | 'starts_on' | 'ends_on' | 'decide_by') => ({
    value: d[k] ?? '', disabled: locked,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value || (k === 'title' ? '' : null)),
  })

  // Held and confirmed dates are the admins' to change; the database refuses anyone else too
  const locked = !admin && (item?.status === 'held' || item?.status === 'confirmed')
  const n = Number(d.people)
  const full: YearItem = { ...d, id: item?.id ?? '', people: d.people && n > 0 ? Math.round(n) : null }
  const need = stillNeeded(full)
  const clash = sameDays(full, all)
  const weeks = d.starts_on && d.ends_on ? beds.filter(w => w.week_start <= d.ends_on! && addDays(w.week_start, 6) >= d.starts_on!) : []
  const known = !!lastBedDay && !!d.ends_on && !!beds[0] && d.starts_on! >= beds[0].week_start && d.ends_on <= lastBedDay
  const free = known && weeks.length ? Math.min(...weeks.map(w => Math.max(0, w.places - w.taken))) : null

  async function go(status: YearStatus) {
    if (!d.title.trim()) return setError('Give it a name.')
    if (d.people && !(n >= 1 && n <= 500)) return setError('People is a number from 1 to 500.')
    if (d.ends_on && !d.starts_on) return setError('Add the first day too.')
    if (d.starts_on && d.ends_on && d.ends_on < d.starts_on) return setError('The last day is before the first.')
    if ((status === 'held' || status === 'confirmed') && !(d.starts_on && d.ends_on)) return setError('Held and confirmed need both dates.')
    setBusy(true); setError('')
    const { id: _id, ...patch } = full
    void _id
    const problem = await onSave({ ...patch, title: d.title.trim(), lead_name: d.lead_id ? null : d.lead_name?.trim() || null, status,
      // Off the public page once it's settled
      interest_open: status === 'idea' && d.interest_open }, item?.id ?? null)
    if (problem) { setError(problem); setBusy(false) }
  }

  return (
    <ModalShell title={item ? item.title : 'Add to the year'} onClose={onClose} maxWidth={620}>
      <div className="yr-form">
        {locked && <p className="v4-hint yr-wide">These dates are {item!.status}. An admin can change them.</p>}
        <label className="yr-wide">Name<input className="v4-input" maxLength={120} autoFocus={!item} {...text('title')} /></label>
        <label>Layer
          <select className="v4-input" value={d.layer} disabled={locked} onChange={e => set('layer', e.target.value as Layer)}>
            {LAYERS.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
        <label>People<input className="v4-input" inputMode="numeric" value={d.people} disabled={locked} onChange={e => set('people', e.target.value.replace(/\D/g, ''))} placeholder="e.g. 20" /></label>
        <label>First day<input className="v4-input" type="date" {...text('starts_on')} /></label>
        <label>Last day<input className="v4-input" type="date" min={d.starts_on ?? undefined} {...text('ends_on')} /></label>
        <label>Lead
          <select className="v4-input" value={d.lead_id ?? ''} disabled={locked} onChange={e => set('lead_id', e.target.value || null)}>
            <option value="">{d.layer === 'outside' ? 'Someone else (name them)' : 'No one yet, or a name'}</option>
            {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {d.lead_id ? <label>Price<input className="v4-input" maxLength={120} placeholder="e.g. $900 a person" {...text('price')} /></label>
          : <label>Lead’s name<input className="v4-input" maxLength={80} {...text('lead_name')} /></label>}
        {!d.lead_id && <label>Price<input className="v4-input" maxLength={120} placeholder="e.g. $900 a person" {...text('price')} /></label>}
        <label>Decide by<input className="v4-input" type="date" {...text('decide_by')} /></label>
        <label className="yr-wide">What people read<textarea className="v4-input" rows={2} maxLength={600} placeholder="One or two sentences for the calendar and Coming up" {...text('blurb')} /></label>
        <label className="yr-wide">Notes for the team<textarea className="v4-input" rows={3} maxLength={4000} {...text('notes')} /></label>

        {(clash.length > 0 || free !== null) && (
          <div className="yr-wide yr-tags">
            {clash.length > 0 && <Result tone="attention">Same days as {clash.map(c => `${c.title} (${fmtDateRange(c.starts_on!, c.ends_on!, { year: false })})`).join(', ')}</Result>}
            {free !== null && <Result tone={full.people && full.people > free ? 'attention' : 'neutral'} icon="bed">{plural(free, 'bed or room', 'beds and rooms')} free on the fullest night</Result>}
          </div>
        )}

        {d.status === 'idea' && (
          <div className="yr-wide yr-interest">
            <label className="yr-check"><input type="checkbox" checked={d.interest_open} onChange={e => set('interest_open', e.target.checked)} /> Show it on Coming up, so people can say they’re interested</label>
            {d.interest_open && <label>When, in words<input className="v4-input" maxLength={60} placeholder="e.g. September 2027" {...text('when_text')} /></label>}
          </div>
        )}
        {item && interest > 0 && (
          <div className="yr-wide">
            <p className="v4-hint"><b>{plural(interest, 'person', 'people')} interested.</b>{' '}
              {admin && !who && <button type="button" className="yr-link" onClick={async () => {
                const { data, error: e } = await db.from('year_interest').select('email, name, phone, answers').eq('item_id', item.id).order('created_at')
                if (e) setError(e.message); else setWho((data ?? []) as Interested[])
              }}>Show who</button>}
              {!admin && 'Admins see their emails.'}</p>
            {who && <ul className="yr-who">{who.map(w => <li key={w.email}>{w.name ? `${w.name}, ` : ''}<a href={`mailto:${w.email}`}>{w.email}</a>{w.phone && `, ${w.phone}`}
              {w.answers.map((a, i) => ASKED.some(([k]) => a[k]) && <dl key={i}>{ASKED.map(([k, label]) => a[k] && <div key={k}><dt>{label}</dt><dd>{a[k]}</dd></div>)}</dl>)}
            </li>)}</ul>}
          </div>
        )}

        {admin && d.status !== 'dropped' && (
          <label className="yr-check yr-wide"><input type="checkbox" checked={!!d.yes_at} onChange={e => set('yes_at', e.target.checked ? new Date().toISOString() : null)} /> The core team said yes to this event</label>
        )}
        {need.length > 0 && d.status !== 'dropped' && d.status !== 'confirmed' && <p className="v4-hint yr-wide">Before the dates are held it still needs {need.join(', ')}.</p>}
        {error && <p className="yr-error yr-wide" role="alert">{error}</p>}

        <div className="yr-wide yr-actions">
          {!locked && <Button disabled={busy} onClick={() => go(d.status)}>{busy ? 'Saving…' : item ? 'Save' : 'Add as an idea'}</Button>}
          {admin && d.status === 'idea' && <Button variant="secondary" disabled={busy || need.length > 0} onClick={() => go('held')}>Hold the dates</Button>}
          {admin && d.status === 'held' && <Button variant="secondary" disabled={busy || need.length > 0} onClick={() => go('confirmed')}>Confirm and put on the calendar</Button>}
          {admin && d.status === 'confirmed' && <Button variant="secondary" disabled={busy} onClick={() => go('held')}>Back to held</Button>}
          {!locked && item && d.status !== 'dropped' && <Button variant="quiet" disabled={busy} onClick={() => go('dropped')}>Drop it</Button>}
          {!locked && d.status === 'dropped' && <Button variant="secondary" disabled={busy} onClick={() => go('idea')}>Bring back as an idea</Button>}
          {admin && item && d.status === 'dropped' && (sure
            ? <Button variant="danger" disabled={busy} onClick={async () => { setBusy(true); const p = await onDelete(item.id); if (p) { setError(p); setBusy(false) } }}>Delete for good</Button>
            : <Button variant="quiet" disabled={busy} onClick={() => setSure(true)}>Delete</Button>)}
          {item && <span className="yr-now">{YEAR_STATUS_LABEL[item.status]}</span>}
        </div>
      </div>
    </ModalShell>
  )
}
