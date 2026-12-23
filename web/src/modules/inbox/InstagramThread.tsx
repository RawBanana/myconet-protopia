'use client'

import { useState } from 'react'
import { Icon } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { fmtLeft, type Window } from '@/modules/whatsapp/rules'
import type { IgMessage } from './instagram'

/**
 * One Instagram DM conversation in Admin › Inbox: the messages as bubbles (pink for ours), and a reply box that works
 * inside Instagram's 24 hours after their last message. Photos and other attachments open from Instagram's link.
 */

const PINK = '#db2777'
const when = (m: IgMessage) => m.sent_at ?? m.created_at

const SENT_BY: Record<string, string> = { portal: 'Team · portal', phone_app: 'Team · Instagram app', ai: 'AI' }

export function InstagramMessages({ messages, fresh }: { messages: IgMessage[]; fresh: Set<string> }) {
  return (
    <>
      {messages.map((m, i) => {
        const prev = messages[i - 1]
        const newDay = !prev || new Date(when(prev)).toDateString() !== new Date(when(m)).toDateString()
        const incoming = m.direction === 'inbound'
        const status = incoming ? '' : m.status === 'failed' ? ` · Not sent${m.error ? `: ${m.error.slice(0, 120)}` : ''}` : m.status === 'sending' ? ' · Sending…' : ' · Sent'
        return (
          <div key={m.id} style={{ display: 'contents' }}>
            {newDay && <div style={{ alignSelf: 'center', fontSize: 11.5, color: 'var(--ink-3)', margin: '8px 0' }}>{fmtDate(when(m), 'weekdayYear')}</div>}
            <div style={{
              alignSelf: incoming ? 'flex-start' : 'flex-end', maxWidth: 'min(75%, 520px)', padding: '8px 12px', borderRadius: 14, fontSize: 14, lineHeight: 1.5,
              background: incoming ? 'var(--rule)' : `${PINK}1f`, borderBottomLeftRadius: incoming ? 4 : 14, borderBottomRightRadius: incoming ? 14 : 4,
              outline: fresh.has(m.id) ? `2px solid ${PINK}80` : undefined, color: 'var(--ink)',
            }}>
              {m.deleted ? <span style={{ color: 'var(--ink-3)', fontStyle: 'italic' }}>Unsent by them</span>
                : m.body ? <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.body}</span> : null}
              {!m.deleted && m.attachments?.map((a, j) => (
                a.url
                  ? <a key={j} href={a.url} target="_blank" rel="noreferrer noopener" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: m.body ? 6 : 0, fontSize: 13, color: 'var(--ink)' }}>
                      <Icon name="file" size={14} />{attachmentWord(a.type)}
                    </a>
                  : <span key={j} style={{ fontSize: 13, color: 'var(--ink-3)' }}>{attachmentWord(a.type)}</span>
              ))}
              {!m.deleted && !m.body && !m.attachments?.length && <span style={{ color: 'var(--ink-3)', fontStyle: 'italic' }}>Message</span>}
              <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 2, textAlign: 'right' }}>
                {!incoming && <span style={{ marginRight: 6, fontWeight: 600, color: PINK }}>{SENT_BY[m.source] ?? 'Team'}</span>}
                {fmtDate(when(m), 'time')}{status}{fresh.has(m.id) && <b style={{ color: PINK }}> · New</b>}
              </div>
            </div>
          </div>
        )
      })}
    </>
  )
}

function attachmentWord(type: string): string {
  const t = type.toLowerCase()
  if (t === 'image') return 'Photo'
  if (t === 'video') return 'Video'
  if (t === 'audio') return 'Voice note'
  if (t === 'share' || t === 'ig_reel' || t === 'reel') return 'Shared post'
  if (t === 'story_mention') return 'Mentioned us in a story'
  return 'Attachment'
}

export function InstagramComposer({ to, name, canSend, window: win, onSent }: { to: string; name: string; canSend: boolean; window: Window; onSent: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [ref, setRef] = useState(() => crypto.randomUUID())
  const ready = canSend && win.open && text.trim().length > 0

  const send = async () => {
    if (!ready || busy) return
    setBusy(true); setNote(null)
    try {
      const res = await fetch('/api/admin/inbox/instagram', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, text, client_ref: ref }),
      })
      const r = await res.json().catch(() => ({}))
      if (!res.ok) { setNote({ ok: false, text: r.error ?? `Not sent (${res.status}).` }); return }
      setNote({ ok: true, text: r.duplicate ? 'Already sent.' : 'Sent.' })
      setText(''); setRef(crypto.randomUUID())
      onSent()
    } catch {
      setNote({ ok: false, text: 'Could not reach the portal. Not sent.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ borderTop: '1px solid var(--rule)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={2} maxLength={1000} placeholder={`Message ${name} on Instagram…`} aria-label="Instagram reply"
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }} disabled={!canSend || !win.open}
          style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--rule)', background: 'var(--bg, var(--surface))', color: 'var(--ink)', fontSize: 13.5, resize: 'vertical', minHeight: 44 }} />
        <button onClick={send} disabled={busy || !ready}
          style={{ padding: '8px 16px', borderRadius: 999, border: 0, fontSize: 13.5, fontWeight: 600, cursor: busy || !ready ? 'default' : 'pointer',
            background: busy || !ready ? 'var(--rule)' : PINK, color: busy || !ready ? 'var(--ink-3)' : '#fff' }}>
          {busy ? 'Sending…' : 'Send'}
        </button>
      </div>
      <span style={{ fontSize: 11.5, color: note ? (note.ok ? '#15803d' : 'var(--rv-bad, #b91c1c)') : 'var(--ink-4, var(--ink-3))' }}>
        {note ? note.text
          : !canSend ? 'Replies from here aren’t switched on yet (Instagram isn’t connected). Answer in the Instagram app meanwhile.'
          : win.open ? `Sends from Protopia’s Instagram. ${fmtLeft(win.msLeft)} left to reply.`
          : 'More than 24 hours since their last message: Instagram only allows a reply after they write again.'}
      </span>
    </div>
  )
}
