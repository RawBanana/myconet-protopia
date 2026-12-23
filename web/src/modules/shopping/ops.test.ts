import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byTrip, fmtMoney, foodPerDay, products, readAmount, spending, toCsv, total, weeks, type Board, type Bought, type Needed, type Settings } from './ops.ts'

const b = (x: Partial<Bought>): Bought => ({ id: Math.random().toString(), name: 'Rice', qty: null, category: 'food', note: null, initiative_id: null, asked_name: null, trip_id: null, bought_on: '2026-12-10', bought_name: null, cost: null, currency: null, receipt_id: null, used_up_on: null, ...x })
const n = (x: Partial<Needed>): Needed => ({ id: 'n', name: 'Rice', qty: null, category: 'food', note: null, urgent: false, initiative_id: null, asked_by: null, asked_name: null, via: 'portal', trip_id: null, pinned: false, missed: 0, created_at: '2026-12-01', ...x })
const s: Settings = { currency: 'CRC', crc_per_usd: null, send_lists: false }

test('prices as people write them', () => {
  assert.deepEqual(['12.500', '12,500', '₡12 500', '4.50', '4,5', '1.234.567', '12,500.75', '0', 'abc', '1.2345', ''].map(readAmount), [12500, 12500, 12500, 4.5, 4.5, 1234567, 12500.75, null, null, null, null])
})
test('every amount counts once', () => {
  const r = { id: 'r', trip_id: 't', on_date: '2026-12-10', amount: 10000, currency: 'CRC' as const, note: null }
  const xs = spending([b({ cost: 500, currency: 'CRC' }), b({ receipt_id: 'r', cost: 3000, currency: 'CRC' }), b({ receipt_id: 'r', category: 'cleaning' })], [r])
  assert.equal(total(xs).CRC, 10500)
  assert.deepEqual(xs.map(x => [x.category, x.amount.CRC]), [['food', 500], ['food', 3000], ['cleaning', 7000]])
  assert.equal(spending([b({ receipt_id: 'r' }), b({ receipt_id: 'r', category: 'garden' })], [r])[0].category, 'mixed')
  assert.equal(total(spending([b({ receipt_id: 'r', cost: 20000, currency: 'CRC' })], [r])).CRC, 10000)
})
test('two currencies are only added up with a rate', () => {
  assert.equal(fmtMoney({ CRC: 12500, USD: 4 }, s), '₡12,500 + $4.00')
  assert.equal(fmtMoney({ CRC: 12500, USD: 4 }, { ...s, crc_per_usd: 500 }), '₡14,500')
  assert.equal(fmtMoney({ CRC: 5000, USD: 4 }, { ...s, currency: 'USD', crc_per_usd: 500 }), '$14.00')
  assert.equal(fmtMoney({ CRC: 0, USD: 0 }, s), '₡0')
})
test('food a person a day, from the first shop on', () => {
  const heads = Array.from({ length: 20 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, '0')}`, people: 10 }))
  const xs = spending([b({ cost: 110000, currency: 'CRC' })], [])
  assert.deepEqual(foodPerDay(xs, heads, '2026-11-20', '2026-12-20'), { amount: { CRC: 1000, USD: 0 }, days: 11, people: 110 })
  assert.equal(foodPerDay(xs, heads, '2026-11-20', '2026-12-12'), null)
  assert.equal(foodPerDay(xs, [], '2026-11-20', '2026-12-20'), null)
})
test('weeks start on Monday, empty ones too', () => {
  assert.deepEqual(weeks(spending([b({ cost: 5, currency: 'CRC' })], []), '2026-12-23', 3).map(w => [w.week, w.amount.CRC]), [['2026-12-07', 5], ['2026-12-14', 0], ['2026-12-21', 0]])
})
test('how long things last, and what is running low', () => {
  const xs = [b({ bought_on: '2026-12-01', used_up_on: '2026-12-08' }), b({ name: 'rice ', bought_on: '2026-12-10', cost: 9, currency: 'USD' })]
  const [p] = products(xs, [], '2026-12-16')
  assert.deepEqual([p.times, p.every, p.lasts, p.here.length, p.low, p.price?.amount], [2, 9, 7, 1, true, 9])
  assert.equal(products(xs, [n({})], '2026-12-16')[0].low, false)
  assert.equal(products(xs, [], '2026-12-12')[0].low, false)
})
test('the list by date, urgent first, without a date last', () => {
  const t = { id: 't' } as never
  assert.deepEqual(byTrip([n({ id: '1' }), n({ id: '2', trip_id: 't' }), n({ id: '3', trip_id: 't', urgent: true })], [t]).map(g => g.items.map(i => i.id)), [['3', '2'], ['1']])
})
test('the CSV can’t run formulas', () => {
  assert.match(toCsv({ trips: [], projects: [], bought: [b({ name: '=1+1, "x"' })], receipts: [] } as unknown as Board), /"'=1\+1, ""x"""/)
})
