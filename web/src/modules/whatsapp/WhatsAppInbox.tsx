'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { fmtDate } from '@/core/lib/format'
import type { WhatsAppMessage } from './messages'
import { windowFrom } from './rules'
import Composer from './Composer'
import RulesPanel from './RulesPanel'
import ContactCard, { LabelChips } from './ContactCard'
import type { Contact, ContactLabel } from './contacts'

/**
 * Admin › WhatsApp: the community's WhatsApp Business number as a chat app. Conversations (one per phone number) on
 * the left, newest first; the chosen conversation on the right, oldest at the top. Emoji reactions sit on the message
 * they react to; voice notes, photos, videos, stickers and files play or show through /api/admin/whatsapp/media/<id>.
 * While the page is open and visible it asks /api/admin/whatsapp for anything new every few seconds.
 */

const EVERY_MS = 5000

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
  if (t === 'audio' || t === 'voice') return '🎤 Voice note'
  if (t === 'image') return m.body ? `📷 ${m.body}` : '📷 Photo'
  if (t === 'video') return m.body ? `🎥 ${m.body}` : '🎥 Video'
  if (t === 'sticker') return 'Sticker'
  if (t === 'document') return `📄 ${m.media_filename || 'File'}`
  if (m.template_name) return `Template: ${m.template_name}`
  return m.body || (t ? t[0].toUpperCase() + t.slice(1) : 'Message')
}

interface Conversation { phone: string; name: string; messages: WhatsAppMessage[]; last: WhatsAppMessage; fresh: number }

