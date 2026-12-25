import test from 'node:test'
import assert from 'node:assert/strict'
import { isSessionCookie, isTemporary, serverAuth } from './keep-session.ts'

const REFRESH = 'https://db.example/auth/v1/token?grant_type=refresh_token'
const answers = (...statuses: number[]) => {
  let n = 0
  const ask = (async () => new Response('{}', { status: statuses[Math.min(n++, statuses.length - 1)] })) as typeof fetch
  return { ask, asked: () => n }
}

test('"not now" is not "signed out"', () => {
  for (const s of [409, 429, 500, 503]) assert.equal(isTemporary(s), true)
  for (const s of [200, 400, 401, 403]) assert.equal(isTemporary(s), false)
})

test('a refresh that fails once is tried again', async () => {
  const a = answers(409, 200), auth = serverAuth([0, 0], a.ask)
  assert.equal((await auth.fetch(REFRESH)).status, 200)
  assert.equal(auth.unsure(), false)
})

test('a refresh that keeps failing leaves the session alone', async () => {
  const a = answers(500), auth = serverAuth([0, 0], a.ask)
  assert.equal((await auth.fetch(REFRESH)).status, 500)
  assert.equal(a.asked(), 3)
  assert.equal(auth.unsure(), true)
})

test('a session that is over is over, asked once', async () => {
  const a = answers(400), auth = serverAuth([0, 0], a.ask)
  assert.equal((await auth.fetch(REFRESH)).status, 400)
  assert.equal(a.asked(), 1)
  assert.equal(auth.unsure(), false)
})

test('other calls pass through once', async () => {
  const a = answers(500), auth = serverAuth([0, 0], a.ask)
  await auth.fetch('https://db.example/rest/v1/events')
  assert.equal(a.asked(), 1)
  assert.equal(auth.unsure(), false)
})

test('session cookies', () => {
  assert.equal(isSessionCookie('sb-abc-auth-token'), true)
  assert.equal(isSessionCookie('sb-abc-auth-token.1'), true)
  assert.equal(isSessionCookie('sb-abc-auth-token-code-verifier'), false)
  assert.equal(isSessionCookie('navCollapsed'), false)
})
