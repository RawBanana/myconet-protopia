/**
 * Who could sleep where (Roux, 29 Dec 2026).
 * This works out what is possible: a free bed for someone without one, or fewer room changes for someone who has to
 * move about, also when that takes swapping the rooms of people who haven't arrived. Every answer it gives keeps to the
 * rules below, so whoever picks between them (the AI in match-server.ts, or a person) can't pick a wrong one, and the
 * database checks again when it is made (public.room_suggestion_apply).
 *
 * The aim: as few room changes for each person as possible, looking at every stay together.
 *
 * Rules: nobody's dates change here (other dates are only said, to ask the guest); a guest who gives way gets one room
 * of the same kind for their whole stay; never someone who is here, shares a room, has a whole house to themselves or was marked "keep their room"; never another
 * kind of dorm; nights already slept stay as they were. No imports with values, so node --test can run it.
 */
import type { Leg } from './rooms'

/** kind: rooms of one kind can stand in for each other (D1, D2, R). A whole house is a kind of its own */
export interface MatchRoom { id: string; name: string; kind: string; capacity: number; active: boolean }
export interface MatchStay {
  id: string; legs: Leg[]; people: number
  /** On site: the bed they are in is theirs, only what is ahead can change */
  here: boolean
  keep: boolean
  /** Approved and not paid: until when the room is held for them */
  heldUntil: string | null
}
/** A room taken by a booking with no stay on it */
export interface Block { item: string; from: string; to: string }
export interface World { today: string; rooms: MatchRoom[]; stays: MatchStay[]; blocks: Block[] }
export interface Move { stay: string; was: Leg[]; now: Leg[] }
export interface Option {
  /** The person it is for first, then whoever gives way */
  moves: Move[]
  /** Times they change rooms from here on, after this */
  changes: number
  others: number
  /** Nights in another kind of room than they want */
  offNights: number
  score: number
}
export interface Answer {
  /** best: options, the best first. fine: nothing better than now. none: no bed. kind: nobody said what kind of room */
  state: 'best' | 'fine' | 'none' | 'kind'
  options: Option[]
  /** The room changes they have now */
  changesNow: number
  /** It would be better still if this guest, who hasn't paid, doesn't come */
  wait: { stay: string; until: string; changes: number } | null
  /** Other dates that would save a room change: only something to ask that guest, never made from here */
  dates: { stay: string; from: string; to: string; changes: number } | null
}

/** Most people who may be asked to take another room for one person's sake */
const MOST = 3
/** A change is only worth suggesting when it is clearly better */
const WORTH = 5

interface Taken { item: string; from: string; to: string; stay: string | null }
const meets = (a: { from: string; to: string }, b: { from: string; to: string }) => a.from < b.to && b.from < a.to
const nights = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000)
const joined = (legs: Leg[]) => legs.reduce<Leg[]>((out, l) => {
  const last = out[out.length - 1]
  if (l.from >= l.to) return out
  if (last && last.item === l.item && last.to === l.from) last.to = l.to
  else out.push({ item: l.item, from: l.from, to: l.to })
  return out
}, [])

/** The part of a stay that can still change, and the part that can't */
function split(s: MatchStay, today: string) {
  const start = s.here && s.legs.length && s.legs[0].from < today ? today : s.legs[0]?.from ?? today
  return { start, end: s.legs[s.legs.length - 1]?.to ?? start,
    past: joined(s.legs.filter(l => l.from < start).map(l => ({ ...l, to: l.to < start ? l.to : start }))),
    ahead: joined(s.legs.filter(l => l.to > start).map(l => ({ ...l, from: l.from > start ? l.from : start }))) }
}

