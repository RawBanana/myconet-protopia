import assert from 'node:assert/strict'
import { test } from 'node:test'
import { kindOfChange, matchRooms, movesKey, type MatchRoom, type MatchStay, type World } from './match-rooms.ts'

const rooms: MatchRoom[] = [
  ...[1, 2, 3].map(n => ({ id: `R${n}`, name: `Room ${n}`, kind: 'R', capacity: 2, active: true })),
  ...[1, 2].map(n => ({ id: `D1-${n}`, name: `Female ${n}`, kind: 'D1', capacity: 1, active: true })),
  ...[1, 2].map(n => ({ id: `D2-${n}`, name: `Male ${n}`, kind: 'D2', capacity: 1, active: true })),
  { id: 'GH', name: 'Glass house', kind: 'only:GH', capacity: 2, active: true },
]
const d = (n: number) => `2027-03-${String(n).padStart(2, '0')}`
const stay = (id: string, legs: [string | null, number, number][], more: Partial<MatchStay> = {}): MatchStay =>
  ({ id, legs: legs.map(([item, a, b]) => ({ item, from: d(a), to: d(b) })), people: 1, here: false, keep: false, heldUntil: null, ...more })
const world = (stays: MatchStay[], more: Partial<World> = {}): World => ({ today: d(1), rooms, stays, blocks: [], ...more })
const say = (a: ReturnType<typeof matchRooms>, i = 0) => (a.options[i]?.moves ?? []).map(m => `${m.stay}: ${m.now.map(l => `${l.item} ${Number(l.from.slice(8))}-${Number(l.to.slice(8))}`).join(', ')}`).join(' | ')

/** Nobody in the same bed twice, everyone keeps their nights, only allowed people moved */
function sound(w: World, moves: { stay: string; now: { item: string | null; from: string; to: string }[] }[]) {
  const after = w.stays.map(s => ({ id: s.id, before: s, legs: moves.find(m => m.stay === s.id)?.now ?? s.legs }))
  for (const s of after) {
    assert.equal(s.legs[0].from, s.before.legs[0].from); assert.equal(s.legs.at(-1)!.to, s.before.legs.at(-1)!.to)
    s.legs.slice(1).forEach((l, i) => assert.equal(l.from, s.legs[i].to))
    for (const l of s.legs) {
      for (const o of after) if (o.id !== s.id && l.item) assert.ok(!o.legs.some(m => m.item === l.item && m.from < l.to && l.from < m.to), `${s.id} and ${o.id} in ${l.item}`)
      for (const b of w.blocks) assert.ok(!(b.item === l.item && b.from < l.to && l.from < b.to), `${s.id} in a booked room`)
    }
  }
}

test('someone without a room gets a free one of the kind they asked for', () => {
  const w = world([stay('new', [[null, 5, 20]]), stay('a', [['R1', 3, 10]])])
  const a = matchRooms(w, 'new', { want: 'R' })
  assert.equal(say(a), 'new: R2 5-20')
  assert.equal(kindOfChange(a.options[0], w.stays[0]), 'give')
  assert.equal(matchRooms(w, 'new').state, 'kind')
})

test('never another kind of dorm, never a room too small, never one out of use', () => {
  const full = [stay('x', [['D1-1', 2, 28]], { here: false, keep: true }), stay('y', [['D1-2', 2, 28]], { keep: true })]
  assert.equal(matchRooms(world([stay('new', [[null, 5, 20]]), ...full]), 'new', { want: 'D1' }).state, 'none')
  assert.equal(matchRooms(world([stay('new', [[null, 5, 20]], { people: 2 })]), 'new', { want: 'D1' }).state, 'none')
  assert.equal(matchRooms(world([stay('new', [[null, 5, 20]])], { rooms: rooms.map(r => ({ ...r, active: r.kind !== 'R' })) }), 'new', { want: 'R' }).state, 'none')
})

test('four places become two, with three swaps before anyone arrives', () => {
  // The shape of a real January: one guest too many for the private rooms from the 18th
  const w = world([
    stay('jo', [['R2', 2, 6], ['R3', 6, 7], ['R1', 7, 18], ['D2-1', 18, 23]]),
    stay('ada', [['R3', 8, 29]]), stay('uma', [['R2', 6, 31]]), stay('nia', [['R1', 18, 30]]),
  ])
  const a = matchRooms(w, 'jo')
  assert.equal(a.state, 'best')
  assert.equal(a.options[0].changes, 1)
  assert.equal(a.changesNow, 3)
  sound(w, a.options[0].moves)
  assert.equal(a.options[0].moves[0].now[0].to, d(18))
  assert.equal(a.options[0].moves[0].now[1].item, 'D2-1')
  // Leaving on the 18th, or someone coming later, would save the last change: only something to ask
  assert.ok(a.dates && a.dates.changes === 0 && a.options.every(o => o.moves.every(m => m.now[0].from === w.stays.find(s => s.id === m.stay)!.legs[0].from)))
})

