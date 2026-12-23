// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { b64url, encrypt, fromB64url, makeKeys, vapid } from './webpush.ts'

test('encrypts as RFC 8291 says (its own example, section 5)', async () => {
  const out = await encrypt('When I grow up, I want to be a watermelon',
    { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    { salt: fromB64url('DGv6ra1nlYgDCS1FRnbzlw'), keys: {
      public: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
      private: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' } })
  assert.equal(b64url(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
})

test('the signature checks out with the public key', async () => {
  const keys = await makeKeys()
  const head = await vapid('https://fcm.googleapis.com/fcm/send/abc', keys, 'https://portal.example')
  const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(head)!
  assert.equal(k, keys.public)
  const [h, b, s] = jwt.split('.')
  assert.equal(JSON.parse(new TextDecoder().decode(fromB64url(b))).aud, 'https://fcm.googleapis.com')
  const pub = await crypto.subtle.importKey('raw', fromB64url(keys.public), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, fromB64url(s), new TextEncoder().encode(`${h}.${b}`)))
})
