/**
 * Web Push with the platform's own crypto (Workers and Node), so it needs no package: the message encrypted for one browser
 * (RFC 8291, aes128gcm) and the header that says who sends it (VAPID, RFC 8292).
 */
export interface PushKeys { public: string; private: string }
export interface Device { endpoint: string; p256dh: string; auth: string }

type Bytes = Uint8Array<ArrayBuffer>
const utf8 = (s: string): Bytes => new TextEncoder().encode(s) as Bytes
export const b64url = (b: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const fromB64url = (s: string): Bytes =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) as Bytes
const join = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

const P256 = { name: 'ECDH', namedCurve: 'P-256' } as const
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' } as const

export async function makeKeys(): Promise<PushKeys> {
  const pair = await crypto.subtle.generateKey(SIGN, true, ['sign', 'verify']) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return { public: b64url(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer), private: jwk.d! }
}

const jwkOf = (pub: Uint8Array, d: string): JsonWebKey =>
  ({ kty: 'EC', crv: 'P-256', x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), d })

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

/** `fixed` is only for the test, which checks the RFC's own example */
export async function encrypt(text: string, to: Pick<Device, 'p256dh' | 'auth'>, fixed?: { salt: Bytes; keys: PushKeys }): Promise<Bytes> {
  const theirs = fromB64url(to.p256dh)
  let mine: Bytes, secretKey: CryptoKey
  if (fixed) {
    mine = fromB64url(fixed.keys.public)
    secretKey = await crypto.subtle.importKey('jwk', jwkOf(mine, fixed.keys.private), P256, false, ['deriveBits'])
  } else {
    const pair = await crypto.subtle.generateKey(P256, true, ['deriveBits']) as CryptoKeyPair
    mine = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer)
    secretKey = pair.privateKey
  }
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const theirKey = await crypto.subtle.importKey('raw', theirs, P256, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, secretKey, 256))
  const ikm = await hkdf(fromB64url(to.auth), shared, join(utf8('WebPush: info\0'), theirs, mine), 32)
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'])
  const iv = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12)
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(utf8(text), new Uint8Array([2]))))
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, sealed)
}

export async function vapid(endpoint: string, keys: PushKeys, subject: string, now = Date.now()): Promise<string> {
  const part = (o: object) => b64url(utf8(JSON.stringify(o)))
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`
  const key = await crypto.subtle.importKey('jwk', jwkOf(fromB64url(keys.public), keys.private), SIGN, false, ['sign'])
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(body))
  return `vapid t=${body}.${b64url(sig)}, k=${keys.public}`
}

/** 'gone': the browser took its permission back, so forget the device */
export async function push(to: Device, payload: object, keys: PushKeys, subject: string, topic: string): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const res = await fetch(to.endpoint, {
      method: 'POST', body: await encrypt(JSON.stringify(payload), to), redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: await vapid(to.endpoint, keys, subject), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        TTL: '86400', Urgency: 'high',
        // A phone that was off gets the topic's newest message, not all of them (32 characters at most)
        Topic: topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32),
      },
    })
    return res.ok ? 'sent' : res.status === 404 || res.status === 410 ? 'gone' : 'failed'
  } catch { return 'failed' }
}
