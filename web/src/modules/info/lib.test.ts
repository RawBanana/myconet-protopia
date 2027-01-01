import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { answers, cardFor, cardNote, cardPdf, sectionOf } from './lib.ts'

const page = (slug: string, body: string) => ({ slug, body, section: 'Safety', title: slug, summary: '', sort: 1 })

test('the schedule’s names find their card; meals and duties without one don’t', () => {
  const want: Record<string, string | null> = {
    'Kitchen cleaning crew': 'role-kitchen-cleaning-crew', 'Water refill / trash': 'role-water-refill', 'Sweeping overlord': 'role-sweeping-overlord',
    'Surface overlord': 'role-surface-overlord', 'Compost toilets: art house': 'role-compost-toilets', 'Shala + bathroom': 'role-yoga-shala',
    'Walkway sweeper': 'role-walkway-sweeper', 'Dorm bathroom lead': 'role-dorm-bathrooms', 'Garden gnome: chickens + compost': 'role-garden-gnome',
    'Feed the dog and cats': 'role-feed-animals', 'Prepare rooms for guests': 'role-prepare-rooms', Dinner: null, 'Hospitality team': null, 'Garden crew': null, Kombucha: null,
  }
  for (const [duty, card] of Object.entries(want)) assert.equal(cardFor(duty), card, duty)
})

test('every card has its page to print', () => {
  for (const duty of ['Water refill', 'Walkway', 'Shala', 'Surface', 'Dorm bath', 'Garden gnome', 'Sweeping overlord', 'Compost toilets', 'Kitchen cleaning', 'Prepare rooms', 'Feed the dog and cats'])
    assert.ok(existsSync(new URL(`../../../public${cardPdf(cardFor(duty)!)}`, import.meta.url)), duty)
})

test('a section ends at the next heading of its level, and curly quotes don’t matter', () => {
  const body = 'Intro\n\n## Can’t come?\n\nTell us.\n\n### Late\n\nToo.\n\n## Next\n\nNo.'
  assert.equal(sectionOf(body, "can't come?"), 'Tell us.\n\n### Late\n\nToo.')
  assert.equal(sectionOf(body, 'Gone'), null)
})

test('an answer needs its page; a renamed heading leaves the link; an emergency always has one', () => {
  const pages = [page('health', '## Snake bite\n\nCall.')]
  assert.deepEqual(answers([
    { ask: 'a', slug: 'health', heading: 'Snake bite' }, { ask: 'b', slug: 'health', heading: 'Old name' },
    { ask: 'c', slug: 'health', heading: 'Fire', otherwise: '911' }, { ask: 'd', slug: 'hidden' }, { ask: 'e', slug: 'hidden', otherwise: '911' },
  ], pages).map(a => [a.ask, a.text]), [['a', 'Call.'], ['b', null], ['c', '911'], ['e', '911']])
})

test('a card’s note comes from the page for people living here, and is gone when that page can’t be read', () => {
  const notes = page('role-card-notes', '## Water refill\n\n> Use both hands.\n\n## Walkway\n\nNo.')
  assert.equal(cardNote('Water refill', [notes]), '> Use both hands.')
  assert.equal(cardNote('Shala', [notes]), null)
  assert.equal(cardNote('Water refill', []), null)
})
