import test from 'node:test'
import assert from 'node:assert/strict'
import { canEditInitiative, initiativeProgress, isPastTarget } from './initiatives.ts'

const now = new Date(2026, 11, 21, 12, 0)
const task = (id: string, over = {}) => ({ id, status: 'backlog', circle: null, deadline: null, lead_user_id: null, people: [], initiative_id: 'A', ...over })
const step = (id: string, over = {}) => ({ id, project_id: null, status: 'backlog', circle: null, due_date: null, due_time: null, assignee_id: null, people: [], needs_review: false, initiative_id: null, ...over })

test('counts subtasks, tasks without subtasks and tasks of their own, across circles', () => {
  const p = initiativeProgress('A',
    [task('t1', { circle: 'art', lead_user_id: 'ana' }), task('t2', { circle: 'kitchen' }), task('x', { initiative_id: 'B' })],
    [step('s1', { project_id: 't1', status: 'done', assignee_id: 'bo' }), step('s2', { project_id: 't1' }), step('s3', { project_id: 'x' }),
      step('o1', { initiative_id: 'A', status: 'done', circle: 'art' }), step('o2')], now)
  assert.deepEqual([p.tasks, p.tasksDone, p.steps, p.stepsDone, p.pct], [3, 1, 4, 2, 50])
  assert.deepEqual(p.circles, ['art', 'kitchen'])
  assert.deepEqual(p.people, ['ana', 'bo'])
})

test('a done bigger task is wholly done, and its open subtasks are not late', () => {
  const p = initiativeProgress('A', [task('t1', { status: 'done' })], [step('s1', { project_id: 't1', due_date: '2026-12-01' }), step('s2', { project_id: 't1', status: 'done' })], now)
  assert.deepEqual([p.steps, p.stepsDone, p.pct, p.late], [2, 2, 100, 0])
})

test('drafts do not count, and an empty project is at 0', () => {
  const p = initiativeProgress('A', [], [step('d', { initiative_id: 'A', needs_review: true })], now)
  assert.deepEqual([p.tasks, p.steps, p.pct], [0, 0, 0])
})

test('never says 100% while something is open', () => {
  const steps = Array.from({ length: 300 }, (_, i) => step(`s${i}`, { initiative_id: 'A', status: i ? 'done' : 'backlog' }))
  assert.equal(initiativeProgress('A', [], steps, now).pct, 99)
})

test('late: yesterday is, today is not, a time today that has passed is, an idea never is', () => {
  const late = (over: object) => initiativeProgress('A', [], [step('s', { initiative_id: 'A', ...over })], now).late
  assert.equal(late({ due_date: '2026-12-20' }), 1)
  assert.equal(late({ due_date: '2026-12-21' }), 0)
  assert.equal(late({ due_date: '2026-12-21', due_time: '09:00:00' }), 1)
  assert.equal(late({ due_date: '2026-12-20', status: 'pending' }), 0)
})

test('past its target date, unless done', () => {
  assert.equal(isPastTarget({ status: 'active', target_date: '2026-12-20' }, now), true)
  assert.equal(isPastTarget({ status: 'active', target_date: '2026-12-21' }, now), false)
  assert.equal(isPastTarget({ status: 'done', target_date: '2026-12-20' }, now), false)
})

test('its lead, whoever started it and admins may change it', () => {
  const i = { created_by: 'ana', lead_user_id: 'bo' }
  assert.equal(canEditInitiative(i, 'ana', 'circle_lead'), true)
  assert.equal(canEditInitiative(i, 'bo', 'member'), true)
  assert.equal(canEditInitiative(i, 'cy', 'circle_lead'), false)
  assert.equal(canEditInitiative(i, 'cy', 'admin'), true)
  assert.equal(canEditInitiative(i, null, 'admin'), false)
})
