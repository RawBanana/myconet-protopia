'use client'

/**
 * Retreats on Bookings, so the team sees them where rooms are given out: a chip for each one ahead, so one in another month
 * isn't missed; its own row on top of the calendar; and a window with who comes for it, who else is there on those nights,
 * and its dates, people, price and notes. They are kept in The year (lib/retreats.ts). Held is dashed, confirmed is solid.
 * Its colour, icon and words say who has the place: only them, alongside co-living, or not decided yet.
 */
import Link from 'next/link'
import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, Icon } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { heads, KIND, wholePlace, type Kind, type Retreat, type RetreatPeople, type Staying } from '../lib/retreats'
import { dates, day } from '../lib/show'
import '../rooms.css'
import '../retreats.css'

export type RetreatView = Retreat & RetreatPeople
type Saved = (text: string, undo?: () => Promise<{ ok: true } | { ok: false; error: string }>) => void

const db = () => createClient() as unknown as SupabaseClient
const span = (r: Pick<Retreat, 'from' | 'last'>) => (r.from === r.last ? day(r.from) : dates(r.from, r.last))
const STATUS = { held: 'Held', confirmed: 'Confirmed' } as const

/** The one thing to look at first, or nothing */
function Attention({ r }: { r: RetreatView }) {
  const roomless = heads(r.guests.filter(g => !g.request && !g.roomed))
  if (r.whole && r.others.length) return <em>{heads(r.others) === 1 ? '1 other guest' : `${heads(r.others)} other guests`}</em>
  if (r.whole && r.asking.length) return <em>{r.asking.length} asking</em>
  return roomless ? <em>{roomless} without a room</em> : null
}

/** Who has the place, in words */
export function KindTag({ kind, size = 12 }: { kind: Kind; size?: number }) {
  return <span className="rt-kind"><Icon name={KIND[kind].icon} size={size} />{KIND[kind].label}</span>
}

export function RetreatChips({ list, onOpen }: { list: RetreatView[]; onOpen: (r: RetreatView) => void }) {
  if (!list.length) return null
  return (
    <div className="rt-chips" aria-label="Retreats ahead">
      <b>Retreats</b>
      {list.map(r => (
        <button key={r.key} type="button" className={`rt-chip rt-chip--${r.status} rt-k--${r.kind}`} onClick={() => onOpen(r)}>
          <span><span translate="no">{r.title}</span><small>{span(r)}</small></span>
          <span><KindTag kind={r.kind} size={13} /><Attention r={r} /></span>
        </button>
      ))}
    </div>
  )
}