/** The kind of room someone has for most of their nights */
export function kindOfStay(s: MatchStay, rooms: MatchRoom[]): string | null {
  const n = new Map<string, number>()
  for (const l of s.legs) {
    const k = rooms.find(r => r.id === l.item)?.kind
    if (k) n.set(k, (n.get(k) ?? 0) + nights(l.from, l.to))
  }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/** Beside someone in the same room on some night: moving one means asking both, so nobody here is touched */
export const sharesRoom = (s: MatchStay, stays: MatchStay[]) => s.legs.some(l => l.item && stays.some(o => o.id !== s.id && o.legs.some(m => m.item === l.item && meets(l, m))))

/**
 * The best rooms for one person. `want` is the kind of room they should have; left out, the kind they have for most of
 * their nights. `asked`: someone asked for this, so a small gain counts too.
 */
export function matchRooms(world: World, id: string, opts: { want?: string | null; asked?: boolean } = {}): Answer {
  const first = solve(world, id, opts)
  if (first.state === 'kind') return first
  // Would it be simpler without someone who hasn't paid and whose hold ends within a week?
  let wait: Answer['wait'] = null
  const now = first.options[0]?.score ?? (first.state === 'none' ? Infinity : first.scoreNow)
  const week = new Date(Date.parse(world.today) + 7 * 86400000).toISOString().slice(0, 10)
  for (const s of world.stays) {
    if (s.id === id || s.here || !s.heldUntil || s.heldUntil > week) continue
    const without = solve({ ...world, stays: world.stays.filter(x => x.id !== s.id) }, id, opts).options[0]
    if (without && without.score + WORTH <= now && (!wait || without.changes < wait.changes)) wait = { stay: s.id, until: s.heldUntil, changes: without.changes }
  }
  return { state: first.state, options: first.options, changesNow: first.changesNow, wait, dates: otherDates(world, id, opts, first) }
}

/** The most days a guest could be asked to come later or leave earlier */
const DAYS = 5
const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)

/** Would a few days less for one guest, them or someone else still to arrive, save a room change? The fewest days win */
function otherDates(world: World, id: string, opts: { want?: string | null; asked?: boolean }, first: Answer): Answer['dates'] {
  const me = world.stays.find(s => s.id === id), have = first.state === 'none' ? Infinity : first.options[0]?.changes ?? first.changesNow
  if (!me || !have) return null
  const kind = opts.want ?? kindOfStay(me, world.rooms), inKind = new Set(world.rooms.filter(r => r.kind === kind).map(r => r.id))
  const a = me.legs[0].from, z = me.legs[me.legs.length - 1].to
  const asked = world.stays.filter(s => !sharesRoom(s, world.stays) && (s.id === id || (s.legs.length === 1 && inKind.has(s.legs[0].item ?? '') && meets(s.legs[0], { from: a, to: z }))))
  for (let n = 1; n <= DAYS; n++) {
    let best: Answer['dates'] = null
    for (const s of asked) {
      const from = s.legs[0].from, to = s.legs[s.legs.length - 1].to
      if (nights(from, to) < n * 3) continue
      const tries = [{ from, to: shift(to, -n) }, ...(s.here || from <= world.today ? [] : [{ from: shift(from, n), to }])]
      for (const t of tries) {
        if (t.to <= world.today) continue
        const legs = s.legs.map(l => ({ ...l, from: l.from < t.from ? t.from : l.from, to: l.to > t.to ? t.to : l.to })).filter(l => l.from < l.to)
        const w = solve({ ...world, stays: world.stays.map(x => (x.id === s.id ? { ...x, legs } : x)) }, id, opts)
        const changes = w.options[0]?.changes ?? (w.state === 'fine' ? w.changesNow : Infinity)
        if (changes < have && (!best || changes < best.changes)) best = { stay: s.id, ...t, changes }
      }
    }
    if (best) return best
  }
  return null
}

