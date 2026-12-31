'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EmptyState, Icon } from '@/core/components/v4'
import { PORTAL_CHANGED } from '@/core/components/LiveRefresh'
import { fmtDate } from '@/core/lib/format'
import type { WhatsAppMessage } from '@/modules/whatsapp/messages'
import { windowFrom } from '@/modules/whatsapp/rules'
import Composer from '@/modules/whatsapp/Composer'
import RulesPanel from '@/modules/whatsapp/RulesPanel'
import ContactCard, { LabelChips } from '@/modules/whatsapp/ContactCard'
import type { Contact, ContactLabel } from '@/modules/whatsapp/contacts'
import type { EmailMessage } from './email'
import { baseSubject, bodyOf, splitQuoted } from './email-parse'
import type { InboxBooking } from './bookings'
import type { IgContact, IgMessage } from './instagram'
import { InstagramComposer, InstagramMessages } from './InstagramThread'
import { EmailComposer, EmailMessages } from './EmailThread'
import BookingView from './BookingView'
import ChatItemView, { WHY } from './ChatItemView'
import type { ChatItem } from '@/modules/chat/lib'
import PersonPanel from './PersonPanel'
import { personLine, pickStay, stayStatus, todayIn } from './person'
import { peopleLine } from './people-line'
import type { InboxPerson } from './people'
import SourceIcon, { SOURCE_COLOR, SOURCE_SHORT, SOURCE_TIP_CSS, type Source } from './SourceIcon'

/**
 * Admin › Inbox (was Admin › WhatsApp; Roux, 21 Dec 2026): every way people reach the community in one list, newest
 * first, each conversation marked with where it came from: WhatsApp (one per phone number), email (one per address,
 * to the community's inbox address), Instagram DMs (one per Instagram account), portal booking requests (one per stay) and the messages in the community chat
 * that need someone (one per message, see ./chat.ts). The chosen conversation opens on the
 * right and is answered the way it came: WhatsApp through the business number, email from the inbox address, a chat
 * message in its topic, and a booking from its own page or in the person's WhatsApp chat or email, which the booking links by phone and address.
 * Emoji reactions sit on the message they react to; voice notes, photos, videos, stickers and files play or show
 * through /api/admin/whatsapp/media/<id>. While the page is open and visible it asks /api/admin/whatsapp and
 * /api/admin/inbox for anything new every few seconds.
 */

const EVERY_MS = 20_000

const isIncoming = (m: WhatsAppMessage) => /^(in|inbound|incoming|received)$/i.test(m.direction)
const when = (m: WhatsAppMessage) => m.provider_timestamp ?? m.created_at
const MEDIA = new Set(['audio', 'voice', 'image', 'video', 'sticker', 'document'])
const mediaUrl = (m: WhatsAppMessage) => `/api/admin/whatsapp/media/${m.id}`

/** Who sent one of our messages: the AI, an automatic reply, or a person on the team (portal or phone) */
const BOTS = new Set(['ai', 'automation', 'laundry'])
function sender(m: WhatsAppMessage): { label: string; bot: boolean } {
  const s = (m.source ?? '').toLowerCase()
  if (s === 'ai') return { label: 'AI', bot: true }
  if (s === 'automation') return { label: 'Auto-reply', bot: true }
  if (s === 'laundry') return { label: 'Laundry bot', bot: true }
  if (s === 'phone_app') return { label: 'Team · phone', bot: false }
  if (s === 'portal') return { label: 'Team · portal', bot: false }
  return { label: 'Team', bot: false }
}

/** One row per id (a status change replaces the row), oldest first */
function merge(rows: WhatsAppMessage[], fresh: WhatsAppMessage[]): WhatsAppMessage[] {
  const byId = new Map(rows.map(r => [r.id, r]))
  for (const f of fresh) byId.set(f.id, f)
  return [...byId.values()].sort((a, b) => when(a).localeCompare(when(b)))
}

const latest = (rows: WhatsAppMessage[]) => rows.reduce((max, r) => (r.updated_at > max ? r.updated_at : max), '')

/** A short line for the conversation list */
function preview(m: WhatsAppMessage): string {
  const t = m.message_type
  if (t === 'reaction') return m.body ? `Reacted ${m.body}` : 'Removed a reaction'
  if (t === 'audio' || t === 'voice') return 'Voice note'
  if (t === 'image') return m.body ? `Photo: ${m.body}` : 'Photo'
  if (t === 'video') return m.body ? `Video: ${m.body}` : 'Video'
  if (t === 'sticker') return 'Sticker'
  if (t === 'document') return `File: ${m.media_filename || 'file'}`
  if (m.template_name) return m.body || templateWords(m.template_name)
  return m.body || (t ? t[0].toUpperCase() + t.slice(1) : 'Message')
}

