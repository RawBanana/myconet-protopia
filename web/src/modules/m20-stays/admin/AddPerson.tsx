'use client'

/**
 * "Add someone" on the calendar and a person's page (Roux, 28 Dec 2026: "add people directly in here, existing people who
 * are on the portal, but also people who are not necessarily on the portal yet"). Someone new needs only a name: no
 * account, no email. They get a stay with its dates, and a room if one is picked. Nobody is written to.
 */
import { useEffect, useMemo, useState } from 'react'
import { ModalShell } from '@/core/components/ModalShell'
import { Button } from '@/core/components/v4'
import { GUEST_TYPE_LABEL, type GuestType } from '../lib/guest-type'
import { othersIn } from '../lib/rooms'
import { wholeHit, type Retreat } from '../lib/retreats'
import { RetreatNote } from './Retreats'
import { ROOM_GROUPS } from '../lib/room-group'
import { addDays, dates } from '../lib/show'
import { addStay, loadPortalPeople, loadRooms, type RoomsNow } from './rooms-client'
import '../rooms.css'

const TYPES: GuestType[] = ['guest', 'volunteer', 'digital_nomad', 'apprentice', 'event', 'team', 'staff']
/** Without a leaving day the bed is held this long, and the stay is open-ended (public.stay_add) */
const OPEN_NIGHTS = 30

