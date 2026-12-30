import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, has, NO_FILTER, passes, readFilter, toggled, writeFilter, type CardFacts } from './board-filter.ts'

const today = '2026-12-30'
const card = (c: Partial<CardFacts> = {}): CardFacts => ({ who: [], late: false, days: [], project: null, circle: null, team: null, tags: [], ...c })

test('one of the choices in a field is enough, and every field has to fit', () => {
  const f = { ...NO_FILTER, who: ['ana', 'ben'], circle: ['land'] }
  assert.ok(passes(card({ who: ['ben'], circle: 'land' }), f, today))
  assert.ok(!passes(card({ who: ['ben'], circle: 'kitchen' }), f, today))
  assert.ok(!passes(card({ who: ['cleo'], circle: 'land' }), f, today))
  assert.ok(passes(card({ who: ['cleo'], circle: 'land' }), f, today, 'who'))
  assert.ok(passes(card(), NO_FILTER, today))
})

test('nobody, no project and no date', () => {
  assert.ok(has(card(), 'who', 'none', today))
  assert.ok(!has(card({ named: true }), 'who', 'none', today))
  assert.ok(has(card(), 'project', 'none', today))
  assert.ok(has(card(), 'due', 'none', today))
  assert.ok(!has(card({ days: ['2026-01-01'] }), 'due', 'none', today))
})

test('due: from today to the last day, over the new year; late is its own choice', () => {
  assert.equal(addDays(today, 3), '2027-01-02')
  assert.ok(has(card({ days: ['2027-01-02'] }), 'due', '3', today))
  assert.ok(!has(card({ days: ['2027-01-03'] }), 'due', '3', today))
  assert.ok(!has(card({ days: ['2026-12-29'] }), 'due', '3', today))
  assert.ok(passes(card({ days: ['2026-12-29'], late: true }), { ...NO_FILTER, due: ['late', '3'] }, today))
})

test('ticking: several stay on, but only one "within"', () => {
  let f = toggled(toggled(NO_FILTER, 'who', 'ana'), 'who', 'ben')
  assert.deepEqual(f.who, ['ana', 'ben'])
  f = toggled(f, 'who', 'ana')
  assert.deepEqual(f.who, ['ben'])
  f = toggled(toggled(toggled(f, 'due', 'late'), 'due', '3'), 'due', '7')
  assert.deepEqual(f.due, ['late', '7'])
})

test('the address keeps it all, a tag with a comma too', () => {
  const f = { who: ['ana', 'none'], due: ['late', '7'], project: ['p1', 'none'], circle: ['land', 'kitchen'], team: ['t1'], tag: ['wood, dry', 'Shopping list'] }
  const url = new URL('https://x.test/operations?q=roof&late=1')
  writeFilter(url, f)
  assert.deepEqual(readFilter(url.searchParams), f)
  assert.equal(url.searchParams.get('q'), 'roof')
  writeFilter(url, NO_FILTER)
  assert.equal(url.search, '?q=roof')
})

test('older links still work, and what is gone drops out', () => {
  const read = (s: string) => readFilter(new URLSearchParams(s), { project: v => v === 'p1' })
  assert.deepEqual(read('who=ana&due=7&late=1&project=p1&tag=Research'), { ...NO_FILTER, who: ['ana'], due: ['late', '7'], project: ['p1'], tag: ['Research'] })
  assert.deepEqual(read('project=gone&due=5&circle=,'), NO_FILTER)
})
