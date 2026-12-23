/**
 * Admin › Inbox, the Instagram side, as plain functions (no database, no network) so they can be tested:
 * Meta's webhook signature and the messages in a webhook. Tests: instagram-parse.test.ts.
 * Meta's docs: developers.facebook.com/documentation/instagram-platform/webhooks
 */

/**
 * True when a webhook really came from Meta: X-Hub-Signature-256 is "sha256=" and the hex HMAC-SHA256 of the raw body
 * with the app's secret.
 */
export async function verifyMetaSignature(appSecret: string, header: string | null, body: string): Promise<boolean> {
  if (!appSecret || !header?.startsWith('sha256=')) return false
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(body)))].map(b => b.toString(16).padStart(2, '0')).join('')
  const given = header.slice(7).toLowerCase()
  if (given.length !== mac.length) return false
  let diff = 0
  for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ given.charCodeAt(i)
  return diff === 0
}

export interface IgEvent {
  /** Their Instagram-scoped id: the other person, whichever way the message went */
  contact: string
  direction: 'inbound' | 'outbound'
  mid: string
  text: string | null
  attachments: { type: string; url: string | null }[]
  /** A reply the team sent from the Instagram app itself (Meta echoes it back) */
  echo: boolean
  deleted: boolean
  at: string
}

type Messaging = {
  sender?: { id?: string }; recipient?: { id?: string }; timestamp?: number
  message?: { mid?: string; text?: string; is_echo?: boolean; is_deleted?: boolean; is_self?: boolean; attachments?: { type?: string; payload?: { url?: string } }[] }
}

/** The messages in one webhook delivery. Reads, reactions and other events are left out */
export function messagesIn(payload: unknown): IgEvent[] {
  const p = payload as { object?: string; entry?: { id?: string; messaging?: Messaging[] }[] }
  if (p?.object !== 'instagram' || !Array.isArray(p.entry)) return []
  const out: IgEvent[] = []
  for (const e of p.entry) {
    for (const m of e.messaging ?? []) {
      const msg = m.message
      if (!msg?.mid || msg.is_self) continue
      const echo = !!msg.is_echo
      const contact = echo ? m.recipient?.id : m.sender?.id
      if (!contact || !/^\d{3,40}$/.test(contact)) continue
      out.push({
        contact, direction: echo ? 'outbound' : 'inbound', mid: msg.mid.slice(0, 300), echo, deleted: !!msg.is_deleted,
        text: typeof msg.text === 'string' ? msg.text.slice(0, 4000) : null,
        attachments: (msg.attachments ?? []).slice(0, 10).map(a => ({ type: String(a.type ?? 'file').slice(0, 30), url: typeof a.payload?.url === 'string' ? a.payload.url : null })),
        at: new Date(typeof m.timestamp === 'number' ? m.timestamp : Date.now()).toISOString(),
      })
    }
  }
  return out
}
