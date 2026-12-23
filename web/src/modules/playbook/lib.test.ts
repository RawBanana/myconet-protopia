import test from 'node:test'
import assert from 'node:assert/strict'
import { grouped, readInput, searchPages, slugify, type PlaybookPage } from './lib.ts'

const page = (p: Partial<PlaybookPage>): PlaybookPage => ({
  id: p.slug ?? 'x', slug: 'x', section: 'S', title: 'T', summary: '', body: '', audience: 'everyone', sort: 10, updated_at: '', ...p,
})

test('slugify drops accents and signs', () => {
  assert.equal(slugify('Café & meals: día 1!'), 'cafe-meals-dia-1')
  assert.equal(slugify('¿?'), '')
})

test('search needs every word, titles first', () => {
  const a = page({ slug: 'a', title: 'Kitchen', body: 'laundry is elsewhere' })
  const b = page({ slug: 'b', title: 'Laundry', body: 'five dollars a kilo' })
  assert.deepEqual(searchPages([a, b], 'laundry').map(p => p.slug), ['b', 'a'])
  assert.deepEqual(searchPages([a, b], 'laundry kilo').map(p => p.slug), ['b'])
  assert.deepEqual(searchPages([a, b], '  ').length, 2)
})

test('grouped keeps layers and sections in order', () => {
  const g = grouped([
    page({ slug: 't', audience: 'team', section: 'Ops', sort: 1 }),
    page({ slug: 'b', section: 'Stay', sort: 30 }),
    page({ slug: 'a', section: 'About', sort: 10 }),
    page({ slug: 'c', section: 'Stay', sort: 20 }),
  ])
  assert.deepEqual(g.map(x => x.audience), ['everyone', 'team'])
  assert.deepEqual(g[0].sections.map(s => [s.name, s.pages.map(p => p.slug)]), [['About', ['a']], ['Stay', ['c', 'b']]])
})

test('readInput refuses what the database would, and never guesses who reads it', () => {
  const ok = { title: 'Beds', section: 'Ops', body: 'x', audience: 'team', sort: 5 }
  assert.deepEqual(readInput(ok), { slug: 'beds', section: 'Ops', title: 'Beds', summary: '', body: 'x', audience: 'team', sort: 5 })
  assert.equal(readInput({ ...ok, audience: undefined }), 'Choose who can read it.')
  assert.equal(readInput({ ...ok, audience: 'public' }), 'Choose who can read it.')
  assert.equal(typeof readInput({ ...ok, title: 'Edit' }), 'string')
  assert.equal(typeof readInput({ ...ok, summary: 'x'.repeat(241) }), 'string')
  assert.equal(typeof readInput(null), 'string')
})
