// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathIn } from './native.ts'

test('a notification or link only opens pages of the portal', () => {
  const at = 'https://portal.example'
  assert.equal(pathIn('/chat?t=general', at), '/chat?t=general')
  assert.equal(pathIn('https://portal.example/auth/magic?token_hash=x', at), '/auth/magic?token_hash=x')
  assert.equal(pathIn('https://other.example/chat', at), null)
  assert.equal(pathIn('//other.example/chat', at), null)
  assert.equal(pathIn('javascript:alert(1)', at), null)
  assert.equal(pathIn(undefined, at), null)
})
