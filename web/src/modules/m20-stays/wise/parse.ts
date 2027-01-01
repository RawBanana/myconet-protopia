/**
 * What Wise says, as facts the portal keeps (wise_keep). No network and no database. Three sides of one account:
 * - the webhook: `account-details-payment#state-change` (bank transfers, with the sender's name) and `balances#update` or the older
 *   `balances#credit` (everything that comes in, without a name). None of them has the message the payer wrote.
 * - the statement: name and message, only for accounts in the countries where Wise allows it with a personal key.
 * - the activity list: names, no message.
 * Payload shapes: docs.wise.com, read 1 January 2027. Not seen with a real payment yet.
 */
import { nameWords } from '../lib/names.ts'

export type WiseSource = 'webhook' | 'balance' | 'credit' | 'statement' | 'activity' | 'email'
export interface WiseFact {
  source: WiseSource
  /** Its number on that side */
  id: string
  at: string | null
  amount: number | null
  currency: string | null
  sender: string | null
  reference: string | null
  subject?: string | null
  /** Cancelled or sent back: what it counted for is taken off */
  returned?: boolean
  /** Not clear that it came in: it may add a name to a payment that is there, never make one */
  onlyFill?: boolean
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {})
const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : null)
const num = (v: unknown) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN; return Number.isFinite(n) && Math.abs(n) < 1e8 ? Math.round(n * 100) / 100 : null }
const cur = (v: unknown) => { const s = str(v, 10)?.toUpperCase() ?? null; return s && /^[A-Z]{3}$/.test(s) ? s : null }
const time = (v: unknown) => { const s = str(v, 40); return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : null }

/** The words of a sender's name in order, as the database keeps them (private.wise_words) */
export const senderWords = (s: string | null | undefined) => [...new Set(nameWords(s))].sort().join(' ')

