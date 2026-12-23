import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anythingFrom, anythingQuick, anythingUser, readAnything } from './anything.ts'

const ctx = anythingFrom({
  anything: true, person: 'Androux',
  gaps: [{ id: 'g1', text: 'what is the email address of Alonso?', asked: true }, { id: 'g2', text: 'what does Shiva eat?', asked: false }],
  people: [{ id: 'p1', name: 'Alban Geci' }, { id: 'p2', name: 'Lynne' }], open_tasks: [{ id: 't1', title: 'Fix the gate', who: 'Alban', status: 'backlog', due_date: null }],
  last: [{ id: 'c1', text: 'task "Buy cement"' }], waiting: [{ id: 'w1', text: 'Message all guests' }], history: [{ from: 'us', text: 'Data gap: …' }, { from: 'them', text: 'hello there' }],
})!
const part = (x: object) => ({ kind: 'unsorted', text: 'x', gap: null, task: null, person: null, title: null, due_date: null, status: null, note_kind: null, is_bug: null, field: null, value: null, ...x })
const read = (x: object) => readAnything(ctx, JSON.stringify({ for_guest_services: false, small_talk: false, parts: [], undo: [], confirm: [], say: null, ...x }), 'the whole message', '2026-12-23')

test('only for people who may say anything', () => {
  assert.equal(anythingFrom({ team_number: true, tasks: [] }), null)
  assert.match(anythingUser(ctx, 'hello there', '2026-12-23'), /G1\. ASKED: what is the email address of Alonso\?/)
  assert.doesNotMatch(anythingUser(ctx, 'hello there', '2026-12-23'), /THEM: hello there/)
})
test('one message, several places', () => {
  const r = read({ parts: [
    part({ kind: 'answer', gap: 'G1', text: 'al@x.org' }), part({ kind: 'task', person: 'P1', title: 'Buy cement', due_date: '2027-01-04', text: 'We need cement' }),
    part({ kind: 'task_update', task: 't1', status: 'done', text: 'Hinge replaced' }), part({ kind: 'brain', note_kind: 'decision', text: 'No cars' }),
    part({ kind: 'feedback', is_bug: true, text: 'Calendar is slow' }), part({ kind: 'correction', person: 'P2', field: 'diet', value: 'vegan', text: 'Lynne is vegan' }), part({ kind: 'needs_ok', text: 'Tell all guests' }),
  ] })
  assert.deepEqual(r.items.map(i => i.kind), ['answer', 'task', 'task_update', 'brain', 'feedback', 'correction', 'needs_ok'])
  assert.deepEqual(r.items[1], { kind: 'task', title: 'Buy cement', text: 'We need cement', person_id: 'p1', due_date: '2027-01-04' })
})
test('what can’t be placed is kept, never dropped', () => {
  assert.deepEqual(read({ parts: [part({ kind: 'answer', gap: 'G9', text: 'a' }), part({ kind: 'task_update', task: 'T9', text: 'b' }), part({ kind: 'correction', person: 'P9', field: 'email', value: 'x', text: 'c' }), part({ kind: 'correction', person: 'P2', field: 'other', value: 'R1', text: 'd' })] }).items,
    ['a', 'b', 'c', 'd'].map(text => ({ kind: 'unsorted', text })))
  assert.deepEqual(read({}).items, [{ kind: 'unsorted', text: 'the whole message' }])
  assert.deepEqual(readAnything(ctx, 'not json', 'the whole message', '2026-12-23').items, [{ kind: 'unsorted', text: 'the whole message' }])
})
test('dates that can’t be right are left out', () => {
  assert.equal((read({ parts: [part({ kind: 'task', title: 'A b', due_date: '2026-02-31' })] }).items[0] as { due_date: string | null }).due_date, null)
})
test('undo, yes, laundry, thanks and questions', () => {
  assert.deepEqual(read({ undo: ['U1', 'U1', 'U7'], confirm: [{ key: 'W1', yes: true }] }).items, [{ kind: 'undo', capture_id: 'c1' }, { kind: 'confirm', capture_id: 'w1', yes: true }])
  assert.equal(read({ for_guest_services: true }).pass_on, true)
  assert.deepEqual(read({ small_talk: true }).items, [{ kind: 'passed_on', text: 'the whole message' }])
  assert.equal(read({ say: 'Alban has it.' }).say, 'Alban has it.')
  assert.equal(anythingQuick('End test please')?.items[0].kind, 'passed_on')
  assert.equal(anythingQuick('the end test'), null)
})
