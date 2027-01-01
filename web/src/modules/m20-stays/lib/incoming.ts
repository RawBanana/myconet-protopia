/**
 * Wise's "you received" emails, server only: the payments reader (payments-reader/wise-reader.gs) posts each email's facts. They go the
 * same way as what Wise itself says (../wise/server.ts), so a payment counts once. An email can be made up by anyone, so by itself it
 * never marks a payment checked: an admin's Checked does, or Wise's own word about the same money.
 */
import type { Db } from '@/core/types/database'
import { take } from '../wise/server'

export interface IncomingFacts {
  messageId: string
  receivedAt: string | null
  amount: number | null
  currency: string | null
  sender: string | null
  reference: string | null
  subject: string | null
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** One email's facts as the reader sends them, cleaned; null when there's no message id to keep it by */
export function parseIncoming(raw: unknown): IncomingFacts | null {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const messageId = str(o.messageId, 200)
  if (!messageId) return null
  const amount = typeof o.amount === 'number' ? o.amount : typeof o.amount === 'string' ? Number(o.amount.replace(/[^\d.]/g, '')) : NaN
  const currency = str(o.currency, 10)?.toUpperCase() ?? null
  const at = str(o.receivedAt, 40)
  return {
    messageId,
    receivedAt: at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : null,
    amount: Number.isFinite(amount) && amount >= 0 && amount < 1e10 ? Math.round(amount * 100) / 100 : null,
    currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null,
    sender: str(o.sender, 200),
    reference: str(o.reference, 200),
    subject: str(o.subject, 300),
  }
}

export type IncomingResult = 'matched' | 'unmatched' | 'duplicate' | 'error'

/** One email from the reader: kept once, and matched to a stay when it is clear whose it is */
export async function takeIncoming(service: Db, f: IncomingFacts, prefix: string): Promise<IncomingResult> {
  const r = await take(service, { source: 'email', id: f.messageId, at: f.receivedAt, amount: f.amount, currency: f.currency, sender: f.sender, reference: f.reference, subject: f.subject }, prefix)
  return r === 'matched' ? 'matched' : 'unmatched'
}
