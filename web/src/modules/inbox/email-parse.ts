/**
 * Admin › Inbox, the email side, as plain functions (no database, no network) so they can be tested:
 * the webhook's signature check, addresses, subjects, quoted text and reply threading. Tests: email-parse.test.ts.
 */

/** "Ana Ruiz <Ana@Example.com>" → { name: 'Ana Ruiz', email: 'ana@example.com' }; a bare address has no name */
export function parseAddress(raw: string | null | undefined): { name: string | null; email: string } | null {
  if (!raw) return null
  const s = raw.trim()
  const angle = s.match(/^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/)
  const email = (angle ? angle[2] : s).trim().toLowerCase()
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(email)) return null
  const name = angle ? angle[1].trim().replace(/^"(.*)"$/, '$1').trim() : ''
  return { name: name || null, email }
}

/** "Hello" → "Re: Hello"; a subject that already starts with Re: keeps one */
export function replySubject(subject: string | null | undefined): string {
  const s = (subject ?? '').replace(/[\r\n]+/g, ' ').trim()
  if (!s) return 'Re: your message'
  return /^re\s*:/i.test(s) ? s : `Re: ${s}`
}

/** The thread's subject without Re:/Fwd: in front, for the conversation list */
export function baseSubject(subject: string | null | undefined): string {
  return (subject ?? '').replace(/^(\s*(re|fwd?|aw|rv)\s*:\s*)+/i, '').trim()
}

/**
 * The new part of an email and the quoted earlier messages under it ("On Mon, … wrote:", "> …", Outlook's
 * "From: … Sent: …" block, "-----Original Message-----"), so the page shows what's new and folds the rest.
 */
export function splitQuoted(text: string): { main: string; quoted: string } {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let cut = -1
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim()
    const joined = `${l} ${lines[i + 1]?.trim() ?? ''}`
    if (/^-{2,}\s*(original message|forwarded message)\s*-{2,}$/i.test(l)) { cut = i; break }
    if (/^(on|el|le|am)\s.+(wrote|escribió|a écrit|schrieb)\s*:\s*$/i.test(l)) { cut = i; break }
    // Gmail wraps the "On … wrote:" line in two
    if (/^on\s.+/i.test(l) && /\swrote\s*:\s*$/i.test(joined) && !/wrote\s*:\s*$/i.test(l)) { cut = i; break }
    if (/^from:\s.+/i.test(l) && lines.slice(i + 1, i + 5).some(x => /^(sent|date|to|subject):/i.test(x.trim()))) { cut = i; break }
    if (l.startsWith('>') && lines.slice(i).every(x => !x.trim() || x.trim().startsWith('>'))) { cut = i; break }
  }
  if (cut <= 0) return { main: text.trim(), quoted: '' }
  return { main: lines.slice(0, cut).join('\n').trim(), quoted: lines.slice(cut).join('\n').trim() }
}

/** HTML to readable text, for emails that come with HTML only. The page never renders the HTML itself */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
      const t = inner.replace(/<[^>]+>/g, '').trim()
      return !t || t === href || href.startsWith('mailto:') ? t || href : `${t} (${href})`
    })
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The text an email shows: its plain text, or its HTML as text */
export const bodyOf = (m: { body_text: string | null; body_html: string | null }) =>
  (m.body_text && m.body_text.trim()) ? m.body_text : m.body_html ? htmlToText(m.body_html) : ''

/** The References header for a reply: the earlier one's references, then its Message-ID (the last 10 ids, so the header stays short) */
export function referencesFor(prev: { message_id: string | null; references: string | null } | null): string | null {
  if (!prev) return null
  const ids = [...(prev.references ?? '').split(/\s+/), prev.message_id ?? ''].filter(x => /^<[^<>\s]+>$/.test(x))
  return ids.length ? [...new Set(ids)].slice(-10).join(' ') : null
}

/** The earlier email under a reply, as mail apps quote it */
export function quoteBelow(text: string, prev: { from: string; when: string; body: string } | null): string {
  if (!prev?.body.trim()) return text
  const quoted = splitQuoted(prev.body).main.split('\n').map(l => `> ${l}`).join('\n')
  return `${text.trimEnd()}\n\nOn ${prev.when}, ${prev.from} wrote:\n${quoted}\n`
}

/** Plain text as simple HTML: escaped, links clickable, quoted lines in a grey block */
export function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const link = (s: string) => s.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)\]]/g, u => `<a href="${u}">${u}</a>`)
  const lines = text.split('\n')
  const out: string[] = []
  let quote: string[] = []
  const flush = () => {
    if (quote.length) out.push(`<blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex;color:#555">${quote.join('<br>')}</blockquote>`)
    quote = []
  }
  for (const l of lines) {
    if (l.startsWith('>')) { quote.push(link(esc(l.replace(/^>\s?/, '')))); continue }
    flush()
    out.push(`${link(esc(l))}<br>`)
  }
  flush()
  return `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5">${out.join('\n')}</div>`
}

// ── The webhook's signature (Resend signs with Svix) ─────────────────────────

const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
const toB64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)))

/**
 * True when a webhook really came from Resend: HMAC-SHA256 of "<svix-id>.<svix-timestamp>.<raw body>" with the
 * signing secret (whsec_…, base64 after the prefix) matches one of the "v1,<base64>" signatures, and the timestamp is
 * within five minutes of now (an old delivery replayed later is refused).
 */
export async function verifySvix(secret: string, headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string, now = Date.now()): Promise<boolean> {
  const { id, timestamp, signature } = headers
  if (!secret || !id || !timestamp || !signature) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 300) return false
  let key: Uint8Array
  try { key = fromB64(secret.replace(/^whsec_/, '')) } catch { return false }
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = toB64(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${id}.${timestamp}.${body}`)))
  return signature.split(/\s+/).some(part => {
    const [version, sig] = part.split(',')
    if (version !== 'v1' || !sig || sig.length !== mac.length) return false
    let diff = 0
    for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ sig.charCodeAt(i)
    return diff === 0
  })
}
