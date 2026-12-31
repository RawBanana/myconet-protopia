import { mondayOf, addDays } from '../schedule/store.ts'
import type { Gap, Person } from './store'

/**
 * Putting what was said on WhatsApp where it belongs, from the Data gaps page (Roux, 28 Dec 2026). suggest() makes a first
 * guess from the words, for the person to check: it opens the right form or page, and never saves anything itself.
 */
export const SORT_KINDS = [
  { value: 'task', label: 'A task' },
  { value: 'correction', label: 'Someone’s details' },
  { value: 'answer', label: 'The answer to a question here' },
  { value: 'shop_add', label: 'Something to buy' },
  { value: 'brain', label: 'Something to remember' },
  { value: 'feedback', label: 'Feedback about the portal' },
] as const
export type SortKind = (typeof SORT_KINDS)[number]['value']

export const FIELDS = [
  { value: 'diet', label: 'What they eat' }, { value: 'allergies', label: 'Allergies' }, { value: 'email', label: 'Email' },
  { value: 'phone', label: 'WhatsApp number' }, { value: 'leaving', label: 'Leaving date' }, { value: 'name', label: 'First name' },
] as const
export type Field = (typeof FIELDS)[number]['value']
export const NOTE_KINDS = [
  { value: 'fact', label: 'A fact' }, { value: 'decision', label: 'A decision' }, { value: 'idea', label: 'An idea' },
  { value: 'lesson', label: 'A lesson' }, { value: 'risk', label: 'A risk' }, { value: 'question', label: 'An open question' },
] as const

export interface Suggestion {
  /** The button's words */
  label: string
  /** The tool that does it */
  href?: string
  kind: SortKind
  person?: string
  field?: Field
}

const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** The one person these words name: by full name, else by a first name only one person has */
export function namedIn(said: string, people: Person[]): Person | null {
  const w = words(said), text = ` ${w.join(' ')} `
  const full = people.filter(p => words(p.name).length > 1 && text.includes(` ${words(p.name).join(' ')} `))
  if (full.length) return full.length === 1 ? full[0] : null
  const first = people.filter(p => { const f = words(p.name)[0]; return !!f && f.length > 2 && w.includes(f) })
  return first.length === 1 ? first[0] : null
}
const FIELD_WORDS: [Field, RegExp][] = [
  ['allergies', /\ballerg/i], ['diet', /\b(eats?|diet|food|vegan|vegetarian|gluten|dairy)\b/i], ['email', /\be-?mail\b/i],
  ['phone', /\b(phone|whatsapp number|number)\b/i], ['leaving', /\b(leav(es?|ing)|departs?)\b/i],
]

export function suggest(said: string, people: Person[], today: string): Suggestion {
  const who = namedIn(said, people)
  const field = FIELD_WORDS.find(([, r]) => r.test(said))?.[0]
  if (who && field) {
    const first = who.name.split(' ')[0]
    return { kind: 'correction', person: who.id, field, label: { diet: `Set what ${first} eats`, allergies: `Set ${first}’s allergies`, email: `Set ${first}’s email`, phone: `Set ${first}’s number`, leaving: `Set when ${first} leaves`, name: `Set ${first}’s name` }[field] }
  }
  if (/\b(schedule|rota|shifts?)\b/i.test(said)) {
    const next = /\bnext week\b/i.test(said)
    return { kind: 'task', label: next ? 'Plan next week' : 'Open the schedule', href: `/schedule${next ? `?week=${addDays(mondayOf(today), 7)}` : ''}` }
  }
  if (/\b(portal|app|website|page|button|assistant|bug)\b/i.test(said)) return { kind: 'feedback', label: 'Send as feedback' }
  if (/\b(buy|shopping|ran out|run out|out of)\b/i.test(said)) return { kind: 'shop_add', label: 'Add to shopping' }
  if (/\b(booking|room|bed|stay|arriv\w*)\b/i.test(said)) return { kind: 'task', label: 'Open bookings', href: '/admin/bookings' }
  return { kind: 'task', label: 'Make it a task' }
}

export interface Draft { kind: SortKind; person: string; field: Field; value: string; gap: string; title: string; text: string; due: string; quantity: string; note: string; bug: boolean }
/** What private.whatsapp_capture_place() takes, or what is still missing, in words. A detail that is an open gap is saved as its answer, so the question closes at once */
export function toItem(d: Draft, gaps: Gap[]): Record<string, unknown> | string {
  const value = d.value.trim(), text = d.text.trim()
  if (d.kind === 'correction') {
    if (!d.person) return 'Choose who this is about.'
    if (!value) return 'Fill in the right value.'
    const gap = gaps.find(g => g.profile_id === d.person && g.kind === d.field)
    return gap ? { kind: 'answer', gap_id: gap.id, text: value } : { kind: 'correction', person_id: d.person, field: d.field, value }
  }
  if (d.kind === 'answer') return !d.gap ? 'Choose the question.' : !value ? 'Write the answer.' : { kind: 'answer', gap_id: d.gap, text: value }
  if (d.kind === 'task') return d.title.trim().length < 2 ? 'Give the task a title.' : { kind: 'task', title: d.title.trim(), person_id: d.person || null, due_date: d.due || null }
  if (d.kind === 'shop_add') return !d.title.trim() ? 'What should be bought?' : { kind: 'shop_add', title: d.title.trim(), quantity: d.quantity.trim(), urgent: false }
  if (!text) return 'Write it down first.'
  return d.kind === 'brain' ? { kind: 'brain', note_kind: d.note, text } : { kind: 'feedback', feedback_kind: d.bug ? 'bug' : 'feature', text }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Only what the database function knows, in the right shape */
export function cleanItem(raw: unknown): Record<string, unknown> | string {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  if (!SORT_KINDS.some(k => k.value === r.kind)) return 'Choose what this is.'
  const out: Record<string, unknown> = { kind: r.kind }
  for (const [k, max] of [['text', 2000], ['title', 200], ['value', 400], ['field', 20], ['quantity', 60], ['note_kind', 20], ['feedback_kind', 20]] as const) if (typeof r[k] === 'string') out[k] = r[k].slice(0, max)
  for (const k of ['person_id', 'gap_id']) if (typeof r[k] === 'string' && r[k]) { if (!UUID.test(r[k])) return 'Choose from the list.'; out[k] = r[k] }
  if (typeof r.due_date === 'string' && r.due_date) { if (!/^\d{4}-\d\d-\d\d$/.test(r.due_date)) return 'Choose a day.'; out.due_date = r.due_date }
  if (r.kind === 'shop_add') out.urgent = r.urgent === true
  return out
}

/** The database's short reasons, as people read them */
export function inWords(message: string): string {
  if (/^not a clear email/.test(message)) return 'That doesn’t look like an email address.'
  if (/^not a clear phone/.test(message)) return 'That doesn’t look like a full number. Start with the country code, like +506.'
  if (/^not a clear diet/.test(message)) return 'Choose what they eat from the list.'
  if (/^their stay has its own date/.test(message)) return 'Choose a later day. If they have a booked stay, change its dates in Bookings.'
  if (/^not marked on site/.test(message)) return 'They aren’t marked as here, so there’s no leaving date to set.'
  if (/^that gap is closed/.test(message)) return 'Someone already answered that one.'
  if (/^not clear/.test(message)) return 'I couldn’t read that, so nothing was changed. Try it another way.'
  if (/^(no such|nowhere|whose|no title|nothing said|invalid input)/.test(message)) return 'Something is missing. Check what you filled in.'
  if (/could not find the function/i.test(message)) return 'This part isn’t switched on yet.'
  return message
}
