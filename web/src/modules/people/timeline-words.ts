import type { IconName } from '@/core/components/v4'
import { splitQuoted } from '../inbox/email-parse.ts'
import { eventBody, eventLabel } from '../m20-stays/lib/event-words.ts'
import { messageLine } from './leads.ts'

/**
 * Everything with one person in the order it happened (public.person_timeline): messages, their stay, money, tasks, notes.
 * The database gathers it and decides who gets what; here is how each entry reads.
 */

export type Kind = 'message' | 'stay' | 'money' | 'task' | 'note' | 'portal'
export interface TimelineItem { id: string; at: string; kind: Kind; what: string; body: string | null; extra: string | null; href: string | null; by: string | null; failed?: boolean | null }
export interface TimelinePage { lead_id: string | null; items: TimelineItem[]; more: boolean }

/** Whose timeline: by their lead, their account or their place on a stay */
export interface TimelineOf { lead?: string | null; profile?: string | null; person?: string | null }
export const timelineArgs = (who: TimelineOf) => ({ p_lead: who.lead ?? null, p_profile: who.profile ?? null, p_person: who.person ?? null })

export const KINDS: { key: Kind; label: string }[] = [
  { key: 'message', label: 'Messages' }, { key: 'stay', label: 'Stay' }, { key: 'money', label: 'Money' }, { key: 'task', label: 'Tasks' }, { key: 'note', label: 'Notes' }, { key: 'portal', label: 'Portal' },
]

const TITLE: Record<string, string> = {
  whatsapp_in: 'Wrote on WhatsApp', whatsapp_out: 'We wrote on WhatsApp', email_in: 'Wrote an email', email_out: 'We wrote an email', website: 'Filled in a form on the website', newsletter: 'Signed up for the newsletter',
  instagram_in: 'Wrote on Instagram', instagram_out: 'We wrote on Instagram', question: 'Asked something the assistant couldn’t answer', interest: 'Interested in',
  task: 'Got a task', task_done: 'Got a task, now done', account: 'Made an account', event: 'Answered an invitation',
  laundry: 'Asked for laundry', laundry_weighed: 'Laundry weighed', laundry_paid: 'Laundry paid',
  lead_note: 'Note', lead_not_lead: 'Marked as not a lead', lead_not_interested: 'Marked as not interested', lead_reopened: 'Opened again',
}
const SENT_BY: Record<string, string> = { ai: 'The assistant wrote on WhatsApp', automation: 'Automatic WhatsApp message', laundry: 'Automatic WhatsApp message about laundry' }
const RSVP: Record<string, string> = { going: 'Going', maybe: 'Maybe', not_going: 'Not going', declined: 'Not going' }
const ICON: Record<string, IconName> = {
  whatsapp_in: 'chat', whatsapp_out: 'chat', email_in: 'mail', email_out: 'mail', website: 'globe', newsletter: 'mail', instagram_in: 'camera', instagram_out: 'camera', question: 'help', interest: 'star',
  account: 'user', event: 'calendar', laundry: 'drop', laundry_weighed: 'drop', laundry_paid: 'drop', lead_not_lead: 'x', lead_not_interested: 'x', lead_reopened: 'flag',
}
const KIND_ICON: Record<Kind, IconName> = { message: 'chat', stay: 'bed', money: 'handshake', task: 'tasks', note: 'pencil', portal: 'user' }

export interface Told {
  title: string; icon: IconName
  /** Which side wrote it, for a message */
  side: 'them' | 'us' | null
  /** An email's subject */
  subject: string | null
  text: string | null
  /** The text is the portal's own, so it can be translated; a person's own words stay as they are */
  ours: boolean
}

/** One entry in words */
export function tell(i: TimelineItem): Told {
  const base = { icon: ICON[i.what] ?? KIND_ICON[i.kind], subject: null, ours: false }
  const side = i.kind !== 'message' ? null : /_out$/.test(i.what) ? 'us' as const : 'them' as const
  const title = (i.what === 'whatsapp_out' && SENT_BY[i.by ?? '']) || TITLE[i.what]
  switch (i.what) {
    case 'whatsapp_in': case 'whatsapp_out': return { ...base, side, title, text: messageLongLine(i), ours: !i.body?.trim() }
    case 'email_in': case 'email_out': case 'website': return { ...base, side, title, subject: i.extra?.trim().replace(/^Website form:\s*/, '') || null, text: i.body?.trim() ? splitQuoted(i.body).main : null }
    case 'newsletter': return { ...base, side, title, text: null }
    case 'instagram_in': case 'instagram_out': return { ...base, side, title, text: i.body?.trim() || 'A message without text', ours: !i.body?.trim() }
    case 'question': return { ...base, side, title, text: [i.body, i.extra].filter(Boolean).join('\n') || null }
    case 'event': return { ...base, side, title, text: [i.body, RSVP[i.extra ?? '']].filter(Boolean).join(' · ') || null }
  }
  if (title) return { ...base, side, title, text: i.body?.trim() || null }
  // A stay's own log, in the words its page uses
  return { ...base, side, title: eventLabel(i.what), text: i.body ? eventBody(i.body) : null, ours: true }
}
const messageLongLine = (i: TimelineItem) => (i.extra === 'text' && i.body?.trim() ? i.body.trim() : messageLine(i.extra, i.body))

/** Pages put together: each entry once, in the order asked for */
export function join(pages: TimelineItem[][], oldestFirst = false): TimelineItem[] {
  const all = new Map(pages.flat().map(i => [i.id, i]))
  const list = [...all.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id))
  return oldestFirst ? list.reverse() : list
}

/** In runs of one day each, in the order they come */
export function byDay(list: TimelineItem[], day: (iso: string) => string): { day: string; items: TimelineItem[] }[] {
  const out: { day: string; items: TimelineItem[] }[] = []
  for (const i of list) {
    const d = day(i.at)
    if (out.at(-1)?.day === d) out.at(-1)!.items.push(i)
    else out.push({ day: d, items: [i] })
  }
  return out
}