/** "protopia_team_alert" → "Team alert (template)": the approved message's name, readable */
function templateWords(name: string): string {
  const words = name.replace(/^protopia_/i, '').replace(/_/g, ' ').trim()
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} (template)`
}

/** The ball is in our court: they wrote last (or a booking request nobody has answered) */
function waitingOnUs(c: Conversation): boolean {
  if (c.kind === 'portal') return c.booking.stage === 'new'
  if (c.kind === 'chat') return c.item.state === 'open'
  if (c.kind === 'whatsapp') {
    // Our reaction answers them (a heart is a reply), except the AI's 👀, which means it handed them to the team
    for (const m of [...c.messages].reverse()) {
      if (isIncoming(m)) { if (m.message_type === 'reaction') continue; return true }
      if (m.message_type === 'reaction' && (m.source ?? '').toLowerCase() === 'ai' && m.body === '\u{1F440}') continue
      return false
    }
    return false
  }
  const last = c.messages[c.messages.length - 1] as { direction: string } | undefined
  return !!last && last.direction === 'inbound'
}

interface WaConv { kind: 'whatsapp'; key: string; phone: string; name: string; messages: WhatsAppMessage[]; at: string; fresh: number }
interface EmConv { kind: 'email'; key: string; email: string; name: string; messages: EmailMessage[]; at: string; fresh: number }
interface IgConv { kind: 'instagram'; key: string; igId: string; contact: IgContact | null; name: string; messages: IgMessage[]; at: string; fresh: number }
interface PoConv { kind: 'portal'; key: string; booking: InboxBooking; name: string; at: string; fresh: number }
interface ChConv { kind: 'chat'; key: string; item: ChatItem; name: string; at: string; fresh: number }
type Conversation = WaConv | EmConv | IgConv | PoConv | ChConv
type Filter = 'all' | Source

const digits = (s: string) => s.replace(/[^0-9]/g, '')
const emailWhen = (m: EmailMessage) => m.sent_at ?? m.created_at
const waKey = (phone: string) => `wa:${phone}`
const emKey = (email: string) => `em:${email.toLowerCase()}`
const poKey = (id: string) => `po:${id}`
const chKey = (id: number) => `ch:${id}`
const igKey = (id: string) => `ig:${id}`
/** The person behind a conversation (app/people/leads/open finds their page) */
const timelineOf = (c: Conversation): string | null => c.kind === 'whatsapp' ? `/people/leads/open?phone=${encodeURIComponent(c.phone)}` : c.kind === 'email' ? `/people/leads/open?email=${encodeURIComponent(c.email)}`
  : c.kind === 'instagram' ? `/people/leads/open?instagram=${encodeURIComponent(c.igId)}` : null
const igWhen = (m: IgMessage) => m.sent_at ?? m.created_at
const igName = (c: IgContact | null, id: string) => c?.name || (c?.username ? `@${c.username}` : '') || `Instagram ${id.slice(-4)}`

/** One row per id (a change replaces the row), oldest first */
function mergeRows<T extends { id: string }>(rows: T[], fresh: T[], at: (t: T) => string): T[] {
  const byId = new Map(rows.map(r => [r.id, r]))
  for (const f of fresh) byId.set(f.id, f)
  return [...byId.values()].sort((a, b) => at(a).localeCompare(at(b)))
}

/** The short line under a conversation's name in the list */
function convPreview(c: Conversation, day: string): string {
  if (c.kind === 'whatsapp') {
    const last = c.messages[c.messages.length - 1]
    if (!last) return 'No messages yet'
    return `${!isIncoming(last) ? (BOTS.has((last.source ?? '').toLowerCase()) ? `${sender(last).label}: ` : 'You: ') : ''}${preview(last)}`
  }
  if (c.kind === 'email') {
    const last = c.messages[c.messages.length - 1]
    if (!last) return 'No emails yet'
    const first = splitQuoted(bodyOf(last)).main.split('\n').find(l => l.trim()) ?? ''
    return `${last.direction === 'outbound' ? 'You: ' : ''}${baseSubject(last.subject) || '(no subject)'}${first ? ` · ${first}` : ''}`
  }
  if (c.kind === 'instagram') {
    const last = c.messages[c.messages.length - 1]
    if (!last) return 'No messages yet'
    return `${last.direction === 'outbound' ? 'You: ' : ''}${last.deleted ? 'Unsent a message' : last.body || (last.attachments?.length ? 'Sent an attachment' : 'Message')}`
  }
  if (c.kind === 'chat') return `${WHY[c.item.why]} · ${c.item.topicName} · ${c.item.body}`
  const b = c.booking
  return [b.guest_type, b.place_short, stayStatus(b, day)].filter(Boolean).join(' · ') || b.wish || 'Booking request'
}

export default function Inbox({ initial, initialEmails, initialBookings, initialError, whatsapp, email, canSendEmail, bookingsOn,
  initialInstagram = [], initialIgContacts = [], instagram = false, canSendInstagram = false,
  initialContacts, initialLabels, initialAiOpen = 0, people = [], initialChat = null, initialOpen = null }: {
  /** Opened from someone's timeline: that conversation (`wa:<phone>`, `em:<email>`, `ig:<id>`) */
  initialOpen?: string | null
  initial: WhatsAppMessage[]
  initialEmails: EmailMessage[]
  initialBookings: InboxBooking[]
  initialError: string
  /** WhatsApp is on (module "whatsapp") */
  whatsapp: boolean
  /** The inbox address ('' = email isn't set up) */
  email: string
  canSendEmail: boolean
  bookingsOn: boolean
  initialInstagram?: IgMessage[]
  initialIgContacts?: IgContact[]
  /** Instagram DMs are on (config "inbox.instagram"); shown even before Meta is connected, so the team knows it's coming */
  instagram?: boolean
  canSendInstagram?: boolean
  /** Read with the page, so nothing moves when they arrive (undefined: the page asks for them) */
  initialContacts?: Contact[]
  initialLabels?: ContactLabel[]
  initialAiOpen?: number
  /** Who's who, as People decides it (inbox/people.ts) */
  people?: InboxPerson[]
  /** Chat messages that need someone; null: not on, or not read */
  initialChat?: ChatItem[] | null
}) {
  const [rows, setRows] = useState(() => merge([], initial))
  const [emails, setEmails] = useState(() => mergeRows([], initialEmails, emailWhen))
  const [bookings, setBookings] = useState(() => mergeRows([], initialBookings, b => b.created_at))
  const [igRows, setIgRows] = useState(() => mergeRows([], initialInstagram, igWhen))
  const [chat, setChat] = useState(initialChat)
  const [igContacts, setIgContacts] = useState(() => new Map(initialIgContacts.map(c => [c.ig_id, c])))
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [error, setError] = useState(initialError)
  const [live, setLive] = useState(true)
  const [checked, setChecked] = useState<Date | null>(null)
  const [open, setOpen] = useState<string | null>(initialOpen)
  // A conversation opened from a booking before anyone has written (a first email, a first WhatsApp template)
  const [drafts, setDrafts] = useState<Map<string, string>>(() => new Map(initialOpen ? [[initialOpen, initialOpen.slice(3)]] : []))
  const [contacts, setContacts] = useState<Map<string, Contact>>(() => new Map((initialContacts ?? []).map(c => [c.phone, c])))
  const [labels, setLabels] = useState<ContactLabel[]>(initialLabels ?? [])
  const [waitingOnly, setWaitingOnly] = useState(false)
  const [onlyLabel, setOnlyLabel] = useState('')
  const [contactsError, setContactsError] = useState('')
  const since = useRef(latest(initial))
  const sinceInbox = useRef([...initialEmails, ...initialBookings, ...initialInstagram].reduce((max, r) => (r.updated_at > max ? r.updated_at : max), ''))
  const busy = useRef(false)
  const known = useRef(new Set([...initial.map(m => m.id), ...initialEmails.map(m => m.id), ...initialBookings.map(b => b.id), ...initialInstagram.map(m => m.id), ...(initialChat ?? []).map(c => chKey(c.id))]))
  const bottom = useRef<HTMLDivElement>(null)
  // The 24-hour window's countdown moves on its own
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])

  // A request that fails to reach the server is often a blip (a restart, a laptop waking): only after three in a row
  // does the page say so. Anything else that goes wrong says what it was
  const misses = useRef(0)
  const chatOn = initialChat !== null
  const check = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    const problems: string[] = []
    let unreachable = false
    const get = async (url: string): Promise<{ ok: boolean; status: number; body: Record<string, unknown> } | null> => {
      try {
        const res = await fetch(url, { cache: 'no-store' })
        return { ok: res.ok, status: res.status, body: await res.json().catch(() => ({})) }
      } catch {
        unreachable = true
        return null
      }
    }
    const mark = (ids: string[]) => {
      const added = ids.filter(id => !known.current.has(id))
      added.forEach(id => known.current.add(id))
      if (added.length) setFresh(f => new Set([...f, ...added]))
    }
    try {
      if (whatsapp) {
        const r = await get(`/api/admin/whatsapp${since.current ? `?since=${encodeURIComponent(since.current)}` : ''}`)
        if (r && !r.ok) problems.push(String(r.body.error ?? `Could not check for new WhatsApp messages (${r.status}).`))
        else if (r) {
          const got = (r.body.messages ?? []) as WhatsAppMessage[]
          if (got.length) {
            const newest = latest(got)
            if (newest > since.current) since.current = newest
            mark(got.map(g => g.id))
            setRows(rs => merge(rs, got))
          }
        }
      }
      if (email || bookingsOn || instagram || chatOn) {
        const r = await get(`/api/admin/inbox${sinceInbox.current ? `?since=${encodeURIComponent(sinceInbox.current)}` : ''}`)
        if (r && !r.ok) problems.push(String(r.body.error ?? `Could not check for new emails and bookings (${r.status}).`))
        else if (r) {
          const gotEmails = (r.body.emails ?? []) as EmailMessage[]
          const gotBookings = (r.body.bookings ?? []) as InboxBooking[]
          const gotIg = (r.body.instagram ?? []) as IgMessage[]
          const gotIgContacts = (r.body.instagramContacts ?? []) as IgContact[]
          // All of them each time: an answer or a removed message changes the list
          const gotChat = r.body.chat as ChatItem[] | null | undefined
          if (gotChat) { mark(gotChat.filter(x => x.state === 'open').map(x => chKey(x.id))); setChat(gotChat) }
          if (r.body.emailError) problems.push(String(r.body.emailError))
          if (r.body.instagramError) problems.push(String(r.body.instagramError))
          const newest = [...gotEmails, ...gotBookings, ...gotIg].reduce((max, x) => (x.updated_at > max ? x.updated_at : max), '')
          if (newest > sinceInbox.current) sinceInbox.current = newest
          if (gotEmails.length) { mark(gotEmails.filter(m => m.direction === 'inbound').map(m => m.id)); setEmails(es => mergeRows(es, gotEmails, emailWhen)) }
          if (gotIg.length) { mark(gotIg.filter(m => m.direction === 'inbound').map(m => m.id)); setIgRows(xs => mergeRows(xs, gotIg, igWhen)) }
          if (gotIgContacts.length) setIgContacts(m => { const n = new Map(m); gotIgContacts.forEach(c => n.set(c.ig_id, c)); return n })
          if (gotBookings.length) { mark(gotBookings.filter(b => b.listed).map(b => b.id)); setBookings(bs => mergeRows(bs, gotBookings, b => b.created_at)) }
        }
      }
    } catch (e) {
      console.error('Inbox: reading new messages failed', e)
      problems.push(`Could not show new messages (${e instanceof Error ? e.message : String(e)}). Reload the page.`)
    } finally {
      misses.current = unreachable ? misses.current + 1 : 0
      if (misses.current >= 3) problems.unshift('Can’t reach the portal to check for new messages. Trying again…')
      setError(problems.join(' '))
      if (!unreachable) setChecked(new Date())
      busy.current = false
    }
  }, [whatsapp, email, bookingsOn, instagram, chatOn])

  // Contacts and labels: on load, and again when someone new writes
  const gotContacts = useCallback((body: { contacts?: Contact[]; labels?: ContactLabel[] }) => {
    setContacts(new Map((body.contacts ?? []).map(c => [c.phone, c])))
    setLabels(body.labels ?? [])
  }, [])
  const loadContacts = useCallback(async () => {
    const res = await fetch('/api/admin/whatsapp/contacts', { cache: 'no-store' }).catch(() => null)
    const body = res ? await res.json().catch(() => ({})) : {}
    if (!res?.ok) { setContactsError(body.error ?? 'Could not load contacts.'); return }
    setContactsError('')
    gotContacts(body)
  }, [gotContacts])
  const hadContacts = initialContacts !== undefined
  useEffect(() => { if (whatsapp && !hadContacts) void Promise.resolve().then(loadContacts) }, [loadContacts, whatsapp, hadContacts])

  // Ask every 20 seconds while the tab is visible; check at once when it comes back
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null
    const start = () => { if (!timer) { timer = setInterval(check, EVERY_MS); setLive(true) } }
    const stop = () => { if (timer) { clearInterval(timer); timer = null }; setLive(false) }
    const onVisible = () => { if (document.visibilityState === 'visible') { void check(); start() } else stop() }
    // Straight away too: the page may be the copy this browser kept from an earlier visit
    onVisible()
    document.addEventListener('visibilitychange', onVisible)
    // At once when the database says something changed; asking every 20 seconds stays for when that connection is down
    window.addEventListener(PORTAL_CHANGED, onVisible)
    return () => { stop(); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener(PORTAL_CHANGED, onVisible) }
  }, [check])

  // The same person on other channels: a booking carries their phone and email
  const bookingsByPhone = useMemo(() => {
    const m = new Map<string, InboxBooking[]>()
    for (const b of bookings) if (b.phone) m.set(b.phone, [...(m.get(b.phone) ?? []), b])
    return m
  }, [bookings])
  const bookingsByEmail = useMemo(() => {
    const m = new Map<string, InboxBooking[]>()
    for (const b of bookings) if (b.email) m.set(b.email.toLowerCase(), [...(m.get(b.email.toLowerCase()) ?? []), b])
    return m
  }, [bookings])

  // Every conversation, the most recent first
  const conversations = useMemo<Conversation[]>(() => {
    const out: Conversation[] = []
    const byPhone = new Map<string, WhatsAppMessage[]>()
    for (const m of rows) byPhone.set(m.contact_phone, [...(byPhone.get(m.contact_phone) ?? []), m])
    for (const [phone, messages] of byPhone) {
      const last = messages[messages.length - 1]
      out.push({
        kind: 'whatsapp', key: waKey(phone), phone, messages, at: when(last),
        name: contacts.get(phone)?.name || [...messages].reverse().find(m => m.contact_name)?.contact_name || bookingsByPhone.get(digits(phone))?.[0]?.name || phone,
        fresh: messages.filter(m => fresh.has(m.id) && isIncoming(m)).length,
      })
    }
    const byEmail = new Map<string, EmailMessage[]>()
    for (const m of emails) byEmail.set(m.contact_email, [...(byEmail.get(m.contact_email) ?? []), m])
    for (const [address, messages] of byEmail) {
      out.push({
        kind: 'email', key: emKey(address), email: address, messages, at: emailWhen(messages[messages.length - 1]),
        name: [...messages].reverse().find(m => m.contact_name)?.contact_name || bookingsByEmail.get(address)?.[0]?.name || address,
        fresh: messages.filter(m => fresh.has(m.id)).length,
      })
    }
    const byIg = new Map<string, IgMessage[]>()
    for (const m of igRows) byIg.set(m.contact_ig_id, [...(byIg.get(m.contact_ig_id) ?? []), m])
    for (const [igId, messages] of byIg) {
      const contact = igContacts.get(igId) ?? null
      out.push({
        kind: 'instagram', key: igKey(igId), igId, contact, messages, at: igWhen(messages[messages.length - 1]),
        name: igName(contact, igId), fresh: messages.filter(m => fresh.has(m.id)).length,
      })
    }
    for (const b of bookings) if (b.listed) out.push({ kind: 'portal', key: poKey(b.id), booking: b, name: b.name, at: b.created_at, fresh: fresh.has(b.id) ? 1 : 0 })
    for (const item of chat ?? []) out.push({ kind: 'chat', key: chKey(item.id), item, name: item.name, at: item.at, fresh: fresh.has(chKey(item.id)) ? 1 : 0 })
    // Opened from a booking, nothing written yet
    for (const [key, name] of drafts) {
      if (out.some(c => c.key === key)) continue
      if (key.startsWith('wa:')) out.push({ kind: 'whatsapp', key, phone: key.slice(3), name, messages: [], at: '', fresh: 0 })
      else if (key.startsWith('em:')) out.push({ kind: 'email', key, email: key.slice(3), name, messages: [], at: '', fresh: 0 })
    }
    return out.sort((a, b) => b.at.localeCompare(a.at))
  }, [rows, emails, igRows, igContacts, bookings, chat, fresh, contacts, drafts, bookingsByPhone, bookingsByEmail])

  // Someone not yet in contacts wrote on WhatsApp: the trigger has added them, so read the list again
  const unknown = whatsapp && conversations.some(c => c.kind === 'whatsapp' && c.messages.length > 0 && !contacts.has(digits(c.phone)))
  useEffect(() => { if (unknown && !contactsError) { const t = setTimeout(() => void loadContacts(), 3000); return () => clearTimeout(t) } }, [unknown, rows.length, contactsError, loadContacts])

  const counts = useMemo(() => {
    const n: Record<Source, number> = { whatsapp: 0, email: 0, instagram: 0, portal: 0, chat: 0 }
    for (const c of conversations) n[c.kind]++
    return n
  }, [conversations])
  const sources: Source[] = [...(whatsapp ? ['whatsapp' as const] : []), ...(email ? ['email' as const] : []), ...(instagram ? ['instagram' as const] : []), ...(bookingsOn ? ['portal' as const] : []), ...(chatOn ? ['chat' as const] : [])]

  const q = search.trim().toLowerCase()
  const matches = (c: Conversation) => {
    if (!q) return true
    if (c.name.toLowerCase().includes(q)) return true
    if (c.kind === 'whatsapp') return c.phone.includes(q) || c.messages.some(m => m.body?.toLowerCase().includes(q))
    if (c.kind === 'email') return c.email.includes(q) || c.messages.some(m => (m.subject ?? '').toLowerCase().includes(q) || bodyOf(m).toLowerCase().includes(q))
    if (c.kind === 'instagram') return (c.contact?.username ?? '').toLowerCase().includes(q) || c.messages.some(m => m.body?.toLowerCase().includes(q))
    if (c.kind === 'chat') return c.item.body.toLowerCase().includes(q) || c.item.topicName.toLowerCase().includes(q)
    const b = c.booking
    return [b.ref, b.email, b.phone, b.wish, b.about, b.what_brings_you, b.place].some(x => x?.toLowerCase().includes(q))
  }
  const waitingCount = conversations.filter(c => (filter === 'all' || c.kind === filter) && waitingOnUs(c)).length
  const listed = conversations.filter(c =>
    (filter === 'all' || c.kind === filter)
    && (!waitingOnly || waitingOnUs(c))
    && (!onlyLabel || (c.kind === 'whatsapp' && contacts.get(c.phone)?.labels.includes(onlyLabel)))
    && matches(c))

  const current = conversations.find(c => c.key === open) ?? null
  const waCurrent = current?.kind === 'whatsapp' ? current : null
  const lastInbound = waCurrent ? [...waCurrent.messages].reverse().find(m => isIncoming(m) && m.message_type !== 'reaction') : undefined
  const win = waCurrent ? windowFrom(lastInbound ? when(lastInbound) : null, now) : null
  const igCurrent = current?.kind === 'instagram' ? current : null
  const igLastIn = igCurrent ? [...igCurrent.messages].reverse().find(m => m.direction === 'inbound') : undefined
  const igWin = igCurrent ? windowFrom(igLastIn ? igWhen(igLastIn) : null, now) : null

  // The same person elsewhere in the inbox, for the chips under the name
  const related = useMemo(() => {
    if (!current) return [] as { key: string; source: Source; label: string; name: string }[]
    const linked = current.kind === 'portal' ? [current.booking]
      : current.kind === 'whatsapp' ? bookingsByPhone.get(digits(current.phone)) ?? []
      : current.kind === 'instagram' ? bookings.filter(b => b.id === current.contact?.stay_id)
      : current.kind === 'chat' ? bookings.filter(b => b.profile?.id === current.item.author)
      : bookingsByEmail.get(current.email) ?? []
    const out = new Map<string, { key: string; source: Source; label: string; name: string }>()
    for (const b of linked) {
      if (current.kind !== 'portal') out.set(poKey(b.id), { key: poKey(b.id), source: 'portal', label: `Booking ${b.ref}`, name: b.name })
      const wa = b.phone ? conversations.find(c => c.kind === 'whatsapp' && digits(c.phone) === b.phone) : undefined
      if (wa && wa.key !== current.key) out.set(wa.key, { key: wa.key, source: 'whatsapp', label: 'WhatsApp chat', name: b.name })
      const em = b.email ? conversations.find(c => c.kind === 'email' && c.email === b.email!.toLowerCase()) : undefined
      if (em && em.key !== current.key) out.set(em.key, { key: em.key, source: 'email', label: 'Emails', name: b.name })
    }
    return [...out.values()]
  }, [current, conversations, bookings, bookingsByPhone, bookingsByEmail])

  const today = useMemo(() => {
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0)
    return rows.filter(m => isIncoming(m) && new Date(when(m)) >= dayStart).length
      + emails.filter(m => m.direction === 'inbound' && new Date(emailWhen(m)) >= dayStart).length
      + igRows.filter(m => m.direction === 'inbound' && new Date(igWhen(m)) >= dayStart).length
      + bookings.filter(b => new Date(b.created_at) >= dayStart).length
      + (chat ?? []).filter(c => new Date(c.at) >= dayStart).length
  }, [rows, emails, igRows, bookings, chat])

  // Opening a conversation clears its New marks; new messages in it scroll into view
  const choose = (key: string, draftName?: string) => {
    if (draftName && !conversations.some(c => c.key === key)) setDrafts(d => new Map(d).set(key, draftName))
    setOpen(key)
    const c = conversations.find(x => x.key === key)
    const ids = !c ? [] : c.kind === 'portal' ? [c.booking.id] : c.kind === 'chat' ? [c.key] : c.messages.map(m => m.id)
    setFresh(f => { const n = new Set(f); ids.forEach(id => n.delete(id)); return n })
  }
  const messageCount = current && current.kind !== 'portal' && current.kind !== 'chat' ? current.messages.length : 0
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [open, messageCount])

  // Reactions sit on the message they react to (the latest one per side wins, an empty one removes it)
  const reactionsFor = useMemo(() => {
    const map = new Map<string, Map<string, string>>()
    for (const m of waCurrent?.messages ?? []) {
      if (m.message_type !== 'reaction' || !m.reply_to_wa_message_id) continue
      const per = map.get(m.reply_to_wa_message_id) ?? new Map<string, string>()
      per.set(isIncoming(m) ? 'them' : 'us', m.body ?? '')
      map.set(m.reply_to_wa_message_id, per)
    }
    return map
  }, [waCurrent])
  const shownIds = new Set(waCurrent?.messages.map(m => m.wa_message_id))
  const bubbles = waCurrent?.messages.filter(m => m.message_type !== 'reaction' || !shownIds.has(m.reply_to_wa_message_id)) ?? []

  // Who each person is (their stay that matters today), for the list and the panel on the right
  const day = useMemo(() => todayIn(process.env.NEXT_PUBLIC_COMMUNITY_TIME_ZONE), [])
  const staysOf = (c: Conversation): InboxBooking[] => c.kind === 'portal'
    ? [c.booking, ...bookings.filter(b => b.id !== c.booking.id && ((b.phone && b.phone === c.booking.phone) || (b.email && b.email === c.booking.email)))]
    : c.kind === 'whatsapp' ? bookingsByPhone.get(digits(c.phone)) ?? []
    : c.kind === 'instagram' ? bookings.filter(b => b.id === c.contact?.stay_id)
    : c.kind === 'chat' ? bookings.filter(b => b.profile?.id === c.item.author)
    : bookingsByEmail.get(c.email) ?? []
  const stayOf = (c: Conversation) => (c.kind === 'portal' ? c.booking : pickStay(staysOf(c), day))
  const peopleBy = useMemo(() => {
    const phone = new Map<string, InboxPerson>(), mail = new Map<string, InboxPerson>(), stay = new Map<string, InboxPerson>()
    for (const p of people) {
      if (p.phone && !phone.has(p.phone)) phone.set(p.phone, p)
      if (p.email && !mail.has(p.email)) mail.set(p.email, p)
      if (p.stayId) stay.set(p.stayId, p)
    }
    return { phone, mail, stay }
  }, [people])
  const personOf = (c: Conversation): InboxPerson | null => {
    if (c.kind === 'whatsapp') return peopleBy.phone.get(digits(c.phone)) ?? null
    if (c.kind === 'email') return peopleBy.mail.get(c.email) ?? null
    if (c.kind === 'instagram') return (c.contact?.stay_id && peopleBy.stay.get(c.contact.stay_id)) || null
    if (c.kind === 'chat') return people.find(p => p.profileId === c.item.author) ?? null
    const b = c.booking
    return peopleBy.stay.get(b.id) ?? (b.phone ? peopleBy.phone.get(b.phone) : undefined) ?? (b.email ? peopleBy.mail.get(b.email.toLowerCase()) : undefined) ?? null
  }
  // People's answer first; without it, the stay, but an old cancelled one says nothing about who they are now
  const whoOf = (c: Conversation): string => {
    const p = personOf(c)
    if (p) return peopleLine(p, day)
    const s = stayOf(c)
    return s && s.stage !== 'not_coming' ? personLine(s, day) : ''
  }

  // Open the newest conversation waiting on us, once, on a screen wide enough to show it beside the list
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || open || window.innerWidth <= 760) return
    opened.current = true
    const first = conversations.find(waitingOnUs) ?? conversations[0]
    if (first) void Promise.resolve().then(() => setOpen(o => o ?? first.key))
  }, [conversations, open])

  // The AI's open questions stay in sight (Roux: "the questions are outstanding, so that's really important")
  const [aiOpen, setAiOpen] = useState(initialAiOpen)
  useEffect(() => {
    if (!whatsapp) return
    fetch('/api/admin/whatsapp/ai/questions?show=open', { cache: 'no-store' }).then(r => r.json())
      .then((b: { open?: number }) => { if (typeof b.open === 'number') setAiOpen(b.open) }).catch(() => {})
  }, [whatsapp])
  const chip = (on: boolean, color = 'var(--ink)') => ({
    display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, borderRadius: 999, padding: '3px 9px', cursor: 'pointer',
    border: `1px solid ${on ? color : 'var(--rule)'}`, background: on ? `${color === 'var(--ink)' ? 'var(--rule)' : `${color}14`}` : 'transparent', color: on ? color : 'var(--ink-3)',
  }) as const

  return (
    <div className="inbox" style={{ maxWidth: 1440, margin: '0 auto' }}>
      <style>{`
        .inbox { padding: 12px 20px 24px; }
        .inbox-chips { display: contents; }
        .wa-grid { display: grid; grid-template-columns: 300px minmax(0, 1fr) 340px; height: calc(100vh - 150px); min-height: 480px; border: 1px solid var(--rule); border-radius: 12px; overflow: hidden; background: var(--surface); }
        .wa-list { border-right: 1px solid var(--rule); display: flex; flex-direction: column; min-height: 0; }
        .wa-chat { display: flex; flex-direction: column; min-height: 0; }
        .wa-panel { border-left: 1px solid var(--rule); overflow-y: auto; min-height: 0; }
        @media (max-width: 1100px) {
          .wa-grid { grid-template-columns: 280px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; height: auto; }
          .wa-list, .wa-chat { height: calc(100vh - 150px); min-height: 480px; }
          .wa-panel { grid-column: 1 / -1; border-left: 0; border-top: 1px solid var(--rule); }
        }
        @media (max-width: 760px) {
          .wa-grid { grid-template-columns: minmax(0, 1fr); }
          .wa-grid[data-open="1"] .wa-list { display: none; }
          .wa-grid[data-open="0"] .wa-chat { display: none; }
        }
        .inbox-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; }
        .inbox-bar input, .inbox-bar select { padding: 6px 12px; border-radius: 999px; border: 1px solid var(--rule); background: var(--bg, var(--surface)); color: var(--ink); font-size: 13px; }
        .inbox-bar .inbox-search { width: 260px; }
        .wa-back { align-items: center; justify-content: center; flex: none; width: 44px; height: 44px; margin: -6px 0 -6px -8px; border: 0; border-radius: 999px; background: var(--ctl, #e3e8f4); color: var(--ink); cursor: pointer; }
        @media (min-width: 761px) { .wa-back { display: none !important; } }
        @media (max-width: 760px) {
          .wa-back { display: inline-flex; }
          .inbox { padding: 10px 12px 12px; }
          .inbox-bar .inbox-search { width: 100%; height: 44px; }
          .inbox-chips { display: flex; align-items: center; gap: 6px; width: calc(100% + 24px); margin: 0 -12px; padding: 0 12px; overflow-x: auto; scrollbar-width: none; }
          .inbox-chips > *, .inbox-chips > span > * { flex-shrink: 0; }
          .inbox-chips span { flex-wrap: nowrap !important; white-space: nowrap; }
          .inbox-chips :is(button, a, select) { min-height: 44px !important; }
          .inbox-chips a { display: inline-flex; align-items: center; }
          /* An open conversation takes the whole screen between the two bars, so the reply box is always in reach */
          .inbox:has(.wa-grid[data-open="1"]) .inbox-bar { display: none; }
          .inbox .wa-chat { height: calc(100dvh - var(--topbar-h, 60px) - var(--tabbar-h, 62px) - 24px); min-height: 360px; }
          .inbox .wa-list { height: auto; min-height: 0; border-right: 0; }
          /* The assistant's button would cover Send */
          body:has(.wa-grid[data-open="1"]) .assistant-dot { display: none !important; }
        }
        ${SOURCE_TIP_CSS}
      `}</style>

      {/* One line instead of a header and a sentence (Roux, 21 Dec 2026: "tighten up everything") */}
      <div className="inbox-bar">
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, number, email, @handle or text…" aria-label="Search conversations" className="inbox-search" />
        {/* On a phone one row that scrolls sideways, under the search */}
        <div className="inbox-chips">
        {sources.length > 1 && (
          <span role="group" aria-label="Show" style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 5 }}>
            <button onClick={() => setFilter('all')} aria-pressed={filter === 'all'} style={chip(filter === 'all')}>All</button>
            {sources.map(src => (
              <button key={src} onClick={() => setFilter(f => (f === src ? 'all' : src))} aria-pressed={filter === src} title={counts[src] > 0 ? undefined : `${SOURCE_SHORT[src]}: nothing yet`} aria-label={counts[src] > 0 ? undefined : `${SOURCE_SHORT[src]}: nothing yet`} style={chip(filter === src, SOURCE_COLOR[src])}>
                {/* A channel with nothing in it is its icon only, so the row stays one row */}
                <SourceIcon source={src} size={16} tip={false} />{counts[src] > 0 || filter === src ? <>{SOURCE_SHORT[src]} <span style={{ fontWeight: 500 }}>{counts[src]}</span></> : null}
              </button>
            ))}
          </span>
        )}
        <button onClick={() => setWaitingOnly(w => !w)} aria-pressed={waitingOnly} style={chip(waitingOnly, '#b45309')}
          title="Only the conversations where they wrote last, and booking requests and chat messages nobody has answered">
          Waiting on us <span style={{ fontWeight: 500 }}>{waitingCount}</span>
        </button>
        {labels.length > 0 && (filter === 'all' || filter === 'whatsapp') && (
          <select value={onlyLabel} onChange={e => setOnlyLabel(e.target.value)} aria-label="Show one label" style={{ fontSize: 12.5, padding: '4px 10px' }}>
            <option value="">All labels</option>
            {labels.map(l => <option key={l.name} value={l.name}>{l.name} ({[...contacts.values()].filter(c => c.labels.includes(l.name)).length})</option>)}
          </select>
        )}
        <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {/* One link: the questions are on the assistant's page */}
          {whatsapp && aiOpen > 0 && <a href="/admin/whatsapp/ai" style={{ ...chip(true, '#b45309'), textDecoration: 'none' }}>{aiOpen} AI {aiOpen === 1 ? 'question' : 'questions'} to answer</a>}
          {whatsapp && aiOpen === 0 && <a href="/admin/whatsapp/ai" style={{ ...chip(false), textDecoration: 'none' }}>AI assistant</a>}
          {whatsapp && <a href="/admin/whatsapp/team" style={{ ...chip(false), textDecoration: 'none' }}>Team check-ins</a>}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--ink-3)' }}
            title={`${today} today · ${live ? 'live' : 'paused'}${checked ? ` · last checked ${fmtDate(checked, 'time')}` : ''}`}>
            <span role="img" aria-label={live && !error ? 'Live' : 'Not live'} style={{ width: 8, height: 8, borderRadius: 999, background: live && !error ? '#16a34a' : 'var(--ink-4)' }} />
            {live && !error ? null : 'Paused'}
          </span>
        </span>
        </div>
      </div>
      {contactsError && <p style={{ margin: '0 0 8px', fontSize: 11.5, color: 'var(--ink-3)' }}>{contactsError}</p>}

      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--rv-bad, #b91c1c)', background: 'var(--rv-bad-bg, #b91c1c12)', border: '1px solid var(--rv-bad-line, #b91c1c40)', borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>{error}</div>}

      {conversations.length === 0 ? (
        <EmptyState icon="chat" title="Nothing in the inbox yet" text="WhatsApp messages, emails, Instagram DMs and booking requests show up here within a few seconds of arriving, and chat messages that need someone within an hour or two." />
      ) : (
        <div className="wa-grid" data-open={current ? '1' : '0'}>
          <aside className="wa-list" aria-label="Conversations">
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {listed.length === 0 && waitingOnly && <p style={{ padding: 16, fontSize: 13, color: 'var(--ink-3)' }}>Nobody is waiting on us. Nice.</p>}
              {listed.length === 0 && !waitingOnly && (filter === 'instagram' && counts.instagram === 0 && !q
                ? <p style={{ padding: 16, fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>
                    {canSendInstagram ? 'No Instagram DMs yet. New ones show up here within a few seconds.'
                      : 'Instagram DMs aren’t connected yet. Once Protopia’s Instagram is linked, new DMs show up here, and someone new who writes becomes a lead.'}
                  </p>
                : filter === 'chat' && counts.chat === 0 && !q ? <p style={{ padding: 16, fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>Nothing in the chat needs the team. Unanswered questions, problems and requests show up here, from the topics the portal may read.</p>
                : <p style={{ padding: 16, fontSize: 13, color: 'var(--ink-3)' }}>No conversations match.</p>)}
              {listed.map(c => {
                const on = c.key === open
                const color = SOURCE_COLOR[c.kind]
                const isNewBooking = c.kind === 'portal' && c.booking.stage === 'new'
                const who = c.kind === 'portal' ? '' : whoOf(c)
                return (
                  <button key={c.key} onClick={() => choose(c.key)} aria-current={on || undefined}
                    style={{ display: 'flex', gap: 10, alignItems: 'flex-start', width: '100%', textAlign: 'left', padding: '11px 14px', border: 0, borderBottom: '1px solid var(--rule)', cursor: 'pointer',
                      background: on ? 'var(--rule)' : 'transparent', color: 'var(--ink)' }}>
                    <span style={{ marginTop: 1 }}><SourceIcon source={c.kind} size={22} /></span>
                    <span style={{ display: 'block', flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                        <b style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</b>
                        {c.at && (
                          <time dateTime={c.at} style={{ marginLeft: 'auto', fontSize: 11.5, color: c.fresh ? color : 'var(--ink-3)', flexShrink: 0 }}>
                            {fmtDate(c.at, new Date(c.at).toDateString() === new Date().toDateString() ? 'time' : 'day')}
                          </time>
                        )}
                      </span>
                      <span style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 3 }}>
                        <span style={{ fontSize: 13, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                          {c.kind === 'portal' && <b style={{ fontWeight: 600 }}>{c.booking.ref} · </b>}{convPreview(c, day)}
                        </span>
                        {c.fresh > 0 && <span style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: color, borderRadius: 999, padding: '1px 7px' }}>{c.kind === 'portal' || c.kind === 'chat' ? 'New' : c.fresh}</span>}
                        {!c.fresh && (isNewBooking || (c.kind === 'chat' && c.item.state === 'open')) && <span style={{ fontSize: 11, fontWeight: 700, color, border: `1px solid ${color}66`, borderRadius: 999, padding: '0 6px' }}>To answer</span>}
                      </span>
                      {who && <span style={{ display: 'block', marginTop: 3, fontSize: 12, fontWeight: 600, color: 'var(--ink-2, var(--ink))', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{who}</span>}
                      {c.kind === 'whatsapp' && <LabelChips labels={contacts.get(c.phone)?.labels ?? []} />}
                    </span>
                  </button>
                )
              })}
            </div>
          </aside>

          <section className="wa-chat" aria-label="Conversation">
            {!current ? (
              <div style={{ margin: 'auto', fontSize: 14, color: 'var(--ink-3)' }}>Choose a conversation.</div>
            ) : (
              <>
                <header style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--rule)', flexWrap: 'wrap' }}>
                  <button className="wa-back no-min-height" onClick={() => setOpen(null)} aria-label="Back to conversations"
                    ><Icon name="left" size={20} /></button>
                  <SourceIcon source={current.kind} size={26} />
                  <div style={{ minWidth: 0 }}>
                    <b style={{ fontSize: 15 }}>{current.name}</b>
                    <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                      {current.kind === 'whatsapp' ? (current.name !== current.phone ? `WhatsApp · +${current.phone}` : 'WhatsApp')
                        : current.kind === 'email' ? `Email · ${current.email}`
                        : current.kind === 'instagram' ? `Instagram${current.contact?.username ? ` · @${current.contact.username}` : ''}`
                        : current.kind === 'chat' ? `Community chat · ${current.item.topicName}`
                        : `Portal booking · ${current.booking.ref}`}
                    </div>
                  </div>
                  {related.length > 0 && (
                    <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' }} aria-label="Same person">
                      {related.map(r => (
                        <button key={r.key} onClick={() => choose(r.key)} style={chip(false)} title={`Open ${r.label.toLowerCase()} with ${r.name}`}>
                          <SourceIcon source={r.source} size={15} />{r.label}
                        </button>
                      ))}
                    </div>
                  )}
                </header>

                {current.kind === 'whatsapp' && (
                  <>
                    <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 8px', display: 'flex', flexDirection: 'column', gap: 6 }} aria-live="polite">
                      {bubbles.length === 0 && <p style={{ margin: 'auto', fontSize: 13, color: 'var(--ink-3)' }}>No WhatsApp messages with {current.name} yet. Start with an approved template.</p>}
                      {bubbles.map((m, i) => {
                        const prev = bubbles[i - 1]
                        const newDay = !prev || new Date(when(prev)).toDateString() !== new Date(when(m)).toDateString()
                        const reactions = [...(reactionsFor.get(m.wa_message_id ?? '')?.values() ?? [])].filter(Boolean)
                        return (
                          <div key={m.id} style={{ display: 'contents' }}>
                            {newDay && <div style={{ alignSelf: 'center', fontSize: 11.5, color: 'var(--ink-3)', margin: '8px 0' }}>{fmtDate(when(m), 'weekdayYear')}</div>}
                            <Bubble m={m} incoming={isIncoming(m)} isNew={fresh.has(m.id)} reactions={reactions} />
                          </div>
                        )
                      })}
                      <div ref={bottom} />
                    </div>
                    {win && <Composer key={current.phone} phone={current.phone} name={current.name} window={win} onSent={() => void check()} />}
                  </>
                )}

                {current.kind === 'email' && (
                  <>
                    <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 8px', display: 'flex', flexDirection: 'column', gap: 8 }} aria-live="polite">
                      {current.messages.length === 0 && <p style={{ margin: 'auto', fontSize: 13, color: 'var(--ink-3)' }}>No emails with {current.email} yet. Write the first one below.</p>}
                      <EmailMessages messages={current.messages} fresh={fresh} />
                      <div ref={bottom} />
                    </div>
                    <EmailComposer key={current.email} to={current.email} name={current.name} mailbox={email} canSend={canSendEmail}
                      hasThread={current.messages.some(m => m.direction === 'inbound')}
                      suggestedSubject={bookingsByEmail.get(current.email)?.[0] ? `Your stay request ${bookingsByEmail.get(current.email)![0].ref}` : ''}
                      onSent={() => void check()} />
                  </>
                )}

                {current.kind === 'instagram' && igWin && (
                  <>
                    <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 8px', display: 'flex', flexDirection: 'column', gap: 6 }} aria-live="polite">
                      <InstagramMessages messages={current.messages} fresh={fresh} />
                      <div ref={bottom} />
                    </div>
                    <InstagramComposer key={current.igId} to={current.igId} name={current.name} canSend={canSendInstagram} window={igWin} onSent={() => void check()} />
                  </>
                )}

                {current.kind === 'chat' && <ChatItemView key={current.key} c={current.item} onChange={async () => { while (busy.current) await new Promise(r => setTimeout(r, 100)); await check() }} />}

                {current.kind === 'portal' && (() => {
                  const b = current.booking
                  const wa = b.phone ? conversations.find(c => c.kind === 'whatsapp' && digits(c.phone) === b.phone) : undefined
                  const em = b.email ? conversations.find(c => c.kind === 'email' && c.email === b.email!.toLowerCase()) : undefined
                  return (
                    <BookingView b={b} emailOn={!!email}
                      hasWhatsApp={!!wa && wa.kind === 'whatsapp' && wa.messages.length > 0} hasEmail={!!em && em.kind === 'email' && em.messages.length > 0}
                      onWhatsApp={whatsapp && b.phone ? () => choose(wa?.key ?? waKey(b.phone!), b.name) : null}
                      onEmail={b.email ? () => choose(em?.key ?? emKey(b.email!), b.name) : null} />
                  )
                })()}
              </>
            )}
          </section>

          <aside className="wa-panel" aria-label="About this person">
            {current ? (() => {
              const all = staysOf(current)
              const stay = stayOf(current)
              return (
                <PersonPanel name={current.name} stay={stay} others={all.filter(b => b.id !== stay?.id)} who={whoOf(current)} profileId={current.kind === 'chat' ? current.item.author : null} timeline={timelineOf(current)}
                  contact={current.kind === 'whatsapp' ? contacts.get(current.phone) ?? null : null} window={win} today={day}>
                  {/* Their name, labels and team note sit with who they are, so the chat keeps its room */}
                  {current.kind === 'whatsapp' && !contactsError && current.messages.length > 0 && (
                    <ContactCard key={`${current.phone}:${contacts.get(current.phone)?.name ?? ''}:${contacts.get(current.phone)?.note ?? ''}`} inPanel
                      phone={current.phone} contact={contacts.get(current.phone) ?? null} labels={labels} onSaved={gotContacts} />
                  )}
                </PersonPanel>
              )
            })() : (
              <p style={{ margin: 0, padding: 16, fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>
                Choose a conversation to see who it is: their stay, its stage and dates, the kind of stay, their place, and what they told us.
              </p>
            )}
            {whatsapp && <RulesPanel folded name={waCurrent?.name ?? null} phone={waCurrent?.phone ?? null} window={win} />}
          </aside>
        </div>
      )}
    </div>
  )
}

function Bubble({ m, incoming, isNew, reactions }: { m: WhatsAppMessage; incoming: boolean; isNew: boolean; reactions: string[] }) {
  const t = m.message_type
  const ticks = incoming ? '' : (m.failed_at || m.status === 'failed') ? ` · Failed${failReason(m.error)}` : m.read_at ? ' · Read' : m.delivered_at ? ' · Delivered'
    : m.sent_at ? ' · Sent' : m.status === 'queued' ? ' · Queued' : m.status === 'sending' ? ' · Sending…' : ` · ${m.status}`
  return (
    <div style={{ alignSelf: incoming ? 'flex-start' : 'flex-end', maxWidth: 'min(75%, 520px)', position: 'relative', marginBottom: reactions.length ? 12 : 0 }}>
      <div style={{
        padding: '8px 12px', borderRadius: 14, fontSize: 14, lineHeight: 1.5, color: 'var(--ink)',
        background: incoming ? 'var(--rule)' : '#16a34a26',
        borderBottomLeftRadius: incoming ? 4 : 14, borderBottomRightRadius: incoming ? 14 : 4,
        outline: isNew ? '2px solid #16a34a80' : undefined,
      }}>
        {t === 'reaction' ? (
          <span style={{ color: 'var(--ink-3)', fontSize: 13 }}>{m.body ? <>Reacted <span style={{ fontSize: 18 }}>{m.body}</span></> : 'Removed a reaction'}</span>
        ) : MEDIA.has(t) ? (
          <Media m={m} />
        ) : m.body ? (
          <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: isOnlyEmoji(m.body) ? 32 : undefined }}>{m.body}</span>
        ) : (
          <span style={{ color: 'var(--ink-3)', fontStyle: 'italic' }}>{preview(m)}</span>
        )}
        {MEDIA.has(t) && m.body && <div style={{ marginTop: 4, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.body}</div>}
        <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 2, textAlign: 'right' }}>
          {!incoming && (() => {
            const who = sender(m)
            return (
              <span title={who.bot ? 'Sent automatically' : 'Sent by a person on the team'}
                style={{ marginRight: 6, padding: '0 6px', borderRadius: 999, fontWeight: 600,
                  border: `1px solid ${who.bot ? '#7c3aed66' : '#16a34a66'}`, color: who.bot ? '#7c3aed' : '#15803d' }}>
                {who.label}
              </span>
            )
          })()}
          {m.reply_to_wa_message_id && t !== 'reaction' && 'Reply · '}{fmtDate(when(m), 'time')}{ticks}{isNew && <b style={{ color: '#15803d' }}> · New</b>}
        </div>
      </div>
      {reactions.length > 0 && (
        <span style={{ position: 'absolute', bottom: -12, [incoming ? 'left' : 'right']: 8, background: 'var(--surface)', border: '1px solid var(--rule)', borderRadius: 999, padding: '0 6px', fontSize: 14 }}>
          {reactions.join('')}
        </span>
      )}
    </div>
  )
}

/** Why a message failed, in a few words ("window_closed" → "the 24-hour window had closed") */
function failReason(e: unknown): string {
  const raw = typeof e === 'string' ? e : e && typeof e === 'object' ? String((e as { code?: unknown; message?: unknown }).message ?? (e as { code?: unknown }).code ?? '') : ''
  if (!raw) return ''
  if (/window_closed/i.test(raw)) return ': the 24-hour window had closed'
  return `: ${raw.replace(/_/g, ' ').slice(0, 120)}`
}

/** A voice note plays, a photo or sticker shows, a video plays, a file downloads */
function Media({ m }: { m: WhatsAppMessage }) {
  const [broken, setBroken] = useState('')
  const src = mediaUrl(m)
  const onError = async () => {
    const res = await fetch(src).catch(() => null)
    const body = res ? await res.json().catch(() => ({})) : {}
    setBroken(body.error ?? 'Could not load this file.')
  }
  if (broken) return <span style={{ color: 'var(--ink-3)', fontSize: 13 }}>{preview(m)}: {broken}</span>
  const t = m.message_type
  if (t === 'audio' || t === 'voice') return <audio controls preload="metadata" src={src} onError={onError} style={{ width: 260, maxWidth: '100%', display: 'block' }} />
  if (t === 'image' || t === 'sticker')
    return <img src={src} alt={t === 'sticker' ? 'Sticker' : m.body || 'Photo'} loading="lazy" onError={onError} style={{ maxWidth: t === 'sticker' ? 140 : 320, width: '100%', borderRadius: 8, display: 'block' }} />
  if (t === 'video') return <video controls preload="metadata" src={src} onError={onError} style={{ maxWidth: 320, width: '100%', borderRadius: 8, display: 'block' }} />
  return <a href={src} download={m.media_filename || undefined} style={{ color: 'var(--ink)' }}>{m.media_filename || 'Download file'}</a>
}

const isOnlyEmoji = (s: string) => s.length <= 16 && /^(\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s)+$/u.test(s) && /\p{Extended_Pictographic}/u.test(s)
