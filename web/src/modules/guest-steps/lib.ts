import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * A checklist for every guest: what needs to happen for each person who stays, by the portal or by someone. The database
 * keeps the list, works out each guest's own and decides who sees what (instance/migrations/20270406900000_protopia_guest_steps.sql);
 * this file reads and words it.
 */
export type How = 'portal' | 'message' | 'person'
export type Anchor = 'arrival' | 'departure'
export type State = 'done' | 'skipped' | 'open' | 'late'

/** A step of the standard list */
export interface Step {
  id: string; key: string | null; title: string; note: string | null; how: How; anchor: Anchor; days: number; types: string[]
  owner: string | null; owner_name: string | null; message: string | null; template: string | null; active: boolean
}
/** A step on one guest's checklist */
export interface GuestStep {
  id: string; key: string | null; title: string; note: string | null; how: How; anchor: Anchor; days: number; own: boolean; due: string; state: State
  why: string | null; owner: string | null; owner_name: string | null; mine: boolean; by: string | null; at: string | null
}
/** Something to do with a guest, on Today */
export interface GuestTurn { stay: string; step: string; title: string; note: string | null; how: How; due: string; state: State; why: string | null; mine: boolean; names: string; href: string | null }

export const TYPE_LABEL: Record<string, string> = { guest: 'Guests', digital_nomad: 'Digital nomads', volunteer: 'Volunteers', apprentice: 'Apprentices', event: 'Event guests', camper: 'Campers' }

export type Phase = 'before' | 'arrival' | 'during' | 'leaving'
export const PHASES: { key: Phase; label: string }[] = [
  { key: 'before', label: 'Before they come' }, { key: 'arrival', label: 'The day they arrive' }, { key: 'during', label: 'While they’re here' }, { key: 'leaving', label: 'When they leave' },
]
export function phaseOf(s: { anchor: Anchor; days: number }): Phase {
  if (s.anchor === 'departure') return 'leaving'
  return s.days < 0 ? 'before' : s.days === 0 ? 'arrival' : 'during'
}

/** "3 days before they arrive", "The day they leave" */
export function whenWords(anchor: Anchor, days: number): string {
  const act = anchor === 'arrival' ? 'they arrive' : 'they leave'
  const n = Math.abs(days)
  if (n === 0) return `The day ${act}`
  const way = days < 0 ? 'before' : 'after'
  return n === 1 ? `The day ${way} ${act}` : n % 7 === 0 ? `${n === 7 ? '1 week' : `${n / 7} weeks`} ${way} ${act}` : `${n} days ${way} ${act}`
}

/** Who sees to it, on the standard list */
export function whoWords(s: Pick<Step, 'how' | 'owner_name' | 'key'>): string {
  return s.how === 'portal' ? autoWord(s.key) : s.how === 'message' ? 'WhatsApp message' : s.owner_name ?? 'Whoever welcomes them'
}

/** Three of the portal's own are answered by the team, in their own place on Today */
export const autoWord = (key: string | null) => (['still_coming', 'host', 'arrived'].includes(key ?? '') ? 'The team' : 'Automatic')

export function typesWords(types: string[]): string {
  return types.length ? types.map(t => TYPE_LABEL[t] ?? t).join(', ') : 'Everyone'
}

/** What to show first of a guest's checklist: everything late, then at least three that come within a week */
export function upNext(steps: GuestStep[], today: string, max = 5): GuestStep[] {
  const limit = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 864e5).toISOString().slice(0, 10)
  const late = steps.filter(s => s.state === 'late')
  return [...late, ...steps.filter(s => s.state === 'open' && s.due <= limit).slice(0, Math.max(3, max - late.length))]
}

export const progress = (steps: GuestStep[]) => ({ done: steps.filter(s => s.state === 'done').length, of: steps.filter(s => s.state !== 'skipped').length, late: steps.filter(s => s.state === 'late').length })

/** What didn't happen by itself, one line a guest: several are usually one cause, such as no phone number */
export function missed(turns: GuestTurn[]): { stay: string; names: string; href: string | null; what: string; why: string | null }[] {
  const by = Map.groupBy(turns.filter(t => t.how !== 'person'), t => t.stay)
  return [...by.values()].map(list => ({ stay: list[0].stay, names: list[0].names, href: list[0].href, what: list.map(t => t.title).join('; '), why: [...new Set(list.map(t => t.why).filter(Boolean))].join('. ') || null }))
}

/** Never throws: nothing until the database has it */
export async function loadGuestTurns(db: unknown): Promise<GuestTurn[]> {
  const { data } = await (db as SupabaseClient).rpc('guest_today')
  return Array.isArray(data) ? (data as GuestTurn[]) : []
}
export async function loadSteps(db: unknown): Promise<Step[] | null> {
  const { data } = await (db as SupabaseClient).rpc('guest_steps_list')
  return Array.isArray(data) ? (data as Step[]) : null
}
