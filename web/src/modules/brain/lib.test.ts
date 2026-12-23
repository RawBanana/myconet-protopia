import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brainNote, change, met, path, reach, readSorted, withUnit, type Check, type Measure, type Step } from './lib.ts'

const step = (id: string, sort: number, o: Partial<Step> = {}): Step => ({ id, sort, layer: 'path', effort: null, title: id, why: null, unlocks: null, lead_id: null, initiative_id: null, parked: false, ...o })
const check = (id: string, step_id: string, o: Partial<Check> = {}): Check => ({ id, step_id, label: id, measure: null, op: '>=', target: null, done_at: null, sort: 1, kind: 'do', ...o })
const measure = (key: string, value: number | null, o: Partial<Measure> = {}): Measure => ({ key, label: key, unit: '', hint: null, better: 'up', link: null, value, before: null, before_day: null, ...o })
const values = (...m: Measure[]) => new Map(m.map(x => [x.key, x]))

test('a check is true on its target, and a number nobody can read is never true', () => {
  assert.equal(met(check('c', 's', { measure: 'beds', target: 60 }), values(measure('beds', 60))), true)
  assert.equal(met(check('c', 's', { measure: 'beds', target: 60 }), values(measure('beds', 59))), false)
  assert.equal(met(check('c', 's', { measure: 'wait', op: '<=', target: 0 }), values(measure('wait', 0))), true)
  assert.equal(met(check('c', 's', { measure: 'wait', op: '<=', target: 5 }), values(measure('wait', null))), false)
  assert.equal(met(check('c', 's', { done_at: '2026-12-23' }), values()), true)
})

test('the first unfinished step is now; a parked one is passed over; one that slips comes back', () => {
  const steps = [step('b', 20), step('a', 10), step('p', 15, { parked: true }), step('c', 30)]
  const checks = [check('1', 'a', { measure: 'rota', target: 95 }), check('2', 'b'), check('3', 'c', { done_at: 'x' })]
  assert.deepEqual(path(steps, checks, values(measure('rota', 97))).map(s => [s.id, s.state]), [['a', 'done'], ['p', 'parked'], ['b', 'now'], ['c', 'done']])
  assert.deepEqual(path(steps, checks, values(measure('rota', 80))).map(s => s.state), ['now', 'parked', 'next', 'done'])
})

test('a step with nothing to check is never done', () => {
  assert.equal(path([step('a', 1)], [], values())[0].state, 'now')
})

test('change: down is good when lower is better, and nothing is said without a difference', () => {
  assert.deepEqual(change(measure('q', 3, { before: 26, better: 'down' })), { text: 'Down from 26', good: true })
  assert.deepEqual(change(measure('q', 40, { before: 50, unit: '%' })), { text: 'Down from 50%', good: false })
  assert.equal(change(measure('q', 3, { before: 3 })), null)
  assert.equal(change(measure('q', 3)), null)
})

test('what the AI answers is kept to known kinds and circles', () => {
  const s = readSorted({
    notes: [{ kind: 'fact', body: ' It  rains ' }, { kind: 'gossip', body: 'x' }, { kind: 'idea', body: '' }, null],
    proposals: [{ kind: 'task', title: 'Cut the field', circle: 'farming' }, { kind: 'task', title: 'B', circle: 'nope' }, { kind: 'delete', title: 'All' }, { kind: 'step', title: 'C', why: 'w' }],
  }, ['farming'])
  assert.deepEqual(s.notes, [{ kind: 'fact', body: 'It rains' }])
  assert.deepEqual(s.proposals.map(p => p.action), [{ kind: 'task', title: 'Cut the field', circle: 'farming' }, { kind: 'task', title: 'B' }, { kind: 'step', title: 'C', why: 'w' }])
  assert.deepEqual(readSorted('nonsense', []), { notes: [], proposals: [] })
})

test('the second-brain note is for leads and says where each step stands', () => {
  const v = values(measure('rota', 80, { unit: '%', label: 'Rota' }))
  const text = brainNote(path([step('Rhythm', 1)], [check('Covered', 'Rhythm', { measure: 'rota', target: 95 })], v), [...v.values()], [], '2026-12-23', 'https://x/brain')
  assert.match(text, /visibility: leads/)
  assert.match(text, /### 1\. Rhythm \(Now\)\n- \[ \] Covered: 80% now/)
})

test('units', () => {
  assert.equal(withUnit(1200, 'USD'), '1,200 USD')
  assert.equal(withUnit(62, '%'), '62%')
})

test('a step whose work is done unlocks the next one while its results are followed', () => {
  const steps = [step('camp', 10), step('beds', 20), step('land', 30), step('art', 40), step('rhythm', 5, { layer: 'base' }), step('vision', 1, { layer: 'goal' })]
  const checks = [check('open', 'camp', { measure: 'open', target: 1 }), check('nights', 'camp', { kind: 'result', measure: 'nights', target: 40 }), check('rota', 'rhythm', { measure: 'rota', target: 95 })]
  const states = (open: number, nights: number) => path(steps, checks, values(measure('open', open), measure('nights', nights), measure('rota', 100))).map(s => s.state)
  assert.deepEqual(states(0, 0), ['now', 'next', 'later', 'later', 'later', 'holds'])
  assert.deepEqual(states(1, 5), ['running', 'now', 'next', 'later', 'later', 'holds'])
  assert.deepEqual(states(1, 40), ['done', 'now', 'next', 'later', 'later', 'holds'])
})

test('reach: a share of what is wanted, and nothing where a bar would mislead', () => {
  const v = values(measure('nights', 10), measure('wait', 4), measure('open', 0))
  assert.equal(reach({ measure: 'nights', op: '>=', target: 40 }, v), 25)
  assert.equal(reach({ measure: 'wait', op: '<=', target: 0 }, v), null)
  assert.equal(reach({ measure: 'open', op: '>=', target: 1 }, v), null)
  assert.equal(reach({ measure: 'nobody', op: '>=', target: 5 }, v), null)
})
