'use client'

/**
 * "Move Mia": the window that asks before a stay changes rooms or dates (Roux, 28 Dec 2026: "drag and drop and it has
 * like confirmations"). A drag on the calendar opens it filled in; the side panel, the stay page and a person's page open
 * it from a button, so dragging is never the only way. It shows the room plan as it will be, who else is there on
 * those nights, and saves only on its button. Nobody is written to.
 */
import { useEffect, useState } from 'react'
import { ModalShell } from '@/core/components/ModalShell'
import { useRouter } from 'next/navigation'
import { Button, Icon } from '@/core/components/v4'
import { addDays, dates, day, daysBetween } from '../lib/show'
import { GapWords, hasGap, NightStrip } from './RoomFit'
import { fitIn, othersIn, planEnds, planMove, samePlan, worst, type Leg } from '../lib/rooms'
import { BOOKED, type Stage } from '../lib/stages'
import { wholeHit, type Retreat } from '../lib/retreats'
import { RetreatNote } from './Retreats'
import { ROOM_GROUPS } from '../lib/room-group'
import { loadRooms, setRooms, type RoomsNow } from './rooms-client'
import '../rooms.css'
import { tr } from '@/core/i18n/current'

export interface Mover { stayId: string; name: string; stage: Stage; legs: Leg[] }
/** move: to another room, from a day; split: opens on the day to change on. plan: exactly this plan (dates dragged) */
export type MoveStart = { kind: 'move'; item?: string | null; leg?: number; day?: string; split?: boolean
  /** One part of a stay cut on the calendar: exactly these nights; `edge` is the end the cut is on */
  span?: { from: string; to: string; edge: 'from' | 'to' } } | { kind: 'plan'; next: Leg[] }
/** A day left to change rooms on */
const splittable = (who: Mover, today: string) => {
  const out = who.legs[who.legs.length - 1].to
  return daysBetween(who.stage === 'on_site' && who.legs[0].from < today ? addDays(today, -1) : who.legs[0].from, out) > 1
}
export interface Done { text: string; stayId: string; name: string; was: Leg[] }

