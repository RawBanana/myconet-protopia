import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ahead, byRoomOn, fitIn, gapsAround, worst, byRoom, legsOf, othersIn, planEdge, planEnds, planMove, planShift, type Leg } from './rooms.ts'
import { clashesOf, clashMap } from './clash.ts'

const one: Leg[] = [{ item: 'A', from: '2027-03-01', to: '2027-03-20' }]
const say = (p: Leg[]) => p.map(l => `${l.item ?? '-'} ${Number(l.from.slice(8))}-${Number(l.to.slice(8))}`).join(', ')

test('room, then room, then room', () => {
  const two = planMove(one, 'B', '2027-03-05', '2027-03-20')
  assert.equal(say(two), 'A 1-5, B 5-20')
  assert.equal(say(planMove(two, 'C', '2027-03-12', '2027-03-20')), 'A 1-5, B 5-12, C 12-20')
  assert.equal(say(planMove(two, 'C', '2027-03-08', '2027-03-10')), 'A 1-5, B 5-8, C 8-10, B 10-20')
  assert.equal(say(planMove(two, 'A', '2027-03-05', '2027-03-20')), 'A 1-20')
  assert.equal(say(planMove(two, 'C', '2027-03-01', '2027-03-20')), 'C 1-20')
  assert.equal(say(planMove(one, null, '2027-03-18', '2027-03-20')), 'A 1-18, - 18-20')
})

test('dates: the ends follow, a room outside them goes', () => {
  const p = planMove(planMove(one, 'B', '2027-03-05', '2027-03-20'), 'C', '2027-03-12', '2027-03-20')
  assert.equal(say(planEnds(p, '2027-03-06', '2027-03-11')), 'B 6-11')
  assert.equal(say(planEnds(p, '2027-03-02', '2027-03-25')), 'A 2-5, B 5-12, C 12-25')
  assert.equal(say(planEnds(p, '2027-03-22', '2027-03-25')), 'A 22-25')
  assert.equal(say(planShift(one, 3)), 'A 4-23')
})

test('an end between two rooms moves the day they change', () => {
  const p = planMove(one, 'B', '2027-03-05', '2027-03-20')
  assert.equal(say(planEdge(p, 0, 'to', '2027-03-08')), 'A 1-8, B 8-20')
  assert.equal(say(planEdge(p, 1, 'from', '2027-03-03')), 'A 1-3, B 3-20')
  assert.equal(say(planEdge(p, 1, 'from', '2027-02-10')), 'A 1-2, B 2-20')
  assert.equal(say(planEdge(p, 0, 'to', '2027-04-10')), 'A 1-19, B 19-20')
  assert.equal(say(planEdge(p, 0, 'from', '2027-03-04', '2027-03-02')), 'A 2-5, B 5-20')
  assert.equal(say(planEdge(one, 0, 'to', '2027-02-01')), 'A 1-2')
})

test('who is there then; leaving the day someone arrives is fine', () => {
  const beds = [{ item: 'B', from: '2027-03-10', to: '2027-03-12', stayId: 's2', name: 'Oli' }, { item: 'B', from: '2027-03-20', to: '2027-03-22', stayId: 's3', name: 'Gus' }]
  assert.deepEqual(othersIn([{ item: 'B', from: '2027-03-05', to: '2027-03-20' }], 's1', beds).map(x => x.people.map(p => p.name)), [['Oli']])
  assert.deepEqual(othersIn([{ item: 'B', from: '2027-03-05', to: '2027-03-20' }], 's2', beds), [])
})

test('several rooms are several places for the clash rule, one room stays as it is', () => {
  const s = { id: 's1', ref: 'X', item_id: 'A', check_in: '2027-03-01', check_out: '2027-03-20', stage: 'confirmed' as const, booking_id: 'k1' }
  const rows = [{ stay_id: 's1', starts_on: '2027-03-01', ends_on: '2027-03-05', item_id: 'A', booking_id: 'k1' }, { stay_id: 's1', starts_on: '2027-03-05', ends_on: '2027-03-20', item_id: 'B', booking_id: 'k2' }]
  assert.deepEqual(byRoom([s], rows).map(x => [x.item_id, x.check_in, x.booking_id]), [['A', '2027-03-01', 'k1'], ['B', '2027-03-05', 'k2']])
  assert.equal(say(legsOf(s, rows)), 'A 1-5, B 5-20')
  assert.equal(say(legsOf(s, [])), 'A 1-20')
})