// ── The webhook ──────────────────────────────────────────────────────────────
/** Wise's production key (docs.wise.com › Webhooks › Event handling). WISE_WEBHOOK_KEY replaces it, should Wise change it */
export const WISE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvO8vXV+JksBzZAY6GhSO
XdoTCfhXaaiZ+qAbtaDBiu2AGkGVpmEygFmWP4Li9m5+Ni85BhVvZOodM9epgW3F
bA5Q1SexvAF1PPjX4JpMstak/QhAgl1qMSqEevL8cmUeTgcMuVWCJmlge9h7B1CS
D4rtlimGZozG39rUBDg6Qt2K+P4wBfLblL0k4C4YUdLnpGYEDIth+i8XsRpFlogx
CAFyH9+knYsDbR43UJ9shtc42Ybd40Afihj8KnYKXzchyQ42aC8aZ/h5hyZ28yVy
Oj3Vos0VdBIs/gAyJ/4yyQFCXYte64I7ssrlbGRaco4nKF3HmaNhxwyKyJafz19e
HwIDAQAB
-----END PUBLIC KEY-----`

const bytes = (b64: string) => Uint8Array.from(atob(b64), c => c.charCodeAt(0))

/** Wise signed exactly this body (X-Signature-SHA256). It says Wise sent it, not whose account it is about: check the profile too */
export async function signedByWise(body: string, signature: string | null, pem = WISE_PUBLIC_KEY): Promise<boolean> {
  if (!signature) return false
  try {
    const key = await crypto.subtle.importKey('spki', bytes(pem.replace(/-----[^-]+-----|\\n|\s/g, '')), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(signature.trim()), new TextEncoder().encode(body))
  } catch { return false }
}

/** The account's own movements, not money from someone */
const OWN = /conversion|interest|cashback|card|interbalance|cross_balance|asset|fee|reward|adjust/i

export interface WiseEvent { profile: number | null; fact: WiseFact | null }
/** A webhook's body. `fact` is null for anything that isn't money coming in, or not finished yet */
export function readEvent(raw: unknown): WiseEvent {
  const e = obj(raw), d = obj(e.data), r = obj(d.resource), type = str(e.event_type), profile = num(r.profile_id)
  if (type === 'account-details-payment#state-change') {
    const t = obj(d.transfer), s = obj(d.sender), state = str(d.current_state)?.toUpperCase(), id = str(t.id)
    const returned = state === 'CANCELLED' || state === 'REFUNDED', amount = num(t.amount)
    if (!id || (state !== 'COMPLETED' && !returned) || (str(t.type) ?? 'credit').toLowerCase() !== 'credit' || amount === null || amount <= 0) return { profile, fact: null }
    return { profile, fact: { source: 'webhook', id, at: time(d.occurred_at), amount, currency: cur(t.currency), sender: str(s.name), reference: null, returned } }
  }
  if (type === 'balances#update' || type === 'balances#credit') {
    const amount = num(d.amount), at = time(d.occurred_at)
    if (str(d.transaction_type)?.toLowerCase() !== 'credit' || amount === null || amount <= 0 || OWN.test(str(d.channel_name) ?? '')) return { profile, fact: null }
    const id = str(d.transfer_reference) ?? (at ? `${str(r.id) ?? ''}:${at}:${num(d.post_transaction_balance_amount) ?? ''}` : null)
    return { profile, fact: id ? { source: type === 'balances#update' ? 'balance' : 'credit', id, at, amount, currency: cur(d.currency), sender: null, reference: null } : null }
  }
  return { profile, fact: null }
}

// ── Reading the account ──────────────────────────────────────────────────────
/** One statement (statement.json): what others sent in */
export function readStatement(raw: unknown): WiseFact[] {
  const rows = obj(raw).transactions
  return (Array.isArray(rows) ? rows : []).flatMap((x): WiseFact[] => {
    const t = obj(x), a = obj(t.amount), d = obj(t.details), id = str(t.referenceNumber), amount = num(a.value)
    if (str(t.type) !== 'CREDIT' || !id || amount === null || amount <= 0 || !['DEPOSIT', 'TRANSFER', 'ACQUIRING_PAYMENT', 'UNKNOWN'].includes(str(d.type) ?? '')) return []
    return [{ source: 'statement', id, at: time(t.date), amount, currency: cur(a.currency), sender: str(d.senderName), reference: str(d.paymentReference) }]
  })
}

/** "1,234.56 USD", "+ 500 USD", "<positive>+ 500 USD</positive>": an amount in words. `plus`: it says that it came in */
export function readAmountText(s: string | null): { amount: number; currency: string; plus: boolean } | null {
  const t = s?.replace(/<[^>]+>/g, '').trim(), m = t?.match(/^([+−-])?\s*([\d.,\s]*\d)\s*([A-Z]{3})$/)
  if (!m || m[1] === '-' || m[1] === '−') return null
  const amount = Number(m[2].replace(/[,\s]/g, ''))
  return Number.isFinite(amount) && amount > 0 ? { amount: Math.round(amount * 100) / 100, currency: m[3], plus: m[1] === '+' || /<positive>/i.test(s ?? '') } : null
}

const TAGS = /<[^>]+>/g
/** The activity list. One that doesn't say it came in may be money sent out, so it only adds a name to what is there */
export function readActivities(raw: unknown): WiseFact[] {
  const rows = obj(raw).activities
  return (Array.isArray(rows) ? rows : []).flatMap((x): WiseFact[] => {
    const a = obj(x), r = obj(a.resource), id = str(r.id) ?? str(a.id), money = readAmountText(str(a.primaryAmount))
    if (str(a.status) !== 'COMPLETED' || !['TRANSFER', 'BALANCE_DEPOSIT', 'ACQUIRING_PAYMENT', 'PAYMENT_REQUEST'].includes(str(a.type) ?? '') || !id || !money) return []
    return [{ source: 'activity', id, at: time(a.createdOn), amount: money.amount, currency: money.currency, sender: str(a.title)?.replace(TAGS, '').replace(/^(received )?from /i, '').trim() || null, reference: null, onlyFill: !money.plus }]
  })
}