export function AddPerson({ start, today, retreats, onClose, onDone }: {
  /** What was clicked: a free night in a room, or a person */
  start: { item?: string | null; day?: string; out?: string; type?: GuestType; person?: { profileId: string | null; name: string; phone?: string; email?: string } }
  /** The retreats ahead: on the nights of one with the whole place it asks if they come for it */
  retreats?: Retreat[]
  today: string; onClose: () => void; onDone: (d: { text: string; stayId: string; name: string }) => void
}) {
  const [now, setNow] = useState<RoomsNow | null>(null)
  const [people, setPeople] = useState<{ id: string; name: string }[] | null>(null)
  const [q, setQ] = useState('')
  const [who, setWho] = useState<{ profileId: string | null; name: string } | null>(start.person ?? null)
  const [inD, setIn] = useState(start.day ?? today)
  const [outD, setOut] = useState(start.out ?? '')
  const [item, setItem] = useState(start.item ?? '')
  const [type, setType] = useState<GuestType>(start.type ?? 'guest')
  const [phone, setPhone] = useState(start.person?.phone ?? '')
  const [email, setEmail] = useState(start.person?.email ?? '')
  const [share, setShare] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; isNew?: boolean } | null>(null)
  const fixed = !!start.person

  useEffect(() => {
    let live = true
    const bad = (e: unknown) => { if (live) setError({ text: e instanceof Error ? e.message : String(e) }) }
    loadRooms(addDays(inD < today ? inD : today, -1)).then(x => { if (live) setNow(x) }, bad)
    if (!fixed) loadPortalPeople().then(x => { if (live) setPeople(x) }, bad)
    return () => { live = false }
    // Once, when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const name = q.trim().replace(/\s+/g, ' ')
  const found = useMemo(() => {
    const words = name.toLowerCase().split(' ').filter(Boolean)
    return words.length ? (people ?? []).filter(p => words.every(w => p.name.toLowerCase().includes(w))).slice(0, 6) : []
  }, [people, name])
  const out = outD || addDays(inD > today ? inD : today, OPEN_NIGHTS)
  const datesOk = !!inD && inD < out && out > today
  const others = item && now && datesOk ? othersIn([{ item, from: inD, to: out }], null, now.beds)[0]?.people ?? [] : []
  const room = now?.rooms.find(r => r.id === item)
  const theirs = datesOk && type !== 'event' && type !== 'team' && type !== 'staff' ? wholeHit(retreats ?? [], inD, out) : null
  const canShare = (room?.capacity ?? 1) > 1 && others.every(p => p.stayId)

  async function save(isNew = false) {
    if (!who) return
    setBusy(true); setError(null)
    const r = await addStay({ name: who.profileId ? null : who.name, profileId: who.profileId, item: item || null, checkIn: inD, checkOut: outD || null, type, share, phone: phone.trim(), email: email.trim(), isNew: isNew || (fixed && !who.profileId) })
    if (!r.ok) { setBusy(false); setError({ text: r.error, isNew: r.hint === 'new' }); return }
    onDone({ stayId: r.data.stay, name: r.data.name, text: `Added ${r.data.name}, ${dates(r.data.check_in, r.data.check_out)}${room ? `, in ${room.short}` : ''}` })
  }

  return (
    <ModalShell title={fixed ? `Give ${start.person!.name} a stay` : 'Add someone'} onClose={onClose} maxWidth={480}>
      <div className="rp">
        {who ? (!fixed && <div className="rp-who"><span>{who.name}{!who.profileId && <span className="rp-quiet"> · new, not on the portal</span>}</span><Button size="sm" variant="quiet" onClick={() => { setWho(null); setError(null) }}>Change</Button></div>) : <>
          <label className="rp-l">Who
            <input className="v4-input" value={q} autoFocus autoComplete="off" placeholder="A name" onChange={e => setQ(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && name.length > 1) { e.preventDefault(); setWho(found.length === 1 ? { profileId: found[0].id, name: found[0].name } : found.length ? null : { profileId: null, name }) } }} />
          </label>
          {name.length > 1 && (
            <ul className="rp-found">
              {found.map(p => <li key={p.id}><button type="button" onClick={() => setWho({ profileId: p.id, name: p.name })}>{p.name}<small>on the portal</small></button></li>)}
              <li><button type="button" onClick={() => setWho({ profileId: null, name })}>Add “{name}”<small>{people ? 'someone new' : 'looking for them on the portal…'}</small></button></li>
            </ul>
          )}
        </>}
        <div className="rp-two">
          <label className="rp-l">Arrives<input className="v4-input" type="date" value={inD} onChange={e => setIn(e.target.value)} /></label>
          <label className="rp-l">Leaves<input className="v4-input" type="date" value={outD} min={inD ? addDays(inD, 1) : undefined} onChange={e => setOut(e.target.value)} /></label>
        </div>
        {!outD && <p className="rp-quiet">No leaving day: they stay on, and the bed is held to {dates(inD || today, out)} for now.</p>}
        {outD && !datesOk && <p className="rp-bad" role="alert">Leaving is after arriving, and after today.</p>}
        <div className="rp-two">
          <label className="rp-l">Room
            <select className="v4-select" value={item} onChange={e => { setItem(e.target.value); setShare(false) }}>
              <option value="">{now ? 'No room yet' : 'Loading the rooms…'}</option>
              {now && ROOM_GROUPS.map(g => {
                const list = now.rooms.filter(r => r.group === g && r.active)
                return list.length ? <optgroup key={g} label={g}>{list.map(r => {
                  const in_ = datesOk ? othersIn([{ item: r.id, from: inD, to: out }], null, now.beds)[0]?.people : undefined
                  return <option key={r.id} value={r.id}>{r.short === r.name ? r.name : `${r.short} · ${r.name}`}{in_ ? ` (${in_.map(p => p.name).join(', ')})` : ''}</option>
                })}</optgroup> : null
              })}
            </select>
          </label>
          <label className="rp-l">Comes as<select className="v4-select" value={type} onChange={e => setType(e.target.value as GuestType)}>{TYPES.map(t => <option key={t} value={t}>{GUEST_TYPE_LABEL[t] ?? t}</option>)}</select></label>
        </div>
        {theirs && <RetreatNote r={theirs}><Button size="sm" variant="secondary" onClick={() => setType('event')}>They come for it</Button></RetreatNote>}
        {others.length > 0 && (
          <div className="rp-note" role="status">
            <p><b>{room?.short}</b> has {others.map(p => `${p.name} (${dates(p.from, p.to)})`).join(', ')}.</p>
            {canShare ? <label className="rp-check"><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} />They share the room</label> : <p>Pick another bed, or other dates.</p>}
          </div>
        )}
        {who && !who.profileId && (!fixed || start.person?.phone !== undefined) && (
          <details className="rp-more">
            <summary>Phone and email, if you have them</summary>
            <div className="rp-two">
              <label className="rp-l">Phone<input className="v4-input" type="tel" value={phone} placeholder="+506…" onChange={e => setPhone(e.target.value)} /></label>
              <label className="rp-l">Email<input className="v4-input" type="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
            </div>
          </details>
        )}
        <p className="rp-quiet">No price is set and nobody is written to. Agree the price on their stay.</p>
        {error && <p className="rp-bad" role="alert">{error.text}</p>}
        <div className="rp-acts">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          {error?.isNew ? <Button onClick={() => void save(true)} disabled={busy}>They’re someone new</Button>
            : <Button onClick={() => void save()} disabled={busy || !who || !datesOk || (others.length > 0 && (!canShare || !share))}>{busy ? 'Adding…' : 'Add to the calendar'}</Button>}
        </div>
      </div>
    </ModalShell>
  )
}