test('never into a dorm to save a move', () => {
  const w = world([stay('jo', [['R1', 5, 10], ['R2', 10, 20]]), ...['R1', 'R2', 'R3'].map((r, i) => stay(`k${i}`, r === 'R1' ? [[r, 10, 25]] : r === 'R2' ? [[r, 2, 10]] : [[r, 2, 25]], { keep: true }))])
  assert.equal(matchRooms(w, 'jo').state, 'fine')
})

test('and says so when someone who has not paid is in the way', () => {
  const w = world([
    stay('jo', [['R2', 2, 6], ['R3', 6, 7], ['R1', 7, 18], ['D2-1', 18, 23]]),
    stay('ada', [['R3', 8, 29]]), stay('uma', [['R2', 6, 31]]), stay('nia', [['R1', 18, 30]], { heldUntil: d(3) }),
  ])
  assert.deepEqual(matchRooms(w, 'jo').wait, { stay: 'nia', until: d(3), changes: 0 })
})

test('people here, sharing, kept, or in a whole house are never moved', () => {
  for (const more of [{ here: true }, { keep: true }]) {
    const w = world([stay('jo', [['R1', 5, 10], ['R2', 10, 20]]), stay('a', [['R1', 10, 25]], more), stay('b', [['R2', 2, 10]], more), stay('c', [['R3', 2, 25]], more)])
    assert.equal(matchRooms(w, 'jo').state, 'fine')
  }
  const shared = world([stay('jo', [['R1', 5, 10], ['R2', 10, 20]]), stay('a', [['R1', 10, 25]]), stay('a2', [['R1', 10, 20]]), stay('b', [['R2', 2, 10]]), stay('b2', [['R2', 3, 9]]), stay('c', [['R3', 2, 25]], { here: true })])
  assert.equal(matchRooms(shared, 'jo').state, 'fine')
  const w = world([stay('new', [[null, 5, 20]]), stay('g', [['GH', 10, 25]])])
  assert.equal(matchRooms(w, 'new', { want: 'only:GH' }).state, 'none')
})

test('someone here keeps the nights they slept, and only moves when it saves moves', () => {
  const w = world([stay('jo', [['R1', 1, 12], ['R2', 12, 16], ['R3', 16, 25]], { here: true }), stay('a', [['R1', 12, 20]])], { today: d(10) })
  const a = matchRooms(w, 'jo')
  assert.equal(say(a), 'jo: R1 1-25 | a: R2 12-20')
  sound(w, a.options[0].moves)
  assert.equal(kindOfChange(a.options[0], w.stays[0]), 'here')
})

test('a room booked without a stay is taken', () => {
  const w = world([stay('new', [[null, 5, 20]])], { blocks: ['R1', 'R2'].map(item => ({ item, from: d(6), to: d(8) })) })
  assert.equal(say(matchRooms(w, 'new', { want: 'R' })), 'new: R3 5-20')
})

test('one room all along is left alone', () => assert.equal(matchRooms(world([stay('jo', [['R1', 5, 20]])]), 'jo').state, 'fine'))

test('random houses: every answer is sound, and quick', () => {
  let seed = 7
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  const many: MatchRoom[] = [...Array(9)].map((_, i) => ({ id: `R${i}`, name: `Room ${i}`, kind: 'R', capacity: 2, active: true }))
  let found = 0, slow = 0
  for (let k = 0; k < 150; k++) {
    const stays: MatchStay[] = [], room = (item: string, a: number, b: number) => !stays.some(s => s.legs.some(l => l.item === item && l.from < d(b) && d(a) < l.to))
    for (let i = 0; i < 40; i++) { const a = 2 + rnd(24), b = Math.min(30, a + 3 + rnd(12)), r = `R${rnd(9)}`; if (room(r, a, b)) stays.push(stay(`s${i}`, [[r, a, b]], { keep: rnd(8) === 0 })) }
    stays.push(stay('new', [[null, 3 + rnd(5), 14 + rnd(12)]]))
    const w = world(stays, { rooms: many }), t = performance.now(), a = matchRooms(w, 'new', { want: 'R' })
    slow = Math.max(slow, performance.now() - t)
    for (const o of a.options) { found++; sound(w, o.moves); for (const m of o.moves.slice(1)) assert.equal(w.stays.find(s => s.id === m.stay)!.keep, false) }
    assert.equal(new Set(a.options.map(o => movesKey(o.moves))).size, a.options.length)
  }
  assert.ok(found > 50, `${found} found`)
  assert.ok(slow < 1500, `${slow} ms`)
  console.log(`# ${found} options, slowest ${Math.round(slow)} ms`)
})
