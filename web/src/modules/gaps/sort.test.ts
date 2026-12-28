import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanItem, inWords, namedIn, suggest, toItem, type Draft } from './sort.ts'
import type { Gap } from './store.ts'

const people = [{ id: 'c', name: 'Cleo Marsh' }, { id: 'i1', name: 'Ivy Stone' }, { id: 'i2', name: 'Ivy Brook' }, { id: 'z', name: 'Zoë' }]
const draft = (x: Partial<Draft>): Draft => ({ kind: 'task', person: '', field: 'diet', value: '', gap: '', title: '', text: '', due: '', quantity: '', note: 'fact', bug: false, ...x })

test('a person is found only when it can be one', () => {
  assert.equal(namedIn('what Cleo Marsh eats', people)?.id, 'c')
  assert.equal(namedIn('ask cleo', people)?.id, 'c')
  assert.equal(namedIn('ask Ivy', people), null)
  assert.equal(namedIn('Ivy Brook leaves', people)?.id, 'i2')
  assert.equal(namedIn('zoe is here', people)?.id, 'z')
})
test('the first button is the likely next thing', () => {
  assert.deepEqual(suggest('They replied "Them" after we asked what Cleo Marsh eats (vegan or gluten free).', people, '2026-12-28'), { kind: 'correction', person: 'c', field: 'diet', label: 'Set what Cleo eats' })
  assert.equal(suggest('Help me figure out the schedule for next week', people, '2026-12-29').href, '/schedule?week=2027-01-04')
  assert.equal(suggest('The portal is slow', people, '2026-12-28').kind, 'feedback')
  assert.equal(suggest('We ran out of rice', people, '2026-12-28').kind, 'shop_add')
  assert.equal(suggest('Fix the gate', people, '2026-12-28').label, 'Make it a task')
})
test('a detail that is an open gap is saved as its answer', () => {
  const gaps = [{ id: 'g', profile_id: 'c', kind: 'diet' }] as Gap[]
  assert.deepEqual(toItem(draft({ kind: 'correction', person: 'c', value: 'vegan' }), gaps), { kind: 'answer', gap_id: 'g', text: 'vegan' })
  assert.deepEqual(toItem(draft({ kind: 'correction', person: 'c', value: 'vegan' }), []), { kind: 'correction', person_id: 'c', field: 'diet', value: 'vegan' })
  assert.equal(typeof toItem(draft({ kind: 'correction' }), gaps), 'string')
  assert.equal(typeof toItem(draft({ title: ' ' }), gaps), 'string')
})
test('only known parts go to the database', () => {
  assert.equal(typeof cleanItem({ kind: 'needs_ok' }), 'string')
  assert.equal(typeof cleanItem({ kind: 'task', person_id: 'x' }), 'string')
  assert.deepEqual(cleanItem({ kind: 'task', title: 'A', due_date: null, item_ids: ['x'] }), { kind: 'task', title: 'A' })
  assert.match(inWords('not clear'), /nothing was changed/)
})
