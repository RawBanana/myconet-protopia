import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sizedPhoto, WHOLE_PICTURE_SCRIPT } from './whole-picture.ts'

test('an uploaded photo gets smaller copies, a local one is left alone', () => {
  const p = sizedPhoto('https://example.org/a b.jpg')
  assert.ok(p.src.startsWith('/_next/image?url=https%3A%2F%2Fexample.org%2Fa%20b.jpg&w=828'))
  assert.equal(p.srcSet?.split(', ').length, 5)
  assert.deepEqual(sizedPhoto('/app/icon.png'), { src: '/app/icon.png' })
  assert.deepEqual(sizedPhoto('blob:https://example.org/1'), { src: 'blob:https://example.org/1' })
})

test('the script in the head is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function(WHOLE_PICTURE_SCRIPT))
})
