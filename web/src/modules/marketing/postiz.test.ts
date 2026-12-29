// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channelsOf, dueCheck, nextPost, readPost, settingsFor, whyNot, wordsFor, type Post } from './postiz.ts'

const png = { ending: 'png', bytes: 1000, caption: 'Hello' }
const post = (over: Partial<Post> = {}): Post => ({ id: '1', asset_id: 'a', channel_id: 'c', channel_name: 'Ours', platform: 'instagram', post_at: '2027-01-06T14:00:00.000Z', state: 'scheduled', error: null, url: null, checked_at: '2027-01-06T13:30:00.000Z', ...over })

test('only channels in the community’s own group', () => {
  const list = channelsOf([
    { id: '1', name: 'Ours', identifier: 'instagram', customer: { name: 'our place ' } },
    { id: '2', name: 'A company', identifier: 'linkedin-page', customer: { name: 'Company' } },
    { id: '3', name: 'No group', identifier: 'instagram' },
    { id: '4', name: 'Old', identifier: 'facebook', refreshNeeded: true, customer: { name: 'Our Place' } },
    { id: '5', name: 'Unknown kind', identifier: 'skool', customer: { name: 'Our Place' } },
  ], 'Our Place')
  assert.deepEqual(list.map(c => [c.id, c.ready]), [['1', true], ['4', false]])
  assert.deepEqual(channelsOf({ error: 'x' }, 'Our Place'), [])
})
test('what a channel doesn’t take is said before it’s sent', () => {
  assert.equal(whyNot('instagram', png, false), null)
  assert.match(whyNot('youtube', png, false)!, /clips/)
  assert.match(whyNot('instagram', { ...png, ending: 'mov' }, false)!, /MP4/)
  assert.match(whyNot('threads', { ...png, caption: 'x'.repeat(501) }, false)!, /500/)
  assert.equal(whyNot('instagram', { ...png, caption: 'x'.repeat(3000) }, true), null)
  assert.match(whyNot('facebook', png, true)!, /stories/)
  assert.ok(whyNot('skool', png, false))
})
test('LinkedIn gets the words without the hashtags', () => {
  const words = 'Half an idea is enough.\n\nLink in bio.\n\n#incubator #costarica'
  assert.equal(wordsFor('instagram', words), words)
  assert.equal(wordsFor('linkedin-page', words), 'Half an idea is enough.\n\nLink in bio.')
  assert.equal(wordsFor('linkedin', 'Come by. #mud #jungle'), 'Come by.')
  assert.equal(wordsFor('linkedin', 'Come by #mud #jungle'), 'Come by')
  assert.equal(wordsFor('linkedin', 'We build with #mud every week, #1 on the list'), 'We build with mud every week, #1 on the list')
  assert.equal(wordsFor('linkedin', 'See https://example.test/#place'), 'See https://example.test/#place')
  assert.equal(wordsFor('linkedin', '#niñez #construcción'), '')
  assert.equal(wordsFor('linkedin', null), '')
  assert.equal(whyNot('linkedin', { ...png, caption: `${'x'.repeat(2995)} #one #two` }, false), null)
})
test('each platform gets its own settings', () => {
  assert.deepEqual(settingsFor('instagram', 'Gold', false, { story: true, ai: true }), { __type: 'instagram', post_type: 'story', made_with_ai: true })
  assert.deepEqual(settingsFor('linkedin-page', 'Gold', false, { story: false, ai: true }), { __type: 'linkedin-page' })
  assert.equal(settingsFor('tiktok', 'Gold', true, { story: false, ai: true }).video_made_with_ai, true)
  assert.equal('video_made_with_ai' in settingsFor('tiktok', 'Gold', false, { story: false, ai: true }), false)
})
test('what Postiz says is read back', () => {
  const list = [{ id: 'p', state: 'PUBLISHED', publishDate: '2027-01-06T14:00:00Z', releaseURL: 'https://example.test/p' }, { id: 'e', state: 'ERROR', error: 'No' }, { id: 'j', state: 'QUEUE', releaseURL: 'javascript:1' }]
  assert.deepEqual(readPost(list, 'p'), { state: 'published', error: null, url: 'https://example.test/p', post_at: '2027-01-06T14:00:00.000Z' })
  assert.equal(readPost(list, 'e')?.error, 'No')
  assert.equal(readPost(list, 'j')?.state, 'scheduled')
  assert.equal(readPost(list, 'gone')?.state, 'cancelled')
  assert.equal(readPost([{ id: 'x', state: 'NEW THING' }], 'x'), null)
})
test('Postiz is asked when its time has come, or once an hour', () => {
  const at = (t: string) => Date.parse(`2027-01-06T${t}:00Z`)
  assert.equal(dueCheck([post()], at('13:50')), false)
  assert.equal(dueCheck([post()], at('14:01')), true)
  assert.equal(dueCheck([post({ checked_at: '2027-01-06T14:00:30.000Z' })], at('14:01')), false)
  assert.equal(dueCheck([post({ post_at: '2027-02-01T14:00:00.000Z' })], at('14:31')), true)
  assert.equal(dueCheck([post({ state: 'published' })], at('20:00')), false)
})
test('the next post of a file', () => {
  assert.equal(nextPost([post({ id: '2', post_at: '2027-01-08T14:00:00.000Z' }), post(), post({ id: '3', state: 'error', post_at: '2027-01-01T14:00:00.000Z' })], 'a')?.id, '1')
  assert.equal(nextPost([], 'a'), null)
})