export function MoveDialog({ who, start, today, retreats, onClose, onDone }: { who: Mover; start: MoveStart; today: string; retreats?: Retreat[]; onClose: () => void; onDone: (d: Done) => void }) {
  const { legs } = who
  const checkIn = legs[0].from, checkOut = legs[legs.length - 1].to
  const booked = BOOKED.includes(who.stage), here = who.stage === 'on_site' && checkIn < today && today < checkOut
  const [now, setNow] = useState<RoomsNow | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [share, setShare] = useState(false)
  // Move: which room and which part. Someone already here moves from today on unless told otherwise
  const move = start.kind === 'move' ? start : null
  const leg = legs[move?.leg ?? 0]
  const [item, setItem] = useState<string | null | undefined>(move?.item)
  const [part, setPart] = useState<'all' | 'leg' | 'from'>(move?.span || move?.split ? 'from' : legs.length > 1 && move?.leg !== undefined ? (here && leg.from < today && today < leg.to ? 'from' : 'leg') : here ? 'from' : 'all')
  const grabbed = move?.day && move.day > leg.from && move.day < leg.to ? move.day : null
  const [from, setFrom] = useState(move?.span?.from ?? (here ? today : grabbed ?? (daysBetween(checkIn, checkOut) > 1 ? move?.split ? addDays(checkIn, Math.max(1, Math.floor(daysBetween(checkIn, checkOut) / 2))) : addDays(checkIn, 1) : checkIn)))
  const [back, setBack] = useState(move?.span && move.span.to < checkOut ? move.span.to : '')
  // The slider under the drawing moves the day they change: the start of the part that moves, or its end
  const edge = move?.span?.edge ?? 'from'
  // Days to move on in one tap: today for someone here, and the day the bar was picked up by
  const days = move?.span || move?.split ? [] : [...new Set([here ? today : null, grabbed])].filter(d => d !== null)
  // Dates
  const [inD, setIn] = useState(start.kind === 'plan' ? start.next[0].from : checkIn)
  const [outD, setOut] = useState(start.kind === 'plan' ? start.next[start.next.length - 1].to : checkOut)

  useEffect(() => {
    let live = true
    loadRooms(checkIn < inD ? checkIn : inD).then(x => { if (live) setNow(x) }, e => { if (live) setError(e instanceof Error ? e.message : String(e)) })
    return () => { live = false }
    // Once: the whole stay and everything after it is read
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const span = part === 'all' ? { from: checkIn, to: checkOut } : part === 'leg' ? { from: leg.from, to: leg.to } : { from, to: back || checkOut }
  const spanOk = span.from >= checkIn && span.to <= checkOut && span.from < span.to
  const next: Leg[] | null = start.kind === 'plan' ? (inD && outD && inD < outD ? planEnds(start.next, inD, outD) : null) : item === undefined || !spanOk ? null : planMove(legs, item, span.from, span.to)
  const room = (id: string | null) => (id ? now?.rooms.find(r => r.id === id) : undefined)
  const label = (id: string | null) => { const r = room(id); return !id ? 'No room' : r ? (r.short === r.name ? r.name : `${r.short} · ${r.name}`) : 'Room' }

  // Who else is there. People they already share with are named, not asked about again
  const others = (() => {
    if (!next || !now || !booked) return { fresh: [], known: [] as string[] }
    const all = othersIn(next, who.stayId, now.beds), before = othersIn(legs, who.stayId, now.beds)
    const known = new Set(before.flatMap(b => b.people.map(p => `${b.item}|${p.stayId}`)))
    return {
      fresh: all.map(x => ({ ...x, people: x.people.filter(p => !known.has(`${x.item}|${p.stayId}`)) })).filter(x => x.people.length),
      known: [...new Set(all.flatMap(x => x.people.filter(p => known.has(`${x.item}|${p.stayId}`)).map(p => p.name)))],
    }
  })()
  const full = others.fresh.filter(x => (room(x.item)?.capacity ?? 1) < 2 || x.people.some(p => !p.stayId))
  // As many as it has places already: said, but it's the team's call
  const crowded = others.fresh.filter(x => (next ?? []).some(l => l.item === x.item && worst(fitIn(x.item, l.from, l.to, who.stayId, now?.beds ?? [], room(x.item)?.capacity ?? 1)) === 'full'))
  const canShare = others.fresh.length > 0 && full.length === 0
  const onlyDates = start.kind === 'plan'
  const late = who.stage === 'on_site' && next && next[0].from > today
  const same = next && samePlan(next, legs)
  // New nights of theirs that a retreat has: said, and the team decides
  const theirs = next && !same ? wholeHit(retreats ?? [], next[0].from, next[next.length - 1].to, { from: checkIn, to: checkOut }) : null
  const ready = !!next && !same && !late && !!now && full.length === 0 && (!canShare || share)

  // The drawing: the rooms they have and get, and the days the change can fall on, counted from their arrival
  const stripRooms = [...new Set([...legs.map(l => l.item), ...(next ?? []).map(l => l.item)])].map(id => ({ id, label: id ? room(id)?.short ?? '' : 'No room', capacity: room(id)?.capacity ?? 1 }))
  const total = daysBetween(checkIn, checkOut), cutDay = edge === 'to' ? back : from
  const cutLo = edge === 'to' ? daysBetween(checkIn, from) + 1 : here ? daysBetween(checkIn, today) : 1
  const cutHi = edge === 'to' || !back ? total - 1 : daysBetween(checkIn, back) - 1
  // What the change leaves behind: nights without a room, empty nights beside theirs, and nights that come free
  const changed = (next ?? []).filter(l => l.item && !legs.some(o => o.item === l.item && o.from === l.from && o.to === l.to) && !!now && hasGap(l.item, l.from, l.to, who.stayId, now.beds))
  const homeless = (next ?? []).filter(l => !l.item)
  const freed = next && !same && now ? legs.filter(o => o.item).flatMap(o => {
    let left: { from: string; to: string }[] = [{ from: o.from, to: o.to }]
    for (const l of next.filter(l => l.item === o.item)) left = left.flatMap(x => [{ from: x.from, to: l.from < x.to ? l.from : x.to }, { from: l.to > x.from ? l.to : x.from, to: x.to }].filter(y => y.from < y.to))
    return left.filter(x => !othersIn([{ item: o.item, ...x }], who.stayId, now.beds).length).map(x => ({ item: o.item, ...x }))
  }) : []

  async function save() {
    if (!next) return
    setBusy(true); setError('')
    const r = await setRooms(who.stayId, next, share)
    if (!r.ok) { setBusy(false); setError(r.error); return }
    const last = next[next.length - 1]
    onDone({ stayId: who.stayId, name: who.name, was: r.data.was,
      text: onlyDates ? `${who.name}: ${dates(checkIn, checkOut)} → ${dates(next[0].from, last.to)}`
        : `${who.name} ${item ? `sleeps in ${room(item)?.short ?? 'another room'}` : 'has no room'}, ${dates(span.from, span.to)}` })
  }

  return (
    <ModalShell title={onlyDates ? `Change ${who.name}’s dates?` : move?.split || move?.span ? `Split ${who.name}’s stay` : `Move ${who.name}`} onClose={onClose} maxWidth={480}>
      <div className="rp">
        {start.kind === 'move' ? <>
          <label className="rp-l">Room
            <select className="v4-select" value={item === undefined ? '' : item ?? 'none'} onChange={e => { setItem(e.target.value === 'none' ? null : e.target.value); setShare(false) }}>
              {item === undefined && <option value="">{now ? 'Pick a room' : 'Loading the rooms…'}</option>}
              {!now && item && <option value={item}>…</option>}
              {now && ROOM_GROUPS.map(g => {
                const list = now.rooms.filter(r => r.group === g && (r.active || r.id === item))
                return list.length ? <optgroup key={g} label={g}>{list.map(r => {
                  const in_ = spanOk && booked ? othersIn([{ item: r.id, ...span }], who.stayId, now.beds)[0]?.people : undefined
                  return <option key={r.id} value={r.id}>{label(r.id)}{in_ ? ` (${worst(fitIn(r.id, span.from, span.to, who.stayId, now.beds, r.capacity)) === 'full' ? tr('taken') : tr('with')}: ${in_.map(p => p.name).join(', ')})` : ''}</option>
                })}</optgroup> : null
              })}
              <option value="none">No room yet</option>
            </select>
          </label>
          {booked && daysBetween(checkIn, checkOut) > 1 && (
            <div className="rp-pick" role="radiogroup" aria-label="Which nights">
              <button type="button" role="radio" aria-checked={part === 'all'} onClick={() => setPart('all')}>The whole stay</button>
              {legs.length > 1 && move?.leg !== undefined && <button type="button" role="radio" aria-checked={part === 'leg'} onClick={() => setPart('leg')}>{dates(leg.from, leg.to)}</button>}
              {days.map(d => <button key={d} type="button" role="radio" aria-checked={part === 'from' && from === d} onClick={() => { setPart('from'); setFrom(d) }}>From {d === today ? 'today' : day(d)}</button>)}
              {days.length === 0 && <button type="button" role="radio" aria-checked={part === 'from'} onClick={() => setPart('from')}>Split the stay</button>}
            </div>
          )}
          {part === 'from' && booked && (
            <div className="rp-two">
              <label className="rp-l">They move on<input className="v4-input" type="date" value={from} min={checkIn} max={addDays(checkOut, -1)} onChange={e => setFrom(e.target.value)} /></label>
              <label className="rp-l">Back again on<input className="v4-input" type="date" value={back} min={from ? addDays(from, 1) : undefined} max={addDays(checkOut, -1)} onChange={e => setBack(e.target.value)} /></label>
            </div>
          )}
          {part === 'from' && !spanOk && <p className="rp-bad" role="alert">Pick days between {day(checkIn)} and {day(checkOut)}.</p>}
        </> : (
          <div className="rp-two">
            <label className="rp-l">Arrives<input className="v4-input" type="date" value={inD} max={who.stage === 'on_site' ? today : undefined} onChange={e => setIn(e.target.value)} /></label>
            <label className="rp-l">Leaves<input className="v4-input" type="date" value={outD} min={inD ? addDays(inD, 1) : undefined} onChange={e => setOut(e.target.value)} /></label>
          </div>
        )}

        {now && booked && stripRooms.length > 0 && (
          <NightStrip rooms={stripRooms} was={legs} next={next ?? legs} stayId={who.stayId} name={who.name} beds={now.beds}>
            {start.kind === 'move' && part === 'from' && cutHi > cutLo && (
              <input type="range" className="rf-range" aria-label="The day they change rooms" min={0} max={daysBetween(checkIn, checkOut)}
                value={daysBetween(checkIn, cutDay || checkIn)} aria-valuetext={day(cutDay)}
                onChange={e => { const n = Math.max(cutLo, Math.min(cutHi, Number(e.target.value))), d = addDays(checkIn, n); if (edge === 'to') setBack(d); else setFrom(d) }} />
            )}
          </NightStrip>
        )}
        {next && !same && (
          <ul className="rp-plan" aria-label="The plan after this">
            {next.map(l => <li key={l.from}><b>{label(l.item)}</b><span>{dates(l.from, l.to)}<small>{daysBetween(l.from, l.to)} {daysBetween(l.from, l.to) === 1 ? 'night' : 'nights'}</small></span></li>)}
          </ul>
        )}
        {onlyDates && next && !same && <p className="rp-quiet">It was {dates(checkIn, checkOut)}. The agreed price doesn’t change: if it should, change it on the stay.</p>}
        {late && <p className="rp-bad" role="alert">{who.name} is here already, so they can’t arrive after today.</p>}
        {who.stage === 'on_site' && next && next[next.length - 1].to < today && <p className="rp-note">They left already: this marks them as Departed.</p>}
        {theirs && <RetreatNote r={theirs} />}
        {others.fresh.length > 0 && (
          <div className="rp-note" role="status">
            {others.fresh.map(x => <p key={x.item}><b>{room(x.item)?.short}</b> has {x.people.map(p => `${p.name} (${dates(p.from, p.to)})`).join(', ')}.</p>)}
            {canShare && crowded.map(x => <p key={x.item}><b>{room(x.item)?.short}</b> would have more people than places: it has {room(x.item)?.capacity}.</p>)}
            {canShare ? <label className="rp-check"><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} />They share the room</label>
              : <p>{full.some(x => x.people.some(p => !p.stayId)) ? 'That is a booking made in Bookings: change it there first.' : 'It’s a bed for one: pick another.'}</p>}
          </div>
        )}
        {booked && now && !same && (changed.length > 0 || freed.length > 0 || homeless.length > 0) && (
          <ul className="rf-left" aria-label="What it leaves">
            {homeless.map(l => <li key={`h${l.from}`} className="rp-bad">No room for {who.name}, {dates(l.from, l.to)}</li>)}
            {changed.map(l => <li key={`c${l.from}`}><b>{room(l.item)?.short}:</b> <GapWords item={l.item!} from={l.from} to={l.to} stayId={who.stayId} beds={now.beds} /></li>)}
            {freed.map(l => <li key={`f${l.item}${l.from}`}><b>{room(l.item)?.short}</b> comes free, {dates(l.from, l.to)}</li>)}
          </ul>
        )}
        {others.known.length > 0 && <p className="rp-quiet">Shares with {others.known.join(' and ')}, who {others.known.length > 1 ? 'keep' : 'keeps'} their own dates.</p>}
        {booked && !onlyDates && item && !same && <p className="rp-quiet">The agreed price doesn’t change with the room: if it should, change it on the stay.</p>}
        {!booked && start.kind === 'move' && <p className="rp-quiet">Not approved yet, so this is the room they’d get. Approving books it.</p>}
        {error && <p className="rp-bad" role="alert">{error}</p>}
        <div className="rp-acts">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} disabled={busy || !ready}>{busy ? 'Saving…' : onlyDates ? 'Change dates' : item === null ? 'Take out of the room' : 'Move'}</Button>
        </div>
      </div>
    </ModalShell>
  )
}