export default function WhatsAppInbox({ initial, initialError }: { initial: WhatsAppMessage[]; initialError: string }) {
  const [rows, setRows] = useState(() => merge([], initial))
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [error, setError] = useState(initialError)
  const [live, setLive] = useState(true)
  const [checked, setChecked] = useState<Date | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [contacts, setContacts] = useState<Map<string, Contact>>(new Map())
  const [labels, setLabels] = useState<ContactLabel[]>([])
  const [onlyLabel, setOnlyLabel] = useState('')
  const [contactsError, setContactsError] = useState('')
  const since = useRef(latest(initial))
  const busy = useRef(false)
  const known = useRef(new Set(initial.map(m => m.id)))
  const bottom = useRef<HTMLDivElement>(null)
  // The 24-hour window's countdown moves on its own
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])

  const check = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const res = await fetch(`/api/admin/whatsapp${since.current ? `?since=${encodeURIComponent(since.current)}` : ''}`, { cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) { setError(body.error ?? `Could not check for new messages (${res.status}).`); return }
      const got: WhatsAppMessage[] = body.messages ?? []
      setError('')
      setChecked(new Date())
      if (!got.length) return
      const newest = latest(got)
      if (newest > since.current) since.current = newest
      const added = got.filter(g => !known.current.has(g.id)).map(g => g.id)
      added.forEach(id => known.current.add(id))
      if (added.length) setFresh(f => new Set([...f, ...added]))
      setRows(rs => merge(rs, got))
    } catch {
      setError('Could not reach the portal to check for new messages. Trying again…')
    } finally {
      busy.current = false
    }
  }, [])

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
  useEffect(() => { void Promise.resolve().then(loadContacts) }, [loadContacts])

  // Ask every few seconds while the tab is visible; check at once when it comes back
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null
    const start = () => { if (!timer) { timer = setInterval(check, EVERY_MS); setLive(true) } }
    const stop = () => { if (timer) { clearInterval(timer); timer = null }; setLive(false) }
    const onVisible = () => { if (document.visibilityState === 'visible') { void check(); start() } else stop() }
    if (document.visibilityState === 'visible') start()
    document.addEventListener('visibilitychange', onVisible)
    return () => { stop(); document.removeEventListener('visibilitychange', onVisible) }
  }, [check])

  // One conversation per phone number, the most recent first
  const conversations = useMemo<Conversation[]>(() => {
    const byPhone = new Map<string, WhatsAppMessage[]>()
    for (const m of rows) byPhone.set(m.contact_phone, [...(byPhone.get(m.contact_phone) ?? []), m])
    return [...byPhone.entries()].map(([phone, messages]) => ({
      phone,
      name: contacts.get(phone)?.name || [...messages].reverse().find(m => m.contact_name)?.contact_name || phone,
      messages,
      last: messages[messages.length - 1],
      fresh: messages.filter(m => fresh.has(m.id) && isIncoming(m)).length,
    })).sort((a, b) => when(b.last).localeCompare(when(a.last)))
  }, [rows, fresh, contacts])

  // Someone not yet in contacts wrote: the trigger has added them, so read the list again
  const unknown = conversations.some(c => !contacts.has(c.phone.replace(/[^0-9]/g, '')))
  useEffect(() => { if (unknown && !contactsError) { const t = setTimeout(() => void loadContacts(), 3000); return () => clearTimeout(t) } }, [unknown, rows.length, contactsError, loadContacts])

  const q = search.trim().toLowerCase()
  const labelled = onlyLabel ? conversations.filter(c => contacts.get(c.phone)?.labels.includes(onlyLabel)) : conversations
  const listed = q
    ? labelled.filter(c => c.name.toLowerCase().includes(q) || c.phone.includes(q) || c.messages.some(m => m.body?.toLowerCase().includes(q)))
    : labelled

  const current = conversations.find(c => c.phone === open) ?? null
  const lastInbound = current ? [...current.messages].reverse().find(m => isIncoming(m) && m.message_type !== 'reaction') : undefined
  const win = current ? windowFrom(lastInbound ? when(lastInbound) : null, now) : null

  const today = useMemo(() => {
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0)
    return rows.filter(m => isIncoming(m) && new Date(when(m)) >= dayStart).length
  }, [rows])

  // Opening a conversation clears its New marks; new messages in it scroll into view
  const choose = (phone: string) => {
    setOpen(phone)
    const ids = conversations.find(c => c.phone === phone)?.messages.map(m => m.id) ?? []
    setFresh(f => { const n = new Set(f); ids.forEach(id => n.delete(id)); return n })
  }
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [open, current?.messages.length])

  // Reactions sit on the message they react to (the latest one per side wins, an empty one removes it)
  const reactionsFor = useMemo(() => {
    const map = new Map<string, Map<string, string>>()
    for (const m of current?.messages ?? []) {
      if (m.message_type !== 'reaction' || !m.reply_to_wa_message_id) continue
      const per = map.get(m.reply_to_wa_message_id) ?? new Map<string, string>()
      per.set(isIncoming(m) ? 'them' : 'us', m.body ?? '')
      map.set(m.reply_to_wa_message_id, per)
    }
    return map
  }, [current])
  const shownIds = new Set(current?.messages.map(m => m.wa_message_id))
  const bubbles = current?.messages.filter(m => m.message_type !== 'reaction' || !shownIds.has(m.reply_to_wa_message_id)) ?? []

  return (
    <div style={{ maxWidth: 1440, margin: '0 auto', padding: '48px 20px 40px' }}>
      <style>{`
        .wa-grid { display: grid; grid-template-columns: 280px minmax(0, 1fr) 340px; height: calc(100vh - 220px); min-height: 480px; border: 1px solid var(--rule); border-radius: 12px; overflow: hidden; background: var(--surface); }
        .wa-list { border-right: 1px solid var(--rule); display: flex; flex-direction: column; min-height: 0; }
        .wa-chat { display: flex; flex-direction: column; min-height: 0; }
        .wa-panel { border-left: 1px solid var(--rule); overflow-y: auto; min-height: 0; }
        .wa-back { display: none; }
        @media (max-width: 1100px) {
          .wa-grid { grid-template-columns: 260px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; height: auto; }
          .wa-list, .wa-chat { height: calc(100vh - 220px); min-height: 480px; }
          .wa-panel { grid-column: 1 / -1; border-left: 0; border-top: 1px solid var(--rule); }
        }
        @media (max-width: 760px) {
          .wa-grid { grid-template-columns: minmax(0, 1fr); }
          .wa-grid[data-open="1"] .wa-list { display: none; }
          .wa-grid[data-open="0"] .wa-chat { display: none; }
          .wa-back { display: inline-flex; }
        }
      `}</style>

      <PageHeader
        eyebrow="Admin"
        title="WhatsApp"
        subtitle={<>Messages to {COMMUNITY_NAME}&rsquo;s WhatsApp number, as they arrive. <b>{today}</b> today.</>}
        actions={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
            <a href="/admin/whatsapp/team" style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink)', border: '1px solid var(--rule)', borderRadius: 999, padding: '4px 11px', textDecoration: 'none' }}>Team check-ins</a>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--ink-3)' }}
              title={checked ? `Last checked ${fmtDate(checked, 'time')}` : undefined}>
              <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, background: live && !error ? '#16a34a' : 'var(--ink-4)' }} />
              {live ? 'Live' : 'Paused while this tab is hidden'}
            </span>
          </span>
        }
      />

      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--rv-bad, #b91c1c)', background: 'var(--rv-bad-bg, #b91c1c12)', border: '1px solid var(--rv-bad-line, #b91c1c40)', borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>{error}</div>}

      {rows.length === 0 ? (
        <EmptyState icon="chat" title="No WhatsApp messages yet" text="Messages to the WhatsApp number show up here within a few seconds of arriving." />
      ) : (
        <div className="wa-grid" data-open={current ? '1' : '0'}>
          <aside className="wa-list" aria-label="Conversations">
            <div style={{ padding: 10, borderBottom: '1px solid var(--rule)' }}>
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, number or text…" aria-label="Search conversations"
                style={{ width: '100%', padding: '7px 12px', borderRadius: 999, border: '1px solid var(--rule)', background: 'var(--bg, var(--surface))', color: 'var(--ink)', fontSize: 13 }} />
              {labels.length > 0 && (
                <select value={onlyLabel} onChange={e => setOnlyLabel(e.target.value)} aria-label="Show one label"
                  style={{ width: '100%', marginTop: 6, padding: '5px 10px', borderRadius: 999, border: '1px solid var(--rule)', background: 'var(--bg, var(--surface))', color: 'var(--ink)', fontSize: 12.5 }}>
                  <option value="">Everyone</option>
                  {labels.map(l => <option key={l.name} value={l.name}>{l.name} ({[...contacts.values()].filter(c => c.labels.includes(l.name)).length})</option>)}
                </select>
              )}
              {contactsError && <p style={{ margin: '6px 2px 0', fontSize: 11.5, color: 'var(--ink-3)' }}>{contactsError}</p>}
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {listed.length === 0 && <p style={{ padding: 16, fontSize: 13, color: 'var(--ink-3)' }}>No conversations match.</p>}
              {listed.map(c => {
                const on = c.phone === open
                return (
                  <button key={c.phone} onClick={() => choose(c.phone)} aria-current={on || undefined}
                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: '11px 14px', border: 0, borderBottom: '1px solid var(--rule)', cursor: 'pointer',
                      background: on ? 'var(--rule)' : 'transparent', color: 'var(--ink)' }}>
                    <span style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                      <b style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</b>
                      <time dateTime={when(c.last)} style={{ marginLeft: 'auto', fontSize: 11.5, color: c.fresh ? '#15803d' : 'var(--ink-3)', flexShrink: 0 }}>
                        {fmtDate(when(c.last), new Date(when(c.last)).toDateString() === new Date().toDateString() ? 'time' : 'day')}
                      </time>
                    </span>
                    <span style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 3 }}>
                      <span style={{ fontSize: 13, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                        {!isIncoming(c.last) && (BOTS.has((c.last.source ?? '').toLowerCase()) ? `${sender(c.last).label}: ` : 'You: ')}{preview(c.last)}
                      </span>
                      {c.fresh > 0 && <span style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: '#16a34a', borderRadius: 999, padding: '1px 7px' }}>{c.fresh}</span>}
                    </span>
                    <LabelChips labels={contacts.get(c.phone)?.labels ?? []} />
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
                <header style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--rule)' }}>
                  <button className="wa-back" onClick={() => setOpen(null)} aria-label="Back to conversations"
                    style={{ border: 0, background: 'transparent', fontSize: 18, cursor: 'pointer', color: 'var(--ink)' }}>←</button>
                  <div>
                    <b style={{ fontSize: 15 }}>{current.name}</b>
                    {current.name !== current.phone && <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>+{current.phone}</div>}
                  </div>
                </header>
                {!contactsError && (
                  <ContactCard key={`${current.phone}:${contacts.get(current.phone)?.name ?? ''}:${contacts.get(current.phone)?.note ?? ''}`}
                    phone={current.phone} contact={contacts.get(current.phone) ?? null} labels={labels} onSaved={gotContacts} />
                )}
                <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 8px', display: 'flex', flexDirection: 'column', gap: 6 }} aria-live="polite">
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
          </section>

          <RulesPanel name={current?.name ?? null} phone={current?.phone ?? null} window={win} />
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
                {who.bot ? '🤖 ' : '👤 '}{who.label}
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
  return <a href={src} download={m.media_filename || undefined} style={{ color: 'var(--ink)' }}>📄 {m.media_filename || 'Download file'}</a>
}

const isOnlyEmoji = (s: string) => s.length <= 16 && /^(\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s)+$/u.test(s) && /\p{Extended_Pictographic}/u.test(s)
