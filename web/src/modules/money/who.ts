/** What came in through Wise (public.wise_board), for the "Who is this from?" list. No network */
import { likely, type Likely, type MatchStay } from '../m20-stays/wise/match.ts'

export interface Waiting { id: string; at: string; amount: number | null; currency: string | null; sender: string | null; reference: string | null }
export interface Lately extends Omit<Waiting, 'reference'> {
  how: 'code' | 'name' | 'sender' | 'hand' | null; state: 'paid' | 'to_check' | 'aside' | 'returned'; undo: boolean; stay: string | null; who: string | null
  counts: number | null; counts_currency: string | null; tied: boolean; /** Still to pay now, when it is known */ left: number | null
}
export interface Board { waiting: Waiting[]; lately: Lately[]; stays: MatchStay[]; reading: { way: 'statement' | 'activity' | null; ok_at: string | null; heard_at: string | null; problem: string | null } | null }

const n = (v: unknown) => (v == null ? null : Number(v))
export function readBoard(raw: unknown): Board | null {
  const b = raw as Board | null
  return b && typeof b === 'object' && [b.waiting, b.lately, b.stays].every(Array.isArray)
    ? { ...b, waiting: b.waiting.map(w => ({ ...w, amount: n(w.amount) })), lately: b.lately.map(l => ({ ...l, amount: n(l.amount), counts: n(l.counts), left: n(l.left) })) } : null
}

export const nameOf = (s: MatchStay) => s.people.map(p => [p.first_name, p.last_name].filter(Boolean).join(' ')).filter(Boolean).join(', ') || s.ref
/** At most three it may be from: who it points to, then whoever owes exactly this */
export function guesses(w: Waiting, stays: MatchStay[]): MatchStay[] {
  const named = likely(stays, w, prefixOf(stays)).map((l: Likely) => l.stay)
  const owes = stays.filter(s => !named.includes(s) && w.amount !== null && w.currency === s.currency && s.owed && !['talking', 'left', 'not_coming'].includes(s.stage)
    && [s.owed, ...(s.paid === 0 ? [s.deposit, s.total] : [])].some(a => a !== null && Math.abs(a - w.amount!) < 1))
  return [...named, ...owes].slice(0, 3)
}
/** "PROTO" of PROTO-4821 */
export const prefixOf = (stays: MatchStay[]) => stays.find(s => s.ref.includes('-'))?.ref.split('-')[0] ?? 'STAY'
