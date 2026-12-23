import { test } from 'node:test'
import assert from 'node:assert/strict'
import { choiceWords, opportunities, stepTasks, type BoardTask, type Chosen } from './session.ts'
import type { Note, PathStep, Signal } from './lib.ts'

const NOW = new Date('2026-12-24T12:00:00Z')
const task = (id: string, o: Partial<BoardTask> = {}): BoardTask => ({ kind: 'task', id, title: id, status: 'backlog', project: null, due: null, owner: null, ownerId: null, high: false, changed: null, ...o })
const chosen = (ref_id: string, choice: Chosen['choice'], decided_at: string): Chosen => ({ id: ref_id, session_id: 's', kind: 'note', ref_id, title: ref_id, choice, step_title: null, owner_id: null, called_by: null, made_table: null, decided_at, decided_by: null })
const note = (id: string, kind: Note['kind']): Note => ({ id, body: id, kind, source: 'person', sorted_at: null, created_at: '', created_by: null })
const signal = (id: string, kind: 'task' | 'step' | 'link'): Signal => ({ id, source: 'ai', title: id, why: null, action: kind === 'link' ? { kind, href: '/' } : { kind, title: id }, status: 'open', created_at: '', decided_at: null, decided_by: null, made_table: null, made_id: null })
const steps = [{ id: 'st', initiative_id: 'camping' }] as PathStep[]
const project = (id: string, status = 'active') => ({ id, title: id, description: null, status, lead_user_id: null })

test('only what has no place yet is an opportunity, proposals first and loose tasks last', () => {
  const list = opportunities({
    signals: [signal('p', 'task'), signal('l', 'link')], notes: [note('i', 'idea'), note('f', 'fact')], steps, chosen: [],
    projects: [project('camping'), project('farm'), project('old', 'done')],
    tasks: [task('in-step', { project: 'camping' }), task('in-farm', { project: 'farm' }), task('b'), task('a', { high: true }), task('set-aside', { status: 'later' })],
  }, NOW)
  assert.deepEqual(list.map(o => o.id), ['p', 'l', 'i', 'farm', 'a', 'b'])
  assert.deepEqual(list.map(o => o.size), ['task', 'yesno', 'either', 'step', 'task', 'task'])
  assert.equal(list[3].tag, 'Project, 1 open task')
})

test('later comes back after four weeks, and dropped stays away', () => {
  const x = { signals: [], projects: [], tasks: [], steps, notes: [note('soon', 'idea'), note('back', 'idea'), note('gone', 'idea')] }
  const list = opportunities({ ...x, chosen: [chosen('soon', 'later', '2026-12-20T00:00:00Z'), chosen('back', 'later', '2026-11-20T00:00:00Z'), chosen('gone', 'drop', '2026-01-01T00:00:00Z')] }, NOW)
  assert.deepEqual(list.map(o => o.id), ['back'])
})

test('a step shows what is late, stuck or has nobody first', () => {
  const mine = stepTasks('camping', [
    task('fine', { project: 'camping', owner: 'A' }), task('nobody', { project: 'camping' }), task('late', { project: 'camping', due: '2026-12-23', owner: 'A' }),
    task('still', { project: 'camping', status: 'in_progress', owner: 'A', changed: '2026-12-01T00:00:00Z' }), task('elsewhere', { project: 'farm' }),
  ], '2026-12-24', NOW)
  assert.deepEqual(mine.map(t => [t.id, t.trouble]), [['late', 'late'], ['still', 'still'], ['nobody', 'nobody'], ['fine', null]])
  assert.deepEqual(stepTasks(null, [task('a')], '2026-12-24', NOW), [])
})

test('a choice says what it changed', () => {
  const c = { kind: 'task' as const, step_title: 'Open camping', made_table: null, owner_id: null }
  assert.equal(choiceWords({ ...c, choice: 'now' }), 'Now, in “Open camping”')
  assert.equal(choiceWords({ ...c, choice: 'drop' }), 'Dropped: moved to Later on the board')
  assert.equal(choiceWords({ ...c, kind: 'note', choice: 'later', step_title: null }), 'Later: comes back in four weeks')
  assert.equal(choiceWords({ ...c, kind: 'note', choice: 'next', made_table: 'brain_steps' }), 'A new step, right after the current one')
})
