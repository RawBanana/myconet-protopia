import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EMOJI_IDEAS, finderName, fit, moved, oneEmoji, solves, stopFromPin, stopPin } from './finds.ts'

test('a stop and its pin say the same thing', () => {
  for (const s of [{ find_id: 'a', place_id: null }, { find_id: null, place_id: 'b' }]) {
    assert.deepEqual(stopFromPin(stopPin({ ...s, clue: null, answer: null })), s)
  }
})

test('stops move one place and stay within the list', () => {
  assert.deepEqual(moved(['a', 'b', 'c'], 0, 1), ['b', 'a', 'c'])
  assert.deepEqual(moved(['a', 'b', 'c'], 2, 1), ['a', 'b', 'c'])
  assert.deepEqual(moved(['a', 'b', 'c'], 0, -1), ['a', 'b', 'c'])
})

test('a photo gets smaller, never bigger', () => {
  assert.deepEqual(fit(4032, 3024, 1600), { w: 1600, h: 1200 })
  assert.deepEqual(fit(800, 600, 1600), { w: 800, h: 600 })
})

test('who added it: the name, then the username', () => {
  assert.equal(finderName({ by: { first_name: 'Test', last_name: 'Person', username: 't' } }), 'Test Person')
  assert.equal(finderName({ by: { first_name: null, last_name: null, username: 't' } }), 't')
  assert.equal(finderName({ by: null }), null)
})

test('one emoji is kept whole, the last one typed; words are not emoji', () => {
  for (const e of EMOJI_IDEAS) assert.equal(oneEmoji(e), e)
  assert.equal(oneEmoji('\u{1F438}\u{1F98B}'), '\u{1F98B}')
  assert.equal(oneEmoji('\u{1F1E8}\u{1F1F7}'), '\u{1F1E8}\u{1F1F7}')
  for (const t of ['', 'bench', '7', '#', '<b>']) assert.equal(oneEmoji(t), null)
})

test('a riddle opens with its answer, however it is typed', () => {
  assert.ok(solves(' The ÉCHO! ', 'echo'))
  assert.ok(solves('el río', 'river, rio'))
  assert.ok(solves('a', 'A'))
  assert.ok(!solves('', 'echo'))
  assert.ok(!solves('?', '!'))
  assert.ok(!solves('ech', 'echo'))
})