/**
 * "Move to another room" or "Give a room" (`dates`: "Change dates", `split`: "Split the stay"), with the window it opens and Undo after it: the same
 * way in the side panel, on the stay page and on a person's page.
 */
export function MoveButton({ who, today, dates: onlyDates = false, split = false, reload }: { who: Mover; today: string; dates?: boolean; split?: boolean; reload?: () => Promise<void> }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState<Done | null>(null)
  const [error, setError] = useState('')
  const again = async () => { await reload?.(); router.refresh() }
  async function undo() {
    if (!done) return
    const r = await setRooms(done.stayId, done.was, true)
    if (r.ok) setDone(null)
    else setError(r.error)
    await again()
  }
  if (!who.legs.length || (split && (!who.legs.some(l => l.item) || !BOOKED.includes(who.stage) || !splittable(who, today)))) return null
  return (
    <span className="rp-btn">
      <Button size="sm" variant="secondary" icon={onlyDates ? 'calendar' : 'bed'} onClick={() => { setDone(null); setError(''); setOpen(true) }}>{split ? 'Split the stay' : onlyDates ? 'Change dates' : who.legs.some(l => l.item) ? 'Move to another room' : 'Give a room'}</Button>
      {done && <span className="rp-quiet" role="status"><Icon name="check" size={14} /> {done.text} <button type="button" className="rp-undo" onClick={() => void undo()}>Undo</button></span>}
      {error && <span className="rp-bad" role="alert">{error}</span>}
      {open && <MoveDialog who={who} start={onlyDates ? { kind: 'plan', next: who.legs } : { kind: 'move', split }} today={today} onClose={() => setOpen(false)} onDone={d => { setOpen(false); setDone(d); void again() }} />}
    </span>
  )
}
