import assert from 'node:assert/strict'
import { test } from 'node:test'
import { closedAhead, closedByEvent, closedHeld, closedHit, closedNights, closedSay } from './closed-days.ts'

const CR = 'America/Costa_Rica'
const week = { from: '2027-02-15', to: '2027-02-22' }
const d = (checkIn: string, checkOut: string) => ({ checkIn, checkOut })

test('an event closes the nights from the day it starts through the day it ends, on the community’s clock', () => {
  assert.deepEqual(closedByEvent({ starts_at: '2027-02-15T21:00:00Z', ends_at: '2027-02-21T20:53:00Z' }, CR), week)
  // 23:59 there is the next day in UTC; an end at midnight is the day before's
  assert.deepEqual(closedByEvent({ starts_at: '2027-02-15T06:00:00Z', ends_at: '2027-02-22T05:59:00Z' }, CR), week)
  assert.deepEqual(closedByEvent({ starts_at: '2027-02-15T06:00:00Z', ends_at: '2027-02-22T06:00:00Z' }, CR), week)
  assert.deepEqual(closedByEvent({ starts_at: '2027-02-15T21:00:00Z', ends_at: null }, CR), { from: '2027-02-15', to: '2027-02-16' })
})

test('leaving the day it starts and arriving the day after it ends both work', () => {
  assert.equal(closedHit([week], d('2027-02-10', '2027-02-15')), null)
  assert.equal(closedHit([week], d('2027-02-22', '2027-02-25')), null)
  for (const x of [d('2027-02-10', '2027-02-16'), d('2027-02-21', '2027-02-22'), d('2027-02-01', '2027-03-20'), d('2027-02-17', '2027-02-18')]) assert.deepEqual(closedHit([week], x), week)
  assert.equal(closedHit([week], { checkIn: null, checkOut: null }), null)
})

test('a stay that exists keeps its own nights and can’t add closed ones', () => {
  const own = d('2027-01-31', '2027-02-18')
  assert.equal(closedHit([week], d('2027-02-01', '2027-02-18'), own), null)
  assert.deepEqual(closedHit([week], d('2027-01-31', '2027-02-19'), own), week)
  assert.deepEqual(closedHeld([week], own), [{ starts_at: '2027-02-18T00:00:00', ends_at: '2027-02-22T00:00:00' }])
  assert.deepEqual(closedHeld([week], d('2027-01-01', '2027-03-01')), [])
  assert.deepEqual(closedHeld([week], d('2027-01-01', '2027-02-15')), closedHeld([week]))
})

test('past runs go, and runs that touch become one', () => {
  assert.deepEqual(closedAhead([{ from: '2027-02-20', to: '2027-02-24' }, week, { from: '2026-01-01', to: '2026-01-03' }], '2026-12-26'), [{ from: '2027-02-15', to: '2027-02-24' }])
  assert.deepEqual(closedAhead([week], '2027-02-22'), [])
})

test('the words say why, and never whose event it is', () => {
  assert.equal(closedNights(week), 'the nights of 15 to 21 February')
  assert.equal(closedNights({ from: '2027-02-27', to: '2027-03-03' }), 'the nights of 27 February to 2 March')
  assert.equal(closedNights({ from: '2027-02-15', to: '2027-02-16' }), 'the night of 15 February')
  assert.equal(closedSay(week, '2026-12-26'), 'The nights of 15 to 21 February are closed for a private event. You can leave on 15 February or arrive from 22 February. Coming to the event? Write to us and the team adds you.')
  assert.match(closedSay(week, '2027-02-16'), /private event\. You can arrive from 22 February\./)
})
