import { roleAtLeast } from '../../core/lib/roles.ts'
import { BOOKED, EARLY, type Stage } from '../m20-stays/lib/stages.ts'

/**
 * Leads (instance/migrations/20270507900000_protopia_leads.sql): everyone who ever got in touch, one row per person, made by
 * the database the moment they write, fill in a form, sign up or ask to stay. Here: what a lead's row says and where it
 * stands now. Where someone stands isn't stored: it follows from their stay, their account and who wrote last.
 */

export type LeadSource = 'whatsapp' | 'email' | 'website' | 'newsletter' | 'instagram' | 'booking' | 'interest' | 'portal' | 'hand'
export interface LeadMessage { at: string; in: boolean; type: string | null; text: string | null }
export interface Lead {
  id: string; name: string | null; source: LeadSource; first_seen_at: string; last_seen_at: string
  closed_as: 'not_lead' | 'not_interested' | null; closed_at: string | null
  phones: string[]; emails: string[]; instagram: string | null
  profile_id: string | null; role: string | null; avatar_url: string | null; presence: string | null
  person_id: string | null
  stay: { id: string; ref: string; stage: Stage; closed_as: string | null; closed_at: string | null; check_in: string | null; check_out: string | null } | null
  labels: string[] | null; whatsapp: LeadMessage | null; email: LeadMessage | null
  /** The team (or the assistant) has written to them */
  answered: boolean
}

export type LeadState = 'new' | 'talking' | 'asked' | 'booked' | 'closed'
export const STATES: LeadState[] = ['new', 'talking', 'asked', 'booked', 'closed']
export const STATE_LABEL: Record<LeadState, string> = { new: 'New', talking: 'In conversation', asked: 'Asked to stay', booked: 'Booked', closed: 'Closed' }
/** Still to follow up: neither coming nor closed */
export const isOpen = (s: LeadState | null) => s === 'new' || s === 'talking' || s === 'asked'

export const SOURCE_WORDS: Record<LeadSource, string> = {
  whatsapp: 'Wrote on WhatsApp', email: 'Wrote an email', website: 'Filled in a form on the website', newsletter: 'Signed up for the newsletter', instagram: 'Wrote on Instagram',
  booking: 'Asked to stay', interest: 'Interested in something on the calendar', portal: 'Made an account', hand: 'Added by the team',
}

/** Their last message, on any channel */
export const lastMessage = (l: Pick<Lead, 'whatsapp' | 'email'>): (LeadMessage & { on: 'whatsapp' | 'email' }) | null => {
  const all = [l.whatsapp && { ...l.whatsapp, on: 'whatsapp' as const }, l.email && { ...l.email, on: 'email' as const }].filter(x => !!x)
  return all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null
}

/** When something last happened between us: their last sign of life, or a message either way */
export const lastAt = (l: Pick<Lead, 'whatsapp' | 'email' | 'last_seen_at'>): string => { const m = lastMessage(l); return m && Date.parse(m.at) > Date.parse(l.last_seen_at) ? m.at : l.last_seen_at }

/** They wrote last and nobody has answered. A newsletter sign-up asks for nothing */
export const waits = (l: Pick<Lead, 'whatsapp' | 'email'>): boolean => { const m = lastMessage(l); return !!m?.in && m.type !== 'newsletter' }

/** Where they stand; null: not a lead (someone who lives here, the team, a test account) */
export function leadState(l: Lead): LeadState | null {
  if (l.presence === 'test' || l.presence === 'on_site' || (l.role && roleAtLeast(l.role, 'member'))) return null
  const stage = l.stay?.stage
  if (stage && (BOOKED.includes(stage) || stage === 'left')) return 'booked'
  if (l.closed_as) return 'closed'
  if (stage === 'waiting_list' || (stage && stage !== 'lead' && EARLY.includes(stage))) return 'asked'
  if (stage === 'not_coming') {
    // They said no, or we did, and then wrote again
    const m = lastMessage(l), closed = l.stay?.closed_at
    if (!m?.in || !closed || Date.parse(m.at) <= Date.parse(closed)) return 'closed'
  }
  return l.answered ? 'talking' : 'new'
}

/** "+506 8888 0000" as it is known: digits with their country code */
export const phoneWords = (digits: string) => `+${digits}`
/** What to call them while nobody knows their name */
export const leadName = (l: Pick<Lead, 'name' | 'phones' | 'emails'>): string => l.name || (l.phones[0] ? phoneWords(l.phones[0]) : l.emails[0]) || 'No name yet'

/** Their page: the person's own when they have an account or a stay, so there is one page per person */
export const leadHref = (l: Pick<Lead, 'id' | 'profile_id' | 'person_id'>): string => `/people/${l.profile_id ?? (l.person_id ? `s-${l.person_id}` : `l-${l.id}`)}`

const plain = (s: string | null) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/\s+/).filter(Boolean)
const reach = (l: Pick<Lead, 'phones' | 'emails'>) => l.phones[0] ? { what: 'phone' as const, text: l.phones[0] } : l.emails[0] ? { what: 'email' as const, text: l.emails[0] } : null

/**
 * Who could be this person again: the same full name, or the same first name when one of the two gave no more than that. A
 * guess for someone to look at, never joined by itself. Two accounts are two people, so they're never offered
 */
export function alike(list: Lead[], me: Lead): Lead[] {
  const mine = plain(me.name)
  if (!mine.length) return []
  return list.filter(l => {
    if (l.id === me.id || l.presence === 'test' || (l.profile_id && me.profile_id) || !(reach(l) ?? reach(me))) return false
    const theirs = plain(l.name)
    return theirs.join(' ') === mine.join(' ') || (theirs[0] === mine[0] && (theirs.length === 1 || mine.length === 1))
  }).sort((a, b) => Date.parse(lastAt(b)) - Date.parse(lastAt(a))).slice(0, 3)
}

/** What joins two leads: one gets the other's number or email (`lead_change`). The page that's open stays when it can */
export function joining(me: Lead, other: Lead): { into: Lead; what: 'phone' | 'email'; text: string } | null {
  const theirs = reach(other), mine = reach(me)
  if (theirs) return { into: me, what: theirs.what, text: theirs.what === 'phone' ? phoneWords(theirs.text) : theirs.text }
  return mine && { into: other, what: mine.what, text: mine.what === 'phone' ? phoneWords(mine.text) : mine.text }
}

/** A message in one line */
export function messageLine(type: string | null, text: string | null): string {
  const t = text?.replace(/\s+/g, ' ').trim() ?? ''
  switch (type) {
    case 'audio': case 'voice': return t ? `Voice note: ${t}` : 'Voice note'
    case 'image': return t ? `Photo: ${t}` : 'Photo'
    case 'video': return t ? `Video: ${t}` : 'Video'
    case 'sticker': return 'Sticker'
    case 'document': return t ? `File: ${t}` : 'File'
    case 'location': return 'A place on the map'
    case 'newsletter': return 'Signed up for the newsletter'
    case 'template': return t || 'A ready-made message'
    default: return t || 'A message without text'
  }
}

export function findLeads(list: Lead[], q: string): Lead[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const digits = q.replace(/\D/g, '')
  return list.filter(l => {
    const text = [l.name, ...l.emails, ...(l.labels ?? []), l.stay?.ref].filter(Boolean).join(' ').toLowerCase()
    return words.every(w => text.includes(w)) || (digits.length > 3 && l.phones.some(p => p.includes(digits)))
  })
}
