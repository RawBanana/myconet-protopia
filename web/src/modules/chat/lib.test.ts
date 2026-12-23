// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { follows, ideasFrom, mentionAt, mentioned, merge, pieces, type Message } from './lib.ts'

const msg = (id: number, over: Partial<Message> = {}): Message => ({
  id, topic: 't', author: 'a', name: 'Ana', avatar: null, body: `m${id}`, at: '2026-12-23T10:00:00Z', edited: false, removed: false,
  ref: `r${id}`, reply: null, mentions: [], reactions: [], reports: 0, ...over,
})

test('the saved message replaces the one being sent, others keep their place', () => {
  const have = [msg(1), msg(-1, { ref: 'x', state: 'sending' }), msg(-2, { ref: 'y', state: 'sending' })]
  assert.deepEqual(merge(have, [msg(2, { ref: 'x' })]).map(m => m.id), [1, 2, -2])
  assert.deepEqual(merge([msg(-1, { state: 'sending' }), msg(-2, { state: 'sending' })], [msg(5)]).map(m => m.id), [5, -1, -2])
})

test('an edited message is replaced in place', () => {
  assert.deepEqual(merge([msg(1), msg(2)], [msg(1, { body: 'new' })]).map(m => m.body), ['new', 'm2'])
})

test('links and mentions are found, punctuation stays outside', () => {
  assert.deepEqual(pieces('See https://a.co/x. Ok @Ana Paz!', ['Ana', 'Ana Paz']), [
    { kind: 'text', text: 'See ' }, { kind: 'link', text: 'https://a.co/x' }, { kind: 'text', text: '. Ok ' },
    { kind: 'mention', text: '@Ana Paz' }, { kind: 'text', text: '!' },
  ])
  assert.deepEqual(pieces('@Anabel', ['Ana']), [{ kind: 'text', text: '@Anabel' }])
  assert.deepEqual(pieces('javascript:alert(1)', []), [{ kind: 'text', text: 'javascript:alert(1)' }])
  assert.deepEqual(pieces('(https://a.co/x)', [])[1], { kind: 'link', text: 'https://a.co/x' })
})

test('the mention being typed', () => {
  assert.deepEqual(mentionAt('hi @an', 6), { from: 3, query: 'an' })
  assert.equal(mentionAt('mail me at a@b', 14), null)
  assert.deepEqual(mentioned('hi @Ana', [{ id: '1', name: 'Ana', avatar: null }, { id: '2', name: 'Leo', avatar: null }]), ['1'])
})

test('a name shows again after five minutes, for someone else, and on a reply', () => {
  assert.equal(follows(msg(1), msg(2)), true)
  assert.equal(follows(msg(1), msg(2, { at: '2026-12-23T10:06:00Z' })), false)
  assert.equal(follows(msg(1), msg(2, { author: 'b' })), false)
})

test('ideas are read from the answer, whatever surrounds them', () => {
  assert.deepEqual(ideasFrom('<think>[1]</think>```json\n["A shared ride board", "A shared ride board", 3, "x"]\n```'), ['A shared ride board'])
  assert.deepEqual(ideasFrom('No ideas today.'), [])
})
