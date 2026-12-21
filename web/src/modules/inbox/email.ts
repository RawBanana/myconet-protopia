import type { SupabaseClient } from '@supabase/supabase-js'
import { smtpSendAll } from '@/modules/m18-meetings/lib/smtp'
import { bodyOf, parseAddress, quoteBelow, referencesFor, replySubject, textToHtml } from './email-parse'

/**
 * Admin › Inbox, the email side, on the server only. Emails to the community's address (config "inbox.email", e.g.
 * info@protopia.community) are forwarded by Gmail to Resend, which calls POST /api/email/inbound; that route checks
 * Resend's signature and calls `saveInbound`, which fetches the whole email from Resend and keeps it in
 * public.email_messages. A reply from the page goes out by SMTP as that address (`sendReply`), so it threads in the
 * guest's mail app and sits in Gmail's Sent folder. Table: instance/migrations/20270212900000_protopia_inbox_email.sql
 */

export const EMAIL_MIGRATION = 'instance/migrations/20270212900000_protopia_inbox_email.sql'

/** The community's inbox address, or '' when email isn't set up (config "inbox.email") */
export const inboxAddress = () => (process.env.INBOX_EMAIL ?? '').toLowerCase()
/** Replies can be sent: the address, its SMTP server and the INBOX_SMTP_PASSWORD secret are all there */
export const canSend = () => Boolean(inboxAddress() && process.env.INBOX_SMTP_HOST && process.env.INBOX_SMTP_PASSWORD)

export const EMAIL_COLUMNS =
  'id, direction, source, message_id, in_reply_to, references, contact_email, contact_name, mailbox, cc, subject, body_text, ' +
  'body_html, attachments, authentication, status, error, sent_at, created_at, updated_at'

export interface EmailAttachment { id: string; filename: string | null; content_type: string | null; size: number | null }

export interface EmailMessage {
  id: string
  direction: 'inbound' | 'outbound'
  source: string
  message_id: string | null
  in_reply_to: string | null
  references: string | null
  contact_email: string
  contact_name: string | null
  mailbox: string
  cc: string[]
  subject: string | null
  body_text: string | null
  body_html: string | null
  attachments: EmailAttachment[]
  authentication: { spf?: string; dkim?: string; dmarc?: string } | null
  status: 'received' | 'sending' | 'sent' | 'failed'
  error: string | null
  sent_at: string | null
  created_at: string
  updated_at: string
}

export class EmailError extends Error {
  constructor(message: string, public status = 500) { super(message) }
}

function friendly(e: { code?: string; message: string }): EmailError {
  if (e.code === 'PGRST205' || e.code === '42P01') return new EmailError(`Email needs a database change that hasn't been applied yet (${EMAIL_MIGRATION}).`, 503)
  return new EmailError(e.message)
}

/** The newest emails, or (with `since`) every one added or changed after then. Service client, after the admin check */
export async function readEmails(db: SupabaseClient, since?: string): Promise<EmailMessage[]> {
  let q = db.from('email_messages').select(EMAIL_COLUMNS)
  if (since) q = q.gt('updated_at', since).order('updated_at', { ascending: false }).limit(500)
  else q = q.order('created_at', { ascending: false }).limit(300)
  const { data, error } = await q
  if (error) throw friendly(error)
  return (data ?? []) as unknown as EmailMessage[]
}

// ── Incoming: Resend's webhook ───────────────────────────────────────────────

const RESEND = 'https://api.resend.com'