function People({ title, list, act, hint }: { title: string; list: Staying[]; act?: { label: string; run: (s: Staying) => void }; hint?: string }) {
  if (!list.length) return null
  return (
    <section className="rt-list">
      <h3>{title} <span>{heads(list)}</span></h3>
      {hint && <p className="rp-quiet">{hint}</p>}
      <ul>
        {list.map(s => (
          <li key={s.stayId}>
            <span><Link prefetch={false} href={`/admin/stays/${s.stayId}`} translate="no">{s.name}</Link>
              <small>{dates(s.from, s.to)} · {s.request ? 'A request' : s.roomed ? s.room : <b className="rp-bad">No room yet</b>}</small></span>
            {act && <button type="button" className="rp-undo" onClick={() => act.run(s)}>{act.label}</button>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** One retreat: who is there and what to do about it. Changing it is a second step */
export function RetreatDialog({ r, admin, onClose, onAdd, onSaved, onEdit }: { r: RetreatView; admin: boolean; onClose: () => void; onAdd: () => void; onSaved: Saved; onEdit: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const coming = heads(r.guests.filter(g => !g.request))

  /** Not decided yet: said right here, without the form */
  async function decide(kind: Kind) {
    setBusy(true); setError('')
    const set = async (k: Kind) => {
      const { data, error: e } = await db().from('year_items').update({ whole_place: wholePlace(k) }).eq('id', r.itemId!).select('id')
      return e || !data?.length ? { ok: false as const, error: e?.message ?? 'Only an admin can change it.' } : { ok: true as const }
    }
    const x = await set(kind)
    setBusy(false)
    if (!x.ok) return setError(x.error)
    onSaved(kind === 'whole' ? `${r.title} has the whole place` : `${r.title} runs alongside co-living`, () => set('open'))
  }

  async function comesFor(s: Staying, yes: boolean) {
    setBusy(true); setError('')
    const set = async (type: string | null) => {
      const { error: e } = await db().from('stay_staff').upsert({ stay_id: s.stayId, guest_type: type }, { onConflict: 'stay_id' })
      return e ? { ok: false as const, error: e.message } : { ok: true as const }
    }
    const x = await set(yes ? 'event' : null)
    setBusy(false)
    if (!x.ok) return setError(x.error)
    onSaved(yes ? `${s.name} comes for ${r.title}` : `${s.name} doesn’t come for ${r.title}`, () => set(s.type))
  }

  return (
    <ModalShell title={<span translate="no">{r.title}</span>} onClose={onClose} maxWidth={520}>
      <div className="rp" aria-busy={busy}>
        <div className="rt-top">
          <span className={`rt-tag rt-tag--${r.status} rt-k--${r.kind}`}>{STATUS[r.status]}</span>
          <b>{span(r)}</b>
          <Link prefetch={false} href={`/admin/bookings?month=${r.from.slice(0, 7)}`} onClick={onClose}>Show on the calendar</Link>
        </div>
        <div className={`rt-whole rt-k--${r.kind}`}><Icon name={KIND[r.kind].icon} size={14} />
          {r.kind === 'whole' ? <p>They have the whole place. Nobody new can ask for the nights of {span(r)}.</p>
            : r.kind === 'beside' ? <p>It runs alongside co-living. Other guests stay, and new ones can still ask for these nights.</p>
            : <div><p>Nobody has said yet if they have the whole place. Until then, other guests can still ask for these nights.</p>
              {admin && r.itemId && <div className="rp-pick">
                {(['whole', 'beside'] as const).map(k => <button key={k} type="button" disabled={busy} onClick={() => void decide(k)}><KindTag kind={k} size={14} /></button>)}
              </div>}</div>}
        </div>
        <dl className="rt-facts">
          <div><dt>People</dt><dd>{r.people ? <>{coming} of {r.people} are on the calendar</> : <>{coming} on the calendar, and nobody said how many come</>}</dd></div>
          {r.lead && <div><dt>Who leads it</dt><dd translate="no">{r.lead}</dd></div>}
          {r.itemId && <div><dt>Agreed price</dt>{r.price ? <dd translate="no">{r.price}</dd> : <dd>Not agreed yet</dd>}</div>}
          {r.notes && <div><dt>Notes</dt><dd translate="no">{r.notes}</dd></div>}
        </dl>
        {r.whole && <People title="Other guests on these nights" list={r.others} hint="They were booked anyway. Agree it with them and the retreat, or move their dates."
          act={admin ? { label: 'Comes for it', run: s => void comesFor(s, true) } : undefined} />}
        {r.whole && <People title="Requests for these nights" list={r.asking} act={admin ? { label: 'Comes for it', run: s => void comesFor(s, true) } : undefined} />}
        <People title="Comes for the retreat" list={r.guests} act={admin ? { label: 'Not for it', run: s => void comesFor(s, false) } : undefined} />
        {!r.whole && <People title="Other guests on these nights" list={r.others} act={admin ? { label: 'Comes for it', run: s => void comesFor(s, true) } : undefined} />}
        <People title="Team" list={r.team} />
        {error && <p className="rp-bad" role="alert">{error}</p>}
        {admin && <div className="rp-acts">
          <Button variant="secondary" icon="pencil" onClick={onEdit} disabled={busy}>Change</Button>
          <Button icon="plus" onClick={onAdd} disabled={busy}>Add someone to it</Button>
        </div>}
      </div>
    </ModalShell>
  )
}

/** A new one, or a change to one. Admins only: the database refuses anyone else on held and confirmed dates */
export function RetreatForm({ r, all, onClose, onSaved }: { r: RetreatView | null; all: RetreatView[]; onClose: () => void; onSaved: Saved }) {
  const [f, setF] = useState({ title: r?.title ?? '', from: r?.from ?? '', last: r?.last ?? '', people: r?.people ? String(r.people) : '', lead: r?.lead ?? '', price: r?.price ?? '', notes: r?.notes ?? '' })
  // A new one closes nothing until someone says so
  const [kind, setKind] = useState<Kind>(r?.kind ?? 'open')
  const whole = kind === 'whole'
  const [status, setStatus] = useState<Retreat['status']>(r?.status ?? 'held')
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const put = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setError(''); setF(v => ({ ...v, [k]: e.target.value })) }
  // Its days are the calendar event's: changed there, so the two never say different days
  const onEvent = !!r?.eventId
  const onlyEvent = !!r && !r.itemId
  const ok = !!f.from && !!f.last && f.from <= f.last
  const same = ok ? all.filter(x => x.key !== r?.key && x.from <= f.last && x.last >= f.from) : []

  type Patch = Record<string, unknown>
  /** The year's row, then the event that closes the same days when that changes */
  async function write(patch: Patch | null, closes: boolean | null): Promise<{ ok: true } | { ok: false; error: string }> {
    if (patch && r?.itemId) {
      const { data, error: e } = await db().from('year_items').update(patch).eq('id', r.itemId).select('id')
      if (e || !data?.length) return { ok: false, error: e?.message ?? 'Only an admin can change it.' }
    }
    if (closes !== null && r?.eventId) {
      const { data, error: e } = await db().from('events').update({ closes_stays: closes }).eq('id', r.eventId).select('id')
      if (e || !data?.length) return { ok: false, error: e?.message ?? 'The calendar event wasn’t changed.' }
    }
    return { ok: true }
  }
  const was: Patch | null = r?.itemId ? { title: r.title, people: r.people, lead_name: r.lead, price: r.price, notes: r.notes, status: r.status, whole_place: wholePlace(r.kind), ...(onEvent ? {} : { starts_on: r.from, ends_on: r.last }) } : null

  async function save() {
    const n = Number(f.people), title = f.title.trim()
    if (!title) return setError('Give it a name.')
    if (!ok) return setError('Pick the first and the last day.')
    if (f.people && !(Number.isInteger(n) && n >= 1 && n <= 500)) return setError('People is a number from 1 to 500.')
    setBusy(true); setError('')
    const row: Patch = { title, people: f.people ? n : null, lead_name: f.lead.trim() || null, price: f.price.trim() || null, notes: f.notes.trim() || null, status, whole_place: wholePlace(kind), ...(onEvent ? {} : { starts_on: f.from, ends_on: f.last }) }
    if (r) {
      const x = await write(row, onEvent && whole !== r.whole ? whole : null)
      if (!x.ok) { setBusy(false); return setError(x.error) }
      return onSaved(`${title} is saved`, () => write(was, onEvent && whole !== r.whole ? r.whole : null))
    }
    const { data, error: e } = await db().from('year_items').insert({ ...row, layer: 'outside' }).select('id')
    if (e || !data?.length) { setBusy(false); return setError(e?.message ?? 'Only an admin can add one.') }
    onSaved(`${title} is on the calendar, ${dates(f.from, f.last)}`, async () => {
      const { error: gone } = await db().from('year_items').delete().eq('id', data[0].id)
      return gone ? { ok: false, error: gone.message } : { ok: true }
    })
  }
  async function cancel() {
    if (!r) return
    setBusy(true); setError('')
    const x = await write({ status: 'dropped' }, onEvent && r.whole ? false : null)
    if (!x.ok) { setBusy(false); return setError(x.error) }
    onSaved(`${r.title} is cancelled`, () => write(was, onEvent && r.whole ? true : null))
  }

  return (
    <ModalShell title={r ? <>Change {r.title}</> : 'Add a retreat'} onClose={onClose} maxWidth={520}>
      <div className="rp">
        {!onlyEvent && <>
          <label className="rp-l">Name<input className="v4-input" value={f.title} maxLength={120} autoFocus={!r} onChange={put('title')} placeholder="The group or the retreat" /></label>
          <div className="rp-two">
            <label className="rp-l">First day<input className="v4-input" type="date" value={f.from} disabled={onEvent} onChange={put('from')} /></label>
            <label className="rp-l">Last day<input className="v4-input" type="date" value={f.last} min={f.from || undefined} disabled={onEvent} onChange={put('last')} /></label>
          </div>
        </>}
        {onEvent && <p className="rp-quiet">Its days come from the calendar. <Link prefetch={false} href={`/calendar?event=${r!.eventId}`}>Change them on the event</Link></p>}
        <div className="rp-pick" role="radiogroup" aria-label="Who has the place">
          {(['whole', 'beside', 'open'] as const).filter(k => k !== 'open' || !onlyEvent).map(k => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}><KindTag kind={k} size={14} /></button>)}
        </div>
        <p className="rp-quiet">{kind === 'open' ? 'Other guests can still ask for these nights until someone decides.' : !whole ? 'Other guests stay, and new ones can still ask for these nights.' : ok ? <>Nobody new can ask for the nights of {span(f)}. Stays that are booked keep their place.</> : 'Nobody new can ask for its nights. Stays that are booked keep their place.'}</p>
        {!onlyEvent && <>
          <div className="rp-pick" role="radiogroup" aria-label="How sure it is">
            {(['held', 'confirmed'] as const).map(s => <button key={s} type="button" role="radio" aria-checked={status === s} onClick={() => setStatus(s)}>{STATUS[s]}</button>)}
          </div>
          <p className="rp-quiet">{status === 'held' ? 'Held: the days are kept for them, and only the team sees it.' : 'Confirmed: its name and days also show on the public calendar.'}</p>
          <div className="rp-two">
            <label className="rp-l">How many people<input className="v4-input" inputMode="numeric" value={f.people} onChange={e => setF(v => ({ ...v, people: e.target.value.replace(/\D/g, '') }))} /></label>
            <label className="rp-l">Who leads it<input className="v4-input" value={f.lead} maxLength={80} onChange={put('lead')} /></label>
          </div>
          <label className="rp-l">Agreed price<input className="v4-input" value={f.price} maxLength={120} onChange={put('price')} placeholder="Leave it empty until it’s agreed" /></label>
          <label className="rp-l">Notes for the team<textarea className="v4-input" rows={3} value={f.notes} maxLength={4000} onChange={put('notes')} /></label>
        </>}
        {same.length > 0 && <p className="rp-note" role="status">On the same days: {same.map(x => `${x.title} (${span(x)})`).join(', ')}.</p>}
        {error && <p className="rp-bad" role="alert">{error}</p>}
        {sure && <p className="rp-note" role="alert">This opens the days again{r?.status === 'confirmed' && !onEvent ? ' and takes it off the public calendar' : ''}. The people booked for it keep their stays.</p>}
        <div className="rp-acts">
          {r?.itemId && <Button variant="quiet" disabled={busy} onClick={() => (sure ? void cancel() : setSure(true))}>{sure ? 'Yes, it’s cancelled' : 'It’s cancelled'}</Button>}
          <Button variant="secondary" onClick={onClose} disabled={busy}>Close</Button>
          <Button onClick={() => void (onlyEvent ? (async () => {
            setBusy(true)
            const x = await write(null, whole)
            if (!x.ok) { setBusy(false); return setError(x.error) }
            onSaved(`${r!.title} is saved`, () => write(null, r!.whole))
          })() : save())} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </ModalShell>
  )
}

/** In the add and move windows: these nights belong to a retreat */
export function RetreatNote({ r, children }: { r: Pick<Retreat, 'title' | 'from' | 'last'>; children?: React.ReactNode }) {
  return <div className="rp-note" role="status"><p><b translate="no">{r.title}</b> has the whole place, {span(r)}.</p>{children}</div>
}
