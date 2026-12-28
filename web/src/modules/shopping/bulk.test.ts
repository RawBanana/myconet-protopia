import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byStore, counted, readNumber, roundUp, splitNames, use, type Staple } from './bulk.ts'

const c = (on: string, left: number) => ({ on, left, by: null })
const g = (on: string, n: number | null, qty: string | null = null) => ({ on, n, qty })

test('what gets used: left then, plus bought, minus left now', () => {
  const u = use({ unit: 'kg', counts: [c('2027-01-31', 4), c('2027-01-01', 10)], got: [g('2027-01-01', 20), g('2027-01-31', 15)] }, '2027-01-31')
  // 10 + 20 - 4 = 26 in 30 days. The 15 bought on the day of the count came after it
  assert.equal(u.perDay, 26 / 30)
  assert.equal(u.now, 19)
  assert.equal(u.suggest, 12)
})
test('a number typed now counts as today’s count', () => {
  const s = { unit: 'kg', counts: [c('2027-01-01', 10)], got: [] }
  assert.equal(use(s, '2027-01-21').suggest, null)
  assert.deepEqual([use(s, '2027-01-21', 0).perDay, use(s, '2027-01-21', 0).suggest], [0.5, 18])
  assert.equal(use({ ...s, counts: [c('2027-01-21', 3), ...s.counts] }, '2027-01-21', null).perDay, null)
})
test('one count, or two in the same week, say nothing yet', () => {
  assert.deepEqual(use({ unit: null, counts: [], got: [] }, '2027-01-05'), { perDay: null, now: null, suggest: null, problem: null })
  assert.equal(use({ unit: null, counts: [c('2027-01-05', 1), c('2027-01-01', 9)], got: [] }, '2027-01-05').suggest, null)
})
test('a time that doesn’t add up is left out and said', () => {
  const old = [c('2027-01-31', 5), c('2027-01-01', 35)]
  const vague = use({ unit: 'kg', counts: [c('2027-02-28', 5), ...old], got: [g('2027-02-10', null, 'two sacks')] }, '2027-02-28')
  assert.deepEqual([vague.perDay, vague.problem], [1, { kind: 'amount', qty: 'two sacks' }])
  assert.deepEqual(use({ unit: 'kg', counts: [c('2027-02-28', 9), ...old], got: [] }, '2027-02-28').problem, { kind: 'more' })
})
test('rounding up to what can be bought', () => {
  assert.deepEqual([roundUp(1.2, 'kg'), roundUp(1.2, 'jars'), roundUp(12.1, 'L'), roundUp(3.0000001, 'kg'), roundUp(0, 'kg')], [1.5, 2, 13, 3, 0])
})
test('what people type', () => {
  assert.deepEqual(['2,5', ' 3 ', '', '0', 'two', '-1'].map(readNumber), [2.5, 3, null, 0, undefined, undefined])
  assert.deepEqual(splitNames('Rice, black beans,\n lentils ,'), ['Rice', 'black beans', 'lentils'])
})
test('by shop, without a shop first', () => {
  assert.deepEqual(byStore([{ s: 'B shop' }, { s: null }, { s: 'A shop' }, { s: 'b shop' }], x => x.s).map(x => [x.store, x.items.length]), [[null, 1], ['A shop', 1], ['B shop', 2]])
})
test('the next count is four weeks after the last one', () => {
  assert.deepEqual(counted([{ counts: [c('2027-01-02', 1)] }, { counts: [c('2027-01-04', 1)] }, { counts: [] }] as unknown as Staple[]), { last: '2027-01-04', next: '2027-02-01' })
})
