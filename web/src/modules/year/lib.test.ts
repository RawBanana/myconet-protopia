import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freeByMonth, place, rhythm, sameDays, stack, stillNeeded, type YearItem } from './lib.ts'

const item = (o: Partial<YearItem>): YearItem => ({
  id: 'x', title: 'X', blurb: null, notes: null, layer: 'flagship', status: 'held', starts_on: null, ends_on: null, when_text: null,
  decide_by: null, lead_id: null, lead_name: null, people: null, price: null, yes_at: null, interest_open: false, ...o,
})

test('what an event still needs before it is held', () => {
  assert.deepEqual(stillNeeded(item({})), ['dates', 'a lead', 'a number of people', 'a price', 'a yes from an admin'])
  assert.deepEqual(stillNeeded(item({ starts_on: '2027-03-21', ends_on: '2027-03-28', lead_name: 'Ana', people: 20, price: '$300', yes_at: 'now' })), [])
})

test('place: clipped to the year, both days included', () => {
  assert.deepEqual(place('2027-01-01', '2027-12-31', 2027), { left: 0, width: 100 })
  assert.equal(place('2026-12-01', '2026-12-31', 2027), null)
  const over = place('2026-12-21', '2027-01-07', 2027)!
  assert.equal(over.left, 0)
  assert.ok(Math.abs(over.width - (7 / 365) * 100) < 1e-9)
})

test('stack: overlapping and too-close events go on separate rows', () => {
  const rows = stack([
    item({ id: 'a', starts_on: '2027-01-01', ends_on: '2027-01-31' }),
    item({ id: 'b', starts_on: '2027-01-20', ends_on: '2027-02-10' }),
    item({ id: 'c', starts_on: '2027-06-01', ends_on: '2027-06-02' }),
    item({ id: 'idea' }),
  ], 2027)
  assert.deepEqual(rows.map(r => r.map(i => i.id)), [['a', 'c'], ['b']])
})

test('stack: a long name takes its room, and late in the year it runs to the left', () => {
  const ids = (...i: YearItem[]) => stack(i, 2027).map(r => r.map(x => x.id))
  const late = item({ id: 'dec', title: 'New year at the farm', starts_on: '2027-12-20', ends_on: '2027-12-31' })
  assert.deepEqual(ids(item({ id: 'a', title: 'Forest skills week', starts_on: '2027-02-15', ends_on: '2027-02-21' }), item({ id: 'b', title: 'Yoga', starts_on: '2027-04-26', ends_on: '2027-05-03' })), [['a'], ['b']])
  assert.deepEqual(ids(late, item({ id: 'oct', title: 'Yoga', starts_on: '2027-10-04', ends_on: '2027-10-08' })), [['dec'], ['oct']])
})

test('beds free by month: the fullest week counts, and a week over two months counts in both', () => {
  const free = freeByMonth([{ week_start: '2027-01-25', places: 32, taken: 10 }, { week_start: '2027-02-01', places: 32, taken: 30 }], 2027)
  assert.equal(free[0], 22)
  assert.equal(free[1], 2)
  assert.equal(free[2], null)
})

test('same days: touching days count, ideas and itself do not', () => {
  const a = item({ id: 'a', starts_on: '2027-03-21', ends_on: '2027-03-28' })
  const all = [a, item({ id: 'b', starts_on: '2027-03-28', ends_on: '2027-04-02' }), item({ id: 'c', status: 'idea', starts_on: '2027-03-22', ends_on: '2027-03-23' })]
  assert.deepEqual(sameDays(a, all).map(i => i.id), ['b'])
})

test('rhythm: what comes back, said calmly', () => {
  const days = ['2026-12-22', '2026-12-23', '2026-12-24']
  assert.deepEqual(rhythm([...days.map(day => ({ title: 'MORNING SYNC', day })), { title: 'Party', day: days[0] }]), ['Morning sync'])
})
