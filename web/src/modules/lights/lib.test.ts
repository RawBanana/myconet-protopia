// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { circleColor, circleLights, colorOf, forCircles, limitsWrong, limitWords, lit, partColor, parts, stateOf, type CircleRow, type Light } from './lib.ts'

const today = '2027-01-10'
const L = (p: Partial<Light>): Light => ({
  key: 'k', how: 'counted', measure: 'k', part: 'stays', circles: [], label: 'Beds', hint: null, unit: '%', better: 'up', green: 60, amber: 40, every_days: null, starts_on: null,
  main: false, admin_only: false, suggested: true, is_on: true, link: null, value: 50, day: today, before: null, before_day: null, ...p,
})

test('the limits themselves count as good enough, both ways round', () => {
  assert.deepEqual([60, 59, 40, 39].map(v => colorOf(v, L({}))), ['green', 'amber', 'amber', 'red'])
  assert.deepEqual([0, 1, 2, 3].map(v => colorOf(v, L({ better: 'down', green: 0, amber: 2 }))), ['green', 'amber', 'amber', 'red'])
  assert.deepEqual([0, 1].map(v => colorOf(v, L({ better: 'down', green: 0, amber: null }))), ['green', 'red'])
})

test('what isn’t known is off, never red or green', () => {
  assert.deepEqual(stateOf(L({ value: null, day: null }), today), { color: 'off', off: 'unmeasured' })
  assert.deepEqual(stateOf(L({ green: null, amber: null }), today), { color: 'off', off: 'nolimits' })
  assert.deepEqual(stateOf(L({ day: '2027-01-07' }), today), { color: 'off', off: 'old' })
  assert.equal(stateOf(L({ day: '2027-01-08' }), today).color, 'amber')
  assert.deepEqual(stateOf(L({ starts_on: '2027-02-01' }), today), { color: 'off', off: 'early' })
  assert.equal(stateOf(L({ starts_on: today }), today).color, 'amber')
  assert.deepEqual(stateOf(L({ how: 'number', every_days: 7, day: '2027-01-02' }), today), { color: 'off', off: 'old' })
})

test('a tick is green while it’s in time, then amber, then red', () => {
  const t = (day: string | null) => stateOf(L({ how: 'tick', every_days: 7, value: null, day, green: null, amber: null }), today)
  assert.deepEqual([t('2027-01-03').color, t('2027-01-02').color, t('2026-12-27').color, t('2026-12-26').color], ['green', 'amber', 'amber', 'red'])
  assert.deepEqual(t(null), { color: 'off', off: 'unticked' })
})

test('a part takes the worst of its main lights, and never a light that is off', () => {
  const list = lit([L({ main: true, value: 70 }), L({ key: 'b', value: 1 }), L({ key: 'c', main: true, value: null, day: null })], today)
  assert.equal(partColor(list), 'amber') // its main light is green, but another one is red
  assert.equal(partColor([list[0], list[2]]), 'green')
  assert.equal(partColor(list.slice(1)), 'red')
  assert.equal(partColor(list.slice(2)), 'off')
  const [p] = parts(list)
  assert.deepEqual([p.n.red, p.n.green, p.n.off, p.lights[0].key], [1, 1, 1, 'b'])
})

test('circles: their own lights, and the ones that name them', () => {
  const rules = [L({ key: 'circle_led', how: 'circle', green: 1, amber: 1 }), L({ key: 'circle_late', how: 'circle', better: 'down', green: 0, amber: 2 })]
  const c: CircleRow = { slug: 'farm', name: 'Farm', circle_led: 1, circle_late: 1, circle_unowned: 0, circle_stuck: 0 }
  assert.deepEqual(circleLights(c, rules).map(x => x.color), ['green', 'amber'])
  assert.equal(circleColor(c, rules), 'amber')
  assert.equal(circleColor({ ...c, circle_led: 0 }, rules), 'red')
  const both = [{ circles: ['farm'] }, { circles: [] }]
  assert.equal(forCircles(both, []).length, 2)
  assert.equal(forCircles(both, ['farm']).length, 1)
})

test('limits in words, and what can’t be', () => {
  assert.equal(limitWords(L({})), 'Green from 60%, amber from 40%')
  assert.equal(limitWords(L({ better: 'down', green: 0, amber: 2, unit: '' })), 'Green at 0, amber up to 2')
  assert.equal(limitWords(L({ better: 'down', green: 0, amber: 0, unit: '' })), 'Green at 0')
  assert.equal(limitWords(L({ how: 'tick', every_days: 7 })), 'Every 7 days')
  assert.equal(limitsWrong(60, 40, 'up'), null)
  assert.ok(limitsWrong(60, 80, 'up'))
  assert.ok(limitsWrong(5, 2, 'down'))
  assert.ok(limitsWrong(null, 2, 'down'))
  assert.equal(limitsWrong(null, null, 'up'), null)
})
