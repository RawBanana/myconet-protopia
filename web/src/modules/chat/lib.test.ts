// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { follows, foundIn, gifLink, groupsOf, inviteCode, klipyGifs, mayWrite, mentionAt, mentioned, merge, pieces, readyToRead, typingWords, whoIn, type Message, type ReadRow, type Topic } from './lib.ts'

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

test('the assistant\u2019s answer is cleaned: only known messages, known reasons, at most five ideas', () => {
  const got = foundIn('<think>{"x":1}</think>```json\n{"ideas":["A shared ride board","A shared ride board",3,"x"],"important":[{"id":7,"why":"question"},{"id":"8","why":"problem"},{"id":7,"why":"request"},{"id":3,"why":"question"},{"id":9,"why":"fun"},null],"answered":[2,5,2]}\n```', [7, 8, 9], [2])
  assert.deepEqual(got, { ideas: ['A shared ride board'], important: [{ id: 7, why: 'question' }, { id: 8, why: 'problem' }], answered: [2] })
  assert.deepEqual(foundIn('{}', [1], []), { ideas: [], important: [], answered: [] })
  assert.equal(foundIn('Nothing today.', [1], []), null)
  assert.equal(foundIn('{"ideas": [', [1], []), null)
})

test('a talk is read once it has gone quiet, or after two hours', () => {
  const at = (min: number, isNew = true): ReadRow => ({ id: 1, who: 1, at: new Date(1e12 - min * 60_000).toISOString(), answers: null, body: 'x', new: isNew })
  assert.equal(readyToRead([at(30), at(5)], 1e12), false)
  assert.equal(readyToRead([at(300, false), at(5)], 1e12), false)
  assert.equal(readyToRead([at(40), at(21)], 1e12), true)
  assert.equal(readyToRead([at(125), at(1)], 1e12), true)
  assert.equal(readyToRead([at(50, false)], 1e12), false)
})

test('a link to a GIF is known, a page on GIPHY becomes the GIF, anything else is text', () => {
  assert.equal(gifLink(' https://media3.giphy.com/media/abc/giphy.gif '), 'https://media3.giphy.com/media/abc/giphy.gif')
  assert.equal(gifLink('https://giphy.com/gifs/happy-dance-AbC123xyz'), 'https://media.giphy.com/media/AbC123xyz/giphy.gif')
  assert.equal(gifLink('look https://giphy.com/gifs/happy-dance-AbC123xyz'), null)
  assert.equal(gifLink('https://giphy.com.example.com/gifs/a-AbC123xyz'), null)
  assert.equal(gifLink('https://example.com/a.gif'), null)
})

test('KLIPY\u2019s answer is read in its own order, and a broken one is empty', () => {
  const file = (n: number) => ({ sm: { webp: { url: `https://static.klipy.com/${n}s.webp`, width: 220, height: 124 } }, md: { gif: { url: `https://static.klipy.com/${n}m.gif`, width: 640, height: 360 } } })
  const got = klipyGifs({ result: true, data: { data: [{ id: 2, slug: 'two', title: 'Two', file: file(2) }, { id: 3, slug: 'ad' }, { id: 1, slug: 'one', title: 'One', file: file(1) }], has_next: true } })
  assert.deepEqual(got.gifs.map(g => g.id), ['two', 'one'])
  assert.deepEqual(got.gifs[0].send, { url: 'https://static.klipy.com/2m.gif', w: 640, h: 360, alt: 'Two' })
  assert.equal(got.more, true)
  assert.deepEqual(klipyGifs(null), { gifs: [], more: false })
})

test('who is typing, in words', () => {
  assert.equal(typingWords([]), '')
  assert.equal(typingWords(['Ana Test']), 'Ana is typing')
  assert.equal(typingWords(['Ana Test', 'Leo']), 'Ana and Leo are typing')
  assert.equal(typingWords(['A', 'B', 'C']), '3 people are typing')
})

test('groups: the last one written in first, a new one on top, and how many people', () => {
  const t = (name: string, audience: Topic['audience'], last: number | null, people = 1) => ({ name, audience, people, last: last && { id: last } }) as unknown as Topic
  assert.deepEqual(groupsOf([t('General', 'community', 9), t('Old', 'group', 3), t('Busy', 'group', 8), t('New', 'group', null)]).map(x => x.name), ['New', 'Busy', 'Old'])
  assert.equal(whoIn(t('a', 'group', null)), '1 person')
  assert.equal(whoIn(t('a', 'group', null, 4)), '4 people')
  assert.equal(whoIn(t('a', 'community', null)), 'Everyone')
})

test('a chat between two, announcements, and the code in a link', () => {
  const g = (over: Partial<Topic>): Topic => ({ id: 'a', slug: 'g-a', name: 'A', about: '', audience: 'group', portalReads: false, sort: 0, notify: 'all', seen: 0, unread: 0, mentions: 0, last: null, ...over })
  assert.equal(whoIn(g({ kind: 'direct', people: 2 })), 'Only the two of you')
  assert.equal(mayWrite(g({ leadsWrite: true })), false)
  assert.equal(mayWrite(g({ leadsWrite: true, owner: true })), true)
  assert.equal(mayWrite(g({})), true)
  assert.equal(inviteCode('a1'.repeat(32)), 'a1'.repeat(32))
  for (const bad of ['', 'A1'.repeat(32), 'a1'.repeat(33), `${'a1'.repeat(32)}\n`, null, 4]) assert.equal(inviteCode(bad), null)
})
