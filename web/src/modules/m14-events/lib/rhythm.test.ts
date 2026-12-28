import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rhythm, type Dated } from './rhythm.ts'

const on = (title: string, days: number[], at = '08:00', to: string | null = '09:00'): Dated<string>[] => days.map(day => ({ event: `${title} ${day}`, day, title, at, to }))

test('what is on most days is said once, in the order of the day; the rest stays on its days', () => {
  const r = rhythm([...on('Co-work', [1, 2, 3, 4, 5, 6, 7], '09:00', '13:00'), ...on('Breakfast', [5, 1, 2, 3, 4]), ...on('Garden', [1, 3, 5]), ...on('Town Hall', [7], '14:30')])
  assert.deepEqual(r.daily.map(d => [d.title, d.days]), [['Breakfast', [1, 2, 3, 4, 5]], ['Co-work', [1, 2, 3, 4, 5, 6, 7]]])
  assert.deepEqual(r.daily[0].events[0], 'Breakfast 1')
  assert.deepEqual(r.rest, ['Garden 1', 'Garden 3', 'Garden 5', 'Town Hall 7'])
})

test('another time that day stays on that day', () => {
  const r = rhythm([...on('Breakfast', [1, 2, 3, 4, 5]), ...on('Breakfast', [6], '10:30', '11:30')])
  assert.deepEqual(r.rest, ['Breakfast 6'])
})

test('twice on one day is still one day, and names match in any case', () => {
  assert.equal(rhythm([...on('Yoga', [1, 1, 2, 3])]).daily.length, 0)
  assert.equal(rhythm([...on('Yoga', [1, 2]), ...on('YOGA', [3, 4])]).daily.length, 1)
})
