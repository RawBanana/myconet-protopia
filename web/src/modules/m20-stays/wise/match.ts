/**
 * Whose payment is this? No network and no database: the same answer for the server, which marks a clear one as paid by itself, and for
 * the "Who is this from?" list, which shows the likeliest first. Clear means one of these, and only for one stay:
 * - its booking code, in the stay's currency, and no more than is still to pay;
 * - a guest's first and last name, with an amount that fits: the deposit, the rest, the whole stay, what they said they paid, or what
 *   someone wrote down by hand for it;
 * - a sender an admin matched before, and no more than is still to pay.
 */
import { findRef, nameIn } from '../lib/names.ts'
import { senderWords } from './parse.ts'

export interface MatchStay {
  id: string; ref: string; stage: string; currency: string; total: number | null; deposit: number | null; owed: number | null; paid: number
  check_in: string | null; check_out: string | null
  people: { first_name: string; last_name: string | null }[]
  payments: { amount: number | null; currency: string; method: string | null; checked: boolean; claimed: boolean; seen: boolean; on: string }[]
  /** Who paid for them before (wise_senders) */
  senders: string[]
}
export interface Came { amount: number | null; currency: string | null; sender: string | null; reference: string | null; at: string | null }
export type How = 'code' | 'name' | 'sender'
export interface Likely { stay: MatchStay; how: How; fits: boolean; sure: boolean }

/** A yes was given and they haven't left: money can be marked as paid without asking */
const OPEN = ['confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site']
const near = (a: number | null | undefined, b: number) => a != null && Math.abs(a - b) < 1
const DAY = 86_400_000

/** Somebody already wrote this money down by hand, or the guest said so */
export function writtenDown(s: MatchStay, c: Came): boolean {
  if (c.amount === null || c.currency !== s.currency) return false
  const at = c.at ? Date.parse(c.at) : Date.now()
  return s.payments.some(p => !p.seen && p.currency === s.currency && near(p.amount, c.amount!)
    && (p.checked ? (!p.method || p.method === 'wise' || p.method === 'bank') && Math.abs(Date.parse(`${p.on}T12:00:00Z`) - at) <= 14 * DAY : p.claimed))
}

function fits(s: MatchStay, c: Came): boolean {
  if (c.amount === null || c.currency !== s.currency) return false
  return writtenDown(s, c) || (s.owed !== null && s.owed > 0 && (near(s.owed, c.amount) || (s.paid === 0 && (near(s.deposit, c.amount) || near(s.total, c.amount)))))
}

/** The likeliest stays, the best first */
export function likely(stays: MatchStay[], c: Came, prefix: string): Likely[] {
  const code = findRef(prefix, c.reference), words = senderWords(c.sender), out: Likely[] = []
  for (const stay of stays) {
    const how: How | null = code === stay.ref ? 'code'
      : words && stay.senders.includes(words) ? 'sender'
      : stay.people.some(p => nameIn(p, c.reference) || nameIn(p, c.sender)) ? 'name' : null
    if (!how) continue
    const fit = fits(stay, c), notMore = c.amount !== null && c.currency === stay.currency && (writtenDown(stay, c) || (stay.owed === null ? how === 'code' && stay.total === null : c.amount < stay.owed + 1 && stay.owed > 0))
    out.push({ stay, how, fits: fit, sure: OPEN.includes(stay.stage) && (how === 'name' ? fit : notMore) })
  }
  const rank = (l: Likely) => (l.how === 'code' ? 0 : l.how === 'sender' ? 2 : 4) + (l.sure ? 0 : 1) + (OPEN.includes(l.stay.stage) ? 0 : 8)
  return out.sort((a, b) => rank(a) - rank(b) || (a.stay.check_in ?? '9').localeCompare(b.stay.check_in ?? '9'))
}

/** The one stay it is for, or null when a person has to say */
export function clear(stays: MatchStay[], c: Came, prefix: string): { stay: MatchStay; how: How } | null {
  if (!c.amount || !c.currency) return null
  const all = likely(stays, c, prefix)
  // A code is somebody's own word: it is that stay or nobody's, whatever the names say
  if (findRef(prefix, c.reference)) { const [l] = all; return l?.how === 'code' && l.sure ? l : null }
  // The name written in the message counts first: someone may pay for a friend
  const named = all.filter(l => l.stay.people.some(p => nameIn(p, c.reference)))
  const from = (named.length ? named : all).filter(l => l.sure)
  return from.length === 1 ? from[0] : null
}