function solve(world: World, id: string, opts: { want?: string | null; asked?: boolean }): Answer & { scoreNow: number } {
  const me = world.stays.find(s => s.id === id)
  const nothing = { options: [], changesNow: 0, wait: null, dates: null, scoreNow: 0 }
  if (!me || !me.legs.length) return { ...nothing, state: 'fine' }
  const room = new Map(world.rooms.map(r => [r.id, r]))
  const want = opts.want ?? kindOfStay(me, world.rooms)
  if (!want) return { ...nothing, state: 'kind' }
  const { start, end, past, ahead } = split(me, world.today)
  if (start >= end || sharesRoom(me, world.stays)) return { ...nothing, state: 'fine' }

  const taken: Taken[] = [
    ...world.blocks.map(b => ({ ...b, stay: null })),
    ...world.stays.filter(s => s.id !== id).flatMap(s => s.legs.filter(l => l.item).map(l => ({ item: l.item!, from: l.from, to: l.to, stay: s.id }))),
  ]
  const gives = new Map<string, boolean>()
  const mayMove = (sid: string | null) => {
    if (!sid) return false
    if (!gives.has(sid)) {
      const s = world.stays.find(x => x.id === sid)!
      const kind = s.legs.length === 1 && s.legs[0].item ? room.get(s.legs[0].item)?.kind : null
      gives.set(sid, !!kind && !s.here && !s.keep && s.legs[0].from > world.today && world.rooms.filter(r => r.kind === kind).length > 1 && !sharesRoom(s, world.stays))
    }
    return gives.get(sid)!
  }
  const fits = (r: MatchRoom, people: number) => r.active && r.capacity >= people

  /** Everyone in `queue` lost their room: another of the same kind for each, never touching anyone twice. Null: not possible */
  function settle(queue: Taken[], state: Taken[], done: Taken[], touched: Set<string>, most: number): Taken[] | null {
    if (!queue.length) return done
    const [g, ...rest] = queue
    const was = room.get(g.item)!, s = world.stays.find(x => x.id === g.stay)!
    let best: Taken[] | null = null
    for (const r of world.rooms) {
      if (r.id === g.item || r.kind !== was.kind || !fits(r, s.people)) continue
      const hit = state.filter(t => t.item === r.id && meets(t, g))
      if (touched.size + hit.length > most || hit.some(t => !mayMove(t.stay) || touched.has(t.stay!))) continue
      const next = settle([...rest, ...hit], [...state.filter(t => !hit.includes(t)), { ...g, item: r.id }], [...done, { ...g, item: r.id }], new Set([...touched, ...hit.map(t => t.stay!)]), most)
      if (next && (!best || next.length < best.length)) best = next
      if (best && best.length === touched.size) break
    }
    return best
  }

  // Changing rooms while they are here is a real move; before they arrive the first room is only a name
  const score = (legs: Leg[], others: number) => {
    const changes = legs.length - 1 + (me.here && past.length > 0 && past[past.length - 1].item !== legs[0].item ? 1 : 0)
    const off = legs.reduce((n, l) => n + (l.item && room.get(l.item)?.kind !== want ? nights(l.from, l.to) : 0), 0)
    const without = legs.reduce((n, l) => n + (l.item ? 0 : nights(l.from, l.to)), 0)
    // Empty nights too few to sell, left between them and someone else
    const gaps = legs.reduce((n, l) => n + (l.item ? taken.filter(t => t.item === l.item).reduce((m, t) => {
      const g = t.to <= l.from ? nights(t.to, l.from) : t.from >= l.to ? nights(l.to, t.from) : 0
      return m + (g > 0 && g < 7 ? 1 : 0)
    }, 0) : 0), 0)
    return { changes, off, score: changes * 10 + others * 3 + (off ? 8 + off * 0.3 : 0) + (without ? 100 + without : 0) + gaps * 0.2 }
  }
  const now = score(ahead, 0)
  const unbooked = ahead.some(l => !l.item)

  const mine = new Set(ahead.map(l => l.item))
  const wanted = world.rooms.filter(r => r.kind === want && fits(r, me.people))
  // Another kind only when they have it already for part of the stay, and only a bed that is free
  const otherKinds = new Set(ahead.map(l => (l.item ? room.get(l.item)?.kind : null)).filter(k => k && k !== want))
  const spare = world.rooms.filter(r => otherKinds.has(r.kind) && fits(r, me.people)).sort((a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)))
  const freeFor = (list: MatchRoom[], from: string, to: string) => list.find(r => !taken.some(t => t.item === r.id && meets(t, { from, to })))

  const cuts = [...new Set([...taken.filter(t => wanted.some(r => r.id === t.item)).flatMap(t => [t.from, t.to]), ...ahead.map(l => l.from)])].filter(d => d > start && d < end).sort()
  const plans: Leg[][] = wanted.map(r => [{ item: r.id, from: start, to: end }])
  const whole = freeFor(spare, start, end)
  if (whole) plans.push([{ item: whole.id, from: start, to: end }])
  for (const d of cuts) {
    const a = [...wanted, freeFor(spare, start, d)].filter(r => !!r), b = [...wanted, freeFor(spare, d, end)].filter(r => !!r)
    for (const x of a) for (const y of b) if (x.id !== y.id) plans.push([{ item: x.id, from: start, to: d }, { item: y.id, from: d, to: end }])
  }

  // The best for each number of people who give way
  const best = new Map<number, Option>()
  const scored = plans.map(legs => ({ legs, s: score(legs, 0) })).sort((x, y) => x.s.score - y.s.score)
  let top = opts.asked ? now.score - 0.5 : now.score - WORTH
  if (unbooked) top = Math.min(top, 99)
  for (const { legs, s } of scored) {
    if (s.score > top) break
    // Never more nights in a lesser kind of room to save a move
    if (s.off > now.off) continue
    const hit = taken.filter(t => legs.some(l => l.item === t.item && meets(l, t)))
    if (hit.length > MOST || hit.some(t => !mayMove(t.stay))) continue
    const state = [...taken.filter(t => !hit.includes(t)), ...legs.map(l => ({ item: l.item!, from: l.from, to: l.to, stay: id }))]
    let moved: Taken[] | null = null
    for (let most = hit.length; most <= MOST && !moved; most++) {
      const total = s.score + most * 3
      if (total > top || (best.get(most)?.score ?? Infinity) <= total) continue
      moved = settle(hit, state, [], new Set(hit.map(t => t.stay!)), most)
    }
    if (!moved) continue
    const total = s.score + moved.length * 3
    if (total > top || (best.get(moved.length)?.score ?? Infinity) <= total) continue
    best.set(moved.length, { changes: s.changes, others: moved.length, offNights: s.off, score: total,
      moves: [{ stay: id, was: joined(me.legs), now: joined([...past, ...legs]) }, ...moved.map(t => ({ stay: t.stay!, was: joined(world.stays.find(x => x.id === t.stay)!.legs), now: [{ item: t.item, from: t.from, to: t.to }] }))] })
  }
  const options = [...best.values()].sort((a, b) => a.score - b.score)
    // One that moves more people has to give the person something for it
    .filter((o, i, all) => !all.slice(0, i).some(x => x.others <= o.others && x.changes <= o.changes && x.offNights <= o.offNights)).slice(0, 3)
  return { state: options.length ? 'best' : unbooked ? 'none' : 'fine', options, changesNow: now.changes, wait: null, dates: null, scoreNow: now.score }
}

export type Mode = 'auto' | 'ask' | 'off'
export type Kind = 'give' | 'later' | 'here'
/** give: a bed for someone who has none and hasn't arrived. later: rooms change before anyone arrives. here: someone on site */
export const kindOfChange = (o: Option, s: MatchStay): Kind => (s.here ? 'here' : o.others === 0 && o.moves[0].was.every(l => !l.item) ? 'give' : 'later')

/** The same people in the same rooms: the same suggestion */
export const movesKey = (moves: Move[]) => JSON.stringify(moves.map(m => [m.stay, ...m.now.map(l => `${l.item}|${l.from}|${l.to}`)]).sort((a, b) => a[0].localeCompare(b[0])))
export const planKey = (legs: Leg[]) => joined(legs).map(l => `${l.item ?? ''}|${l.from}|${l.to}`).join(',')
