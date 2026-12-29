import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Check, PathStep } from './lib.ts'
import { knows } from './arrivals.ts'
import { dropExtra, effect, finishing, first, ideas, lines, moved, noChanges, numbers, play, readChanges, stuck, take, type Changes, type Plan } from './scenario.ts'
import type { Work } from './who.ts'

const job = (id: string, o: Partial<Work> = {}): Work => ({ kind: 'task', id, title: id, href: '/', status: 'backlog', circle: null, due: null, ownerId: null, ownerName: null, others: [], parent: null, parentId: null, changed: null, ...o })
const step = (id: string, sort: number, o: Partial<PathStep> = {}): PathStep => ({
  id, sort, layer: 'path', effort: null, title: id, why: null, unlocks: null, lead_id: null, initiative_id: `p-${id}`, parked: false, state: 'later', left: 1,
  checks: [{ id: `k-${id}`, step_id: id, label: `k-${id}`, measure: null, op: '>=', target: null, done_at: null, sort: 1, kind: 'do', met: false } as Check & { met: boolean }], ...o })
const base: Plan = {
  steps: [step('a', 10, { state: 'now' }), step('b', 20, { state: 'next' }), step('c', 30)],
  work: { 'p-a': [job('a1', { ownerId: 'ana' }), job('a2', { circle: 'farm' })], 'p-b': [job('b1', { ownerId: 'leo' }), job('b2', { ownerName: 'Zed' })], 'p-c': [job('c1', { circle: 'nowhere' })] },
  world: { day: '2027-01-05', people: ['ana', 'leo', 'kai', 'far'].map(id => ({ id, name: id })), here: ['ana', 'leo', 'kai'], soon: [], arrivals: [], remote: ['far'], roles: [], types: [], circles: [{ key: 'farm', name: 'Farm', people: ['leo', 'kai'] }, { key: 'nowhere', name: 'Nowhere', people: [] }] },
  lead: { a: 'ana', b: 'far', c: null },
}
const c = (o: Partial<Changes>): Changes => ({ ...noChanges(), ...o })
const run = (o: Partial<Changes> = {}) => play(base, c(o), [])
const of = (p: Plan) => stuck(p).map(s => [s.key, s.kind])