test('how nights fit into a room: free, shared or a clash, cut where the people change', () => {
  const beds = [{ item: 'B', from: '2027-03-01', to: '2027-03-08', stayId: 's2', name: 'Oli' }, { item: 'B', from: '2027-03-06', to: '2027-03-10', stayId: 's3', name: 'Gus' }]
  const at = (capacity: number) => fitIn('B', '2027-03-05', '2027-03-12', 's1', beds, capacity).map(x => `${x.fit} ${Number(x.from.slice(8))}-${Number(x.to.slice(8))} ${x.people.map(p => p.name).join('+')}`)
  assert.deepEqual(at(2), ['shared 5-6 Oli', 'full 6-8 Oli+Gus', 'shared 8-10 Gus', 'free 10-12 '])
  assert.equal(at(3)[1], 'shared 6-8 Oli+Gus')
  assert.deepEqual(at(1), ['full 5-6 Oli', 'full 6-8 Oli+Gus', 'full 8-10 Gus', 'free 10-12 '])
  assert.equal(worst(fitIn('B', '2027-03-05', '2027-03-12', 's1', beds, 1)), 'full')
  assert.equal(worst(fitIn('B', '2027-03-10', '2027-03-12', 's1', beds, 1)), 'free')
  // Their own nights are no clash; a booking with no stay can't be shared
  assert.deepEqual(fitIn('B', '2027-03-01', '2027-03-06', 's2', beds, 1).map(x => x.fit), ['free'])
  assert.deepEqual(fitIn('B', '2027-03-06', '2027-03-08', 's1', [{ ...beds[0], stayId: null }], 2).map(x => x.fit), ['full'])
  assert.deepEqual(fitIn('B', '2027-03-06', '2027-03-06', 's1', beds, 2), [])
})

test('empty nights before and after', () => {
  const beds = [{ item: 'B', from: '2027-03-01', to: '2027-03-04', stayId: 's2', name: 'Oli' }, { item: 'B', from: '2027-03-15', to: '2027-03-20', stayId: 's3', name: 'Gus' }]
  const names = (from: string, to: string) => { const g = gapsAround('B', from, to, 's1', beds); return [g.before?.name ?? null, g.after?.name ?? null] }
  assert.deepEqual(names('2027-03-06', '2027-03-12'), ['Oli', 'Gus'])
  assert.deepEqual(names('2027-03-04', '2027-03-15'), [null, null])
  assert.deepEqual(names('2027-03-03', '2027-03-16'), [null, null])
  assert.deepEqual(names('2027-03-20', '2027-03-22'), [null, null])
  assert.deepEqual(names('2027-03-21', '2027-03-22'), ['Gus', null])
})

test('someone already here moves only the nights ahead', () => {
  assert.deepEqual(ahead({ from: '2027-03-01', to: '2027-03-09' }, true, '2027-03-04'), { from: '2027-03-04', to: '2027-03-09' })
  assert.deepEqual(ahead({ from: '2027-03-01', to: '2027-03-09' }, false, '2027-03-04'), { from: '2027-03-01', to: '2027-03-09' })
  assert.equal(ahead({ from: '2027-03-01', to: '2027-03-04' }, true, '2027-03-04'), null)
})

test('someone in several rooms holds each only on its own nights', () => {
  const rows = [{ stay_id: 's1', starts_on: '2027-03-02', ends_on: '2027-03-06', item_id: 'A', booking_id: 'k1' }, { stay_id: 's1', starts_on: '2027-03-06', ends_on: '2027-03-23', item_id: 'B', booking_id: 'k2' }]
  const oli = { id: 's1', ref: 'OLI', item_id: 'A', check_in: '2027-03-02', check_out: '2027-03-23', stage: 'confirmed' as const, booking_id: 'k1' }
  const gus = { id: 's2', ref: 'GUS', item_id: 'A', check_in: '2027-03-06', check_out: '2027-03-12', stage: 'confirmed' as const, booking_id: 'k3' }
  const ivy = { ...gus, id: 's3', ref: 'IVY', item_id: 'B', booking_id: 'k4' }
  const others = byRoom([oli], rows)
  // Gus comes to A on the day Oli leaves it; Ivy wants B, where Oli is from then on
  assert.deepEqual(clashesOf([gus], others), [])
  assert.deepEqual(clashesOf([ivy], others).map(c => [c.ref, c.check_in, c.check_out]), [['OLI', '2027-03-06', '2027-03-23']])
  // The other way round, from the stay with two rooms
  assert.deepEqual(clashesOf(others, [gus, ivy]).map(c => c.ref), ['IVY'])
  assert.deepEqual([...clashMap(byRoom([oli, gus, ivy], rows)).keys()].sort(), ['s1', 's3'])
  // Both rooms wanted: both are said
  assert.equal(clashMap(byRoom([oli, { ...gus, check_in: '2027-03-04' }, ivy], rows)).get('s1')?.length, 2)
  // Other dates: the first room starts and the last ends with the stay, with their own bookings
  assert.deepEqual(byRoomOn(others, '2027-03-01', '2027-03-25').map(r => [r.item_id, r.check_in, r.check_out, r.booking_id]), [['A', '2027-03-01', '2027-03-06', 'k1'], ['B', '2027-03-06', '2027-03-25', 'k2']])
  assert.deepEqual(clashesOf(byRoomOn([gus], '2027-03-05', '2027-03-12'), others).map(c => c.ref), ['OLI'])
})