async function resend<T>(path: string): Promise<T> {
  const key = process.env.RESEND_API_KEY
  if (!key) throw new EmailError('RESEND_API_KEY is not set.', 503)
  const res = await fetch(`${RESEND}${path}`, { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store' })
  if (!res.ok) throw new EmailError(`Resend answered ${res.status} for ${path.split('/').slice(0, 3).join('/')}.`, 502)
  return res.json() as Promise<T>
}

interface ReceivedEmail {
  id: string
  from: string
  to: string[] | null
  cc: string[] | null
  subject: string | null
  html: string | null
  text: string | null
  headers: Record<string, string | string[] | undefined> | null
  message_id: string | null
  created_at: string
  authentication: { spf?: string; dkim?: string; dmarc?: string } | null
  attachments: { id: string; filename?: string | null; content_type?: string | null; size?: number | null }[] | null
}

const header = (h: ReceivedEmail['headers'], name: string): string | null => {
  if (!h) return null
  const key = Object.keys(h).find(k => k.toLowerCase() === name)
  const v = key ? h[key] : undefined
  return Array.isArray(v) ? v.join(' ') : v ?? null
}
const clip = (s: string | null | undefined, n: number) => (s == null ? null : s.slice(0, n))

/**
 * Fetches one received email from Resend and saves it. A delivery Resend repeats saves nothing new (provider_id is
 * unique). Mail that our own address sent (a copy coming back through forwarding) is skipped: the reply is already
 * saved from the portal. Returns what happened, for the webhook's answer and Resend's log.
 */
export async function saveInbound(db: SupabaseClient, emailId: string): Promise<'saved' | 'duplicate' | 'ours'> {
  if (!/^[0-9a-f-]{36}$/i.test(emailId)) throw new EmailError('Not an email id.', 400)
  const e = await resend<ReceivedEmail>(`/emails/receiving/${emailId}`)
  const from = parseAddress(header(e.headers, 'from') ?? e.from)
  if (!from) throw new EmailError('The email has no sender address.', 422)
  const mailbox = inboxAddress() || (e.to?.[0] ?? '').toLowerCase()
  if (from.email === mailbox) return 'ours'
  const date = header(e.headers, 'date')
  const row = {
    direction: 'inbound',
    source: 'email',
    provider_id: e.id,
    message_id: clip(e.message_id ?? header(e.headers, 'message-id'), 998),
    in_reply_to: clip(header(e.headers, 'in-reply-to'), 998),
    references: clip(header(e.headers, 'references'), 8000),
    contact_email: from.email,
    contact_name: clip(from.name, 200),
    mailbox,
    cc: (e.cc ?? []).map(c => parseAddress(c)?.email).filter((x): x is string => !!x).slice(0, 50),
    subject: clip(e.subject, 998),
    body_text: clip(e.text, 200000),
    body_html: clip(e.html, 1000000),
    attachments: (e.attachments ?? []).map(a => ({ id: a.id, filename: a.filename ?? null, content_type: a.content_type ?? null, size: a.size ?? null })),
    authentication: e.authentication ?? null,
    status: 'received',
    sent_at: date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString() : e.created_at,
  }
  const { error } = await db.from('email_messages').insert(row)
  if (error) {
    if (error.code === '23505') return 'duplicate'
    throw friendly(error)
  }
  return 'saved'
}

/** A short-lived link to one attachment of a received email (Resend keeps the files) */
export async function attachmentLink(db: SupabaseClient, messageId: string, attachmentId: string): Promise<string> {
  const { data, error } = await db.from('email_messages').select('provider_id, attachments').eq('id', messageId).maybeSingle()
  if (error) throw friendly(error)
  const atts = (data?.attachments ?? []) as EmailAttachment[]
  if (!data?.provider_id || !atts.some(a => a.id === attachmentId)) throw new EmailError('No such attachment.', 404)
  const a = await resend<{ download_url?: string }>(`/emails/receiving/${data.provider_id}/attachments/${attachmentId}`)
  if (!a.download_url?.startsWith('https://')) throw new EmailError('Resend gave no download link.', 502)
  return a.download_url
}

// ── Outgoing: a reply from the page ──────────────────────────────────────────

const validEmail = (s: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s)

/**
 * Sends one email as the inbox address and keeps it in the conversation. It answers the newest email from that person
 * (subject "Re: …", In-Reply-To and References, the earlier email quoted under it) unless `subject` starts a new one.
 * `clientRef` (a uuid made by the page) is unique, so a retry never sends twice.
 */
export async function sendReply(db: SupabaseClient, by: string,
  input: { to: string; text: string; subject?: string | null; clientRef: string }): Promise<{ id: string | null; status: string; duplicate: boolean }> {
  const mailbox = inboxAddress()
  if (!mailbox) throw new EmailError('Email isn’t set up for this community (config "inbox.email").', 404)
  if (!canSend()) throw new EmailError('Replies need the INBOX_SMTP_PASSWORD secret first. Nothing was sent.', 503)
  const to = input.to.trim().toLowerCase()
  if (!validEmail(to)) throw new EmailError('That email address isn’t valid.', 400)
  const text = input.text.replace(/\r\n/g, '\n')
  if (!text.trim()) throw new EmailError('The email is empty.', 400)
  if (text.length > 50000) throw new EmailError('That email is too long.', 400)

  const { data: prevRows, error: prevError } = await db.from('email_messages')
    .select('message_id, references, subject, contact_name, body_text, body_html, sent_at, created_at')
    .eq('contact_email', to).eq('direction', 'inbound').order('created_at', { ascending: false }).limit(1)
  if (prevError) throw friendly(prevError)
  const prev = (prevRows ?? [])[0] as (Pick<EmailMessage, 'message_id' | 'references' | 'subject' | 'contact_name' | 'body_text' | 'body_html' | 'sent_at' | 'created_at'>) | undefined
  const fresh = !!input.subject?.trim()
  const subject = fresh ? input.subject!.trim().slice(0, 300) : replySubject(prev?.subject)
  const thread = !fresh && prev ? prev : null
  const when = thread ? new Date(thread.sent_at ?? thread.created_at).toUTCString().replace(/:\d\d GMT$/, ' GMT') : ''
  const full = thread
    ? quoteBelow(text, { from: thread.contact_name ? `${thread.contact_name} <${to}>` : to, when, body: bodyOf(thread) })
    : text
  const messageId = `<${crypto.randomUUID()}@${mailbox.split('@')[1]}>`
  const references = thread ? referencesFor(thread) : null

  const { data: row, error } = await db.from('email_messages').insert({
    direction: 'outbound', source: 'portal', status: 'sending', client_ref: input.clientRef, sent_by: by,
    message_id: messageId, in_reply_to: thread?.message_id ?? null, references,
    contact_email: to, contact_name: prev?.contact_name ?? null, mailbox, subject, body_text: text,
  }).select('id').single()
  if (error) {
    if (error.code === '23505') return { id: null, status: 'sending', duplicate: true }
    throw friendly(error)
  }

  let failure: string | null
  try {
    ;[failure] = await smtpSendAll({
      host: process.env.INBOX_SMTP_HOST!, port: Number(process.env.INBOX_SMTP_PORT || 465),
      username: process.env.INBOX_SMTP_USER || mailbox, password: process.env.INBOX_SMTP_PASSWORD!,
      from: mailbox, fromName: process.env.INBOX_NAME || mailbox,
    }, [{ to, subject, text: full, html: textToHtml(full), messageId, inReplyTo: thread?.message_id ?? null, references }])
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e)
  }
  const done = failure
    ? { status: 'failed', error: failure.slice(0, 1000) }
    : { status: 'sent', sent_at: new Date().toISOString() }
  await db.from('email_messages').update(done).eq('id', row.id)
  if (failure) throw new EmailError(`Not sent: ${failure}`, 502)
  return { id: row.id, status: 'sent', duplicate: false }
}
