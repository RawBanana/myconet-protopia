/**
 * Two stays that want the same place on the same nights, each room of a stay on its own nights (Sonia's QA pass, 29 Nov). One rule for the stay page, the
 * People review card and the side panel:
 *   · both still count: asking (Lead … Call booked, Waitlist) or booked (Approved … On site, Booked before);
 *   · same place, and their nights overlap ([check-in, check-out): leaving the day someone arrives is fine);
 *   · not a room they share on purpose: stays on the same room booking (a private room booked for two, like
 *     STAY-3535 and STAY-4752, one leaving earlier) never clash with each other.
 * So an applicant who wants the Glass house an Approved stay holds is flagged, and two people sharing a room aren't.
 * Requests vs requests, requests vs booked and booked vs booked all count; `holds` says whether the other one has the
 * place (an admin said yes), which is what makes Approve impossible.
 */
import { BOOKED, EARLY, type Stage } from './stages.ts'

export type ClashStay = { id: string; ref: string; item_id: string | null; check_in: string | null; check_out: string | null; stage: Stage; booking_id?: string | null }
export interface Clash { id: string; ref: string; stage: Stage; holds: boolean; check_in: string; check_out: string }

const COUNTS: Stage[] = [...EARLY, 'waiting_list', ...BOOKED]

const live = (s: ClashStay) => !!(s.item_id && s.check_in && s.check_out && COUNTS.includes(s.stage))

/** Do these two stays want the same place on the same nights, without sharing it on purpose? */
export function clashes(a: ClashStay, b: ClashStay): boolean {
  if (a.id === b.id || !live(a) || !live(b)) return false
  if (a.item_id !== b.item_id) return false
  if (a.booking_id && a.booking_id === b.booking_id) return false
  return a.check_in! < b.check_out! && b.check_in! < a.check_out!
}

/** The stays among `others` this one clashes with, those holding the place first */
export function clashesWith(stay: ClashStay, others: ClashStay[]): Clash[] {
  return others.filter(o => clashes(stay, o))
    .map(o => ({ id: o.id, ref: o.ref, stage: o.stage, holds: BOOKED.includes(o.stage), check_in: o.check_in!, check_out: o.check_out! }))
    .sort((x, y) => Number(y.holds) - Number(x.holds) || x.check_in.localeCompare(y.check_in))
}

/** The same for a stay with several rooms (lib/rooms.ts › byRoom, both sides): each room against who is in it on those nights */
export function clashesOf(rooms: ClashStay[], others: ClashStay[]): Clash[] {
  const out = new Map<string, Clash>()
  for (const r of rooms) for (const c of clashesWith(r, others)) out.set(`${c.id}|${c.check_in}`, c)
  return [...out.values()].sort((x, y) => Number(y.holds) - Number(x.holds) || x.check_in.localeCompare(y.check_in))
}

/** For a list of stays: stay id → its clashes (only stays that have one) */
export function clashMap(stays: ClashStay[]): Map<string, Clash[]> {
  const out = new Map<string, Clash[]>()
  const byItem = new Map<string, ClashStay[]>()
  for (const s of stays) if (live(s)) byItem.set(s.item_id!, [...(byItem.get(s.item_id!) ?? []), s])
  for (const list of byItem.values()) {
    for (const s of list) {
      const c = clashesWith(s, list)
      // A stay with several rooms comes once for each
      if (c.length) out.set(s.id, [...(out.get(s.id) ?? []), ...c])
    }
  }
  return out
}

const refs = (c: Clash[]) => [...new Set(c.map(x => x.ref))].join(', ')

/** One line for a card or the side panel: "Already booked 30 Nov – 4 Dec by STAY-1007" / "Also wanted by STAY-1234, STAY-5678" */
export function clashLine(c: Clash[], range: (checkIn: string, checkOut: string) => string): string {
  if (!c.length) return ''
  const held = c.filter(x => x.holds)
  if (held.length) return `Already booked ${range(held[0].check_in, held[0].check_out)} by ${refs(held)}`
  return `Also wanted by ${refs(c)}`
}
