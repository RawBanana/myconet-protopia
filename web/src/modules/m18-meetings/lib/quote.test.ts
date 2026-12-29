import test from 'node:test'
import assert from 'node:assert/strict'
import { quoteFor, readTranscript } from './quote.ts'

const T = `[00:01] Mia: Good morning everyone, let us begin.
[00:09] Tom: The garden looks good after the rain.
[02:10] Mia: The spray bottles in the kitchen are all broken again.
[02:15] Tom: I can buy new spray bottles on Friday when I go to town.
[02:21] Mia: Great, thank you.
[05:40] Tom: The kitchen needs a new shelf at some point.`

test('finds the words behind a task, with what was said around them', () => {
  const q = quoteFor(T, 'Replace broken spray bottles', 'Tom will replace the broken spray bottles')
  assert.ok(q?.some(l => l.text.startsWith('The spray bottles in the kitchen') && l.speaker === 'Mia' && l.at === '02:10'))
  assert.ok(q!.length <= 3)
})
test('an exact line wins', () => {
  assert.ok(quoteFor(T, 'Anything', 'The garden looks good after the rain')?.some(l => l.at === '00:09'))
})
test('nothing that fits means nothing shown', () => {
  assert.equal(quoteFor(T, 'Book the concert hall for spring', null), null)
  assert.equal(quoteFor('', 'Replace broken spray bottles', null), null)
  assert.equal(quoteFor(null, 'x', null), null)
})
test('a line without a time or a speaker is kept as it is', () => {
  assert.deepEqual(readTranscript('Just words'), [{ at: null, speaker: null, text: 'Just words' }])
})
