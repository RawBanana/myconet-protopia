/**
 * Notifications to the portal's iPhone and Android app (mobile/), through Google's messaging service, which hands the
 * iPhone's to Apple. One key for both: the Worker secret FIREBASE_SERVICE_ACCOUNT, the JSON file of a service account that
 * may only send messages. Without it the app's devices are skipped and browsers still get theirs (webpush.ts).
 */
import { b64url } from './webpush.ts'

/** An app's address in chat_push: this, then the phone's token */
export const APP = 'fcm:'
export interface Account { project_id: string; client_email: string; private_key: string }
export interface Note { title: string; body: string; url: string; tag: string; badge?: number }

export function readAccount(json: string | undefined): Account | null {
  if (!json) return null
  try {
    const a = JSON.parse(json) as Partial<Account>
    return a.project_id && a.client_email && a.private_key ? a as Account : null
  } catch { return null }
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token'

/** The signed request for an hour's access (RFC 7523) */
export async function assertion(a: Account, now = Date.now()): Promise<string> {
  const part = (o: object) => b64url(new TextEncoder().encode(JSON.stringify(o)))
  const at = Math.floor(now / 1000)
  const body = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: a.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: TOKEN_URL, iat: at, exp: at + 3600 })}`
  const der = Uint8Array.from(atob(a.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  return `${body}.${b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(body)))}`
}

let access: { token: string; until: number; who: string } | null = null
/** Access to send, kept until shortly before it runs out. Ask once before sending to many */
export async function accessFor(a: Account): Promise<string> {
  if (access && access.who === a.client_email && access.until > Date.now()) return access.token
  const res = await fetch(TOKEN_URL, {
    method: 'POST', signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: await assertion(a) }),
  })
  if (!res.ok) throw new Error(`Google refused the messaging key (${res.status})`)
  const got = await res.json() as { access_token: string; expires_in: number }
  access = { token: got.access_token, until: Date.now() + (got.expires_in - 120) * 1000, who: a.client_email }
  return access.token
}

/** What Google is asked to deliver: shown by the phone itself, so it arrives with the app closed too */
export function messageFor(token: string, n: Note): object {
  const badge = typeof n.badge === 'number' && n.badge >= 0 ? n.badge : undefined
  return { message: {
    token, notification: { title: n.title, body: n.body }, data: { url: n.url },
    android: { priority: 'HIGH', ttl: '86400s', notification: { channel_id: 'messages', tag: n.tag, ...(badge ? { notification_count: badge } : {}) } },
    apns: {
      headers: { 'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + 86400) },
      payload: { aps: { sound: 'default', 'thread-id': n.tag, ...(badge === undefined ? {} : { badge }) } },
    },
  } }
}

/** 'gone': the app was removed from that phone, so forget it */
export async function sendToApp(endpoint: string, n: Note, a: Account | null): Promise<'sent' | 'gone' | 'failed'> {
  if (!a) return 'failed'
  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
      method: 'POST', signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${await accessFor(a)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(messageFor(endpoint.slice(APP.length), n)),
    })
    if (res.ok) return 'sent'
    const said = await res.text()
    // Only this answer means the phone is gone; a wrong key or project also answers 400 or 404
    if (/"UNREGISTERED"/.test(said)) return 'gone'
    console.warn(`[chat] app notification not sent: ${res.status} ${said.slice(0, 200)}`)
    return 'failed'
  } catch (e) {
    console.warn(`[chat] app notification not sent: ${e instanceof Error ? e.message : e}`)
    return 'failed'
  }
}
