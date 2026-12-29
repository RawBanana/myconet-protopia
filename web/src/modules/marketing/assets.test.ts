// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byName, endingFor, finds, idFromPublic, kindOf, publicPath, reasons, sizeWords, titleFrom, within, type Asset, type Folder } from './assets.ts'

const folders: Folder[] = [
  { id: 'a', name: 'Course', parent_id: null, created_by: null },
  { id: 'b', name: 'Set A', parent_id: 'a', created_by: null },
  { id: 'c', name: 'Logos', parent_id: null, created_by: null },
]
const asset = (over: Partial<Asset> = {}): Asset => ({
  id: '11111111-2222-3333-4444-555555555555', folder_id: 'b', name: 'Gold seed', path: 'x/y.png', small_path: null, bytes: 1, width: null, height: null,
  caption: 'Start on day one', status: 'draft', posted_where: null, posted_on: null, public_link: false, reason: 'Launch', uses: ['poll'], created_by: null, created_at: '', by: null, ...over,
})

test('a file name becomes a title', () => {
  assert.equal(titleFrom('1-gold_seed.png'), '1 gold seed')
  assert.equal(titleFrom('.png'), 'Untitled')
})
test('numbers sort as numbers', () => {
  assert.deepEqual([{ name: '10 b' }, { name: '9 a' }].sort(byName).map(x => x.name), ['9 a', '10 b'])
})
test('a folder holds what is in its folders', () => {
  assert.deepEqual([...within(folders, 'a')], ['a', 'b'])
  assert.deepEqual([...within(folders, 'c')], ['c'])
})
test('found by words, folder or status', () => {
  assert.ok(finds(asset(), folders, 'course gold'))
  assert.ok(finds(asset(), folders, 'DAY draft'))
  assert.ok(finds(asset(), folders, 'launch poll'))
  assert.ok(!finds(asset(), folders, 'gold logos'))
})
test('kinds and sizes', () => {
  assert.equal(kindOf('a/b.mov'), 'video')
  assert.equal(kindOf('a/b.pdf'), 'pdf')
  assert.equal(endingFor('text/html'), null)
  assert.equal(sizeWords(500), '1 KB')
  assert.equal(sizeWords(1.5 * 1048576), '1.5 MB')
})
test('only our own public addresses are read', () => {
  assert.equal(idFromPublic(publicPath(asset()).split('/').pop()!), asset().id)
  assert.equal(idFromPublic('../secret.png'), null)
  assert.equal(idFromPublic(asset().id), null)
})
test('each reason once, whatever the capitals', () => {
  assert.deepEqual(reasons([asset(), asset({ reason: 'launch' }), asset({ reason: null }), asset({ reason: 'A game' })]), ['A game', 'Launch'])
  assert.ok(reasons([], true).includes('Ask people'))
})
