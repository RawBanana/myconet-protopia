// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addMonths, apart, byKind, items, months, range, readMoney, sameDay, sum, targetFor, tickWord, ticks, toUsd, usd, type Line, type Money, type Repeat, type Stay } from './lib.ts'

const today = '2027-03-11'
const line = (p: Partial<Line>): Line => ({ kind: 'entry', id: 'a', dir: 'in', category: 'other', amount: 100, currency: 'USD', on_date: '2027-03-02', day_unsure: false, what: 'x', note: null, ref: null, ...p })
const repeat = (p: Partial<Repeat>): Repeat => ({ kind: 'entry', id: 'r', dir: 'out', category: 'land', what: 'Rent', amount: 400, currency: 'USD', on_date: '2027-01-31', until: null, every: 'month', note: null, ...p })
const stay = (p: Partial<Stay>): Stay => ({ id: 's', who: 'Apple', stage: 'confirmed', check_in: '2027-04-05', currency: 'USD', state: 'agreed', owed: 600, ...p })
const M = (p: Partial<Money> = {}): Money => ({ today, lines: [], repeats: [], stays: [], targets: [], rate: null, to_check: { claimed: 0, unmatched: 0 }, shopping: { bought: 0, unpriced: 0 }, accounts_unpriced: 0, ...p })
const at = (m: Money, month: string) => months(m, items(m), month, month)[0]

test('months go over the year, and a short month takes its last day', () => {
  assert.deepEqual([addMonths('2027-01-01', -1), addMonths('2027-12-01', 1), addMonths('2027-03-01', -14)], ['2026-12-01', '2028-01-01', '2026-01-01'])
  assert.deepEqual([sameDay('2027-01-31', '2027-02-01'), sameDay('2027-01-31', '2028-02-01')], ['2027-02-28', '2028-02-29'])
})
test('what happened and what is planned stay apart', () => {
  const m = at(M({ lines: [line({}), line({ id: 'b', on_date: '2027-03-20', amount: 50 }), line({ id: 'c', dir: 'out', amount: 30 })] }), '2027-03-01')
  assert.deepEqual([m.in.done, m.in.ahead, m.out.done, m.left], [100, 50, 30, 120])
})
test('a month without costs has no rest, never one that looks like profit', () => assert.equal(at(M({ lines: [line({})] }), '2027-03-01').left, null))
test('a monthly cost counts each month until its last day', () => {
  const m = M({ repeats: [repeat({ until: '2027-05-15' })] }), xs = items(m)
  assert.deepEqual(xs.map(x => [x.on, x.state]).reverse(), [['2027-01-31', 'done'], ['2027-02-28', 'done'], ['2027-03-31', 'ahead'], ['2027-04-30', 'ahead']])
  assert.equal(items(M({ repeats: [repeat({})] })).length, 14)
  assert.equal(new Set(items(M({ repeats: [repeat({ on_date: '2020-01-01' })] })).map(x => x.month)).size, 24)
})
test('a yearly cost comes back a year later', () => assert.deepEqual(items(M({ repeats: [repeat({ every: 'year', on_date: '2026-04-10' })] })).map(x => [x.on, x.state]), [['2027-04-10', 'ahead'], ['2026-04-10', 'done']]))
test('the rest of a stay is due when they arrive, or now', () => {
  const m = M({ stays: [stay({}), stay({ id: 't', check_in: '2027-02-20', stage: 'on_site', owed: 200 }), stay({ id: 'u', stage: 'left', check_in: '2027-01-02' })] }), xs = items(m)
  assert.deepEqual(xs.map(x => [x.id, x.month, x.late, x.state]), [['s', '2027-04-01', false, 'ahead'], ['t', '2027-03-01', true, 'ahead']])
})
test('a stay without an agreed total is counted as not known, never as money', () => {
  const m = M({ stays: [stay({ state: 'no_price', owed: null }), stay({ id: 't', state: 'mixed', owed: null })] })
  assert.equal(items(m).length, 0)
  assert.equal(at(m, '2027-04-01').unknown, 2)
})
test('colones are never added to dollars without a rate', () => {
  const ls = [line({}), line({ id: 'c', amount: 50_000, currency: 'CRC' }), line({ id: 'e', amount: 9, currency: 'EUR' })]
  const no = at(M({ lines: ls }), '2027-03-01'), yes = at(M({ lines: ls, rate: 500 }), '2027-03-01')
  assert.deepEqual([sum(no.in), no.apart], [100, [{ dir: 'in', currency: 'CRC', amount: 50_000 }, { dir: 'in', currency: 'EUR', amount: 9 }]])
  assert.deepEqual([sum(yes.in), yes.apart.length], [200, 1])
  assert.deepEqual([toUsd(5, 'USD', null), toUsd(5, 'CRC', null), toUsd(5, 'EUR', 500)], [5, null, null])
  assert.equal(apart([]).length, 0)
  assert.equal(byKind(items(M({ lines: ls })), 'in').length, 1)
})
test('a target counts until the next one', () => {
  const t = [{ month: '2027-05-01', amount: 900 }, { month: '2027-02-01', amount: 500 }, { month: '2027-08-01', amount: null }]
  assert.deepEqual(['2027-01-01', '2027-02-01', '2027-04-01', '2027-06-01', '2027-09-01'].map(m => targetFor(t, m)), [null, 500, 500, 900, null])
})
test('around now starts where there is something', () => {
  assert.deepEqual(range('around', today, []), ['2027-01-01', '2027-08-01'])
  assert.deepEqual(range('around', today, items(M({ lines: [line({ on_date: '2026-12-09' })] }))), ['2026-12-01', '2027-08-01'])
  assert.deepEqual(range('around', today, items(M({ lines: [line({ on_date: '2026-04-09' })] }))), ['2026-10-01', '2027-08-01'])
  assert.deepEqual(range('ahead', today, []), ['2027-03-01', '2028-02-01'])
})
test('axes and words', () => {
  assert.deepEqual(ticks(0, 9697), [0, 2000, 4000, 6000, 8000, 10000])
  assert.deepEqual(ticks(-300, 900, 4), [-500, 0, 500, 1000])
  assert.deepEqual([tickWord(2000, [0, 10000]), tickWord(-500, [-500, 500]), tickWord(0, [0, 10000])], ['$2K', '−$500', '$0'])
  assert.deepEqual([usd(1234.5), usd(-20), usd(-0.2)], ['$1,235', '−$20', '$0'])
})
test('numbers arrive as text and leave as numbers', () => {
  assert.equal(readMoney({ ...M(), rate: '505.5', lines: [{ ...line({}), amount: '12.50' }] })?.lines[0].amount, 12.5)
  assert.equal(readMoney({ error: 1 }), null)
})