test('no changes: the plan as it is. Working from elsewhere isn’t stuck, and a name without an account is somebody', () => {
  assert.deepEqual(run().steps.map(s => s.state), ['now', 'next', 'later'])
  assert.deepEqual(of(run()), [['task-a2', 'nobody'], ['lead-c', 'lead'], ['task-c1', 'nobody']])
})
test('someone who isn’t here holds up what is theirs; so does someone remote who is taken out', () => {
  assert.deepEqual(of(run({ away: ['leo'] })).slice(0, 2), [['task-a2', 'nobody'], ['task-b1', 'gone']])
  assert.ok(of(run({ away: ['far'] })).some(([k, v]) => k === 'lead-b' && v === 'gone'))
})
test('supposing something done moves the order on; another order and a parked step do too', () => {
  assert.deepEqual(run({ done: ['k-a'] }).steps.map(s => s.state), ['done', 'now', 'next'])
  assert.deepEqual(run({ order: ['c', 'a', 'b'] }).steps.map(s => [s.id, s.state]), [['c', 'now'], ['a', 'next'], ['b', 'later']])
  assert.deepEqual(run({ parked: { a: true } }).steps.map(s => s.state), ['parked', 'now', 'next'])
  // Added after the scenario was made
  assert.deepEqual(run({ order: ['b', 'a'] }).steps.map(s => s.id), ['b', 'a', 'c'])
})
test('ideas: someone here from the circle with the least to do; nobody fits, no idea; taking it unsticks it', () => {
  const list = ideas(run())
  assert.deepEqual(list.map(i => [i.key, i.to.id]), [['task-a2', 'kai']])
  assert.ok(!of(play(base, take(noChanges(), list[0]), [])).some(([k]) => k === 'task-a2'))
  assert.deepEqual(ideas(run({ extra: [{ id: 'x1', name: 'New', circle: 'nowhere' }] })).map(i => [i.key, i.to.id]), [['task-a2', 'kai'], ['task-c1', 'x1']])
})
test('numbers: what is now, what is stuck, who has most, who has room', () => {
  assert.deepEqual(numbers(run()), { now: 'a', next: 'b', stuckFront: 1, stuckAll: 3, noLead: 1, most: { name: 'ana', n: 1 }, idle: 1 })
})
test('in words: what the plan already says is no change; new people and supposing stay out of the plan', () => {
  const x = c({ owners: { 'task-a1': 'ana', 'task-a2': 'x1', 'task-b1': null, 'task-gone': 'leo' }, leads: { c: 'leo' }, order: ['a', 'b', 'c'], done: ['k-a'], away: ['kai'], extra: [{ id: 'x1', name: 'New', circle: null }] })
  assert.deepEqual(lines(base, x).map(l => [l.key, l.real]), [['lead-c', true], ['task-a2', false], ['task-b1', true], ['done-k-a', false], ['away-kai', false], ['x1', false]])
  assert.deepEqual(dropExtra(x, 'x1').owners, { 'task-a1': 'ana', 'task-b1': null, 'task-gone': 'leo' })
  assert.deepEqual(lines(base, lines(base, x)[0].undo(x)).map(l => l.key).includes('lead-c'), false)
})
test('what the database holds is kept to what we know, and a step moves within the path', () => {
  assert.deepEqual(readChanges({ owners: { a: 1, b: null }, order: 'x', done: ['k', 2], extra: [{ id: 'x' }, null] }), c({ owners: { b: null }, done: ['k'] }))
  assert.deepEqual(readChanges(null), noChanges())
  assert.deepEqual([moved(base.steps, 'c', -1), moved(base.steps, 'a', -1)], [['a', 'c', 'b'], ['a', 'b', 'c']])
})
test('effect: what gets stuck by it apart from what was stuck already, and what comes first', () => {
  const e = effect(run(), run({ away: ['leo'] }))
  assert.deepEqual([e.now, e.held.map(s => s.key), e.before.map(s => s.key), e.loose.length], [null, ['task-b1'], ['task-a2', 'lead-c', 'task-c1'], 0])
  assert.deepEqual(effect(run(), run({ order: first(base.steps, 'c') })).now, { was: 'a', is: 'c' })
  assert.deepEqual(run({ done: finishing(base.steps[0]) }).steps.map(s => s.state), ['done', 'now', 'next'])
  assert.deepEqual(effect(run(), run({ owners: { 'task-a2': 'kai' } })).loose.map(s => s.key), ['task-a2'])
})
test('ideas: who the scenario asks about gets what fits them, before the circle; what a finished step held isn’t loose', () => {
  const p = play({ ...base, work: { ...base.work, 'p-a': [job('a2', { circle: 'farm', title: 'Water the garden' })] } }, c({ here: ['far'] }), []), k = new Map([['far', knows([], ['farming'])]])
  assert.equal(ideas(p, 12, k)[0].to.id, 'kai')
  assert.equal(ideas(p, 12, k, new Set(['far']))[0].to.id, 'far')
  assert.deepEqual(effect(run(), run({ done: finishing(base.steps[0]) })).loose, [])
})
test('ideas from what someone applied with: only when no circle or step says more, and only someone made up is put forward to lead', () => {
  const p = play({ ...base, work: { ...base.work, 'p-c': [job('c1', { title: 'Repair the fence' })] } }, c({ extra: [{ id: 'x-1', name: 'A farm lead', circle: null }] }), [])
  p.steps[2].title = 'Back to the farm'
  const got = ideas(p, 12, new Map([['ana', knows(['Carpentry'], [])], ['x-1', knows([], ['A farm lead'])]]))
  assert.deepEqual(got.map(i => [i.key, i.to.id]), [['task-a2', 'kai'], ['lead-c', 'x-1'], ['task-c1', 'ana']])
})
