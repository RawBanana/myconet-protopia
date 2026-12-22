'use client'

import { useState } from 'react'
import { Icon } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import type { EmailMessage } from './email'
import { baseSubject, bodyOf, splitQuoted } from './email-parse'

/**
 * One email conversation in Admin › Inbox: every email with one address, oldest at the top, each as a card with its
 * subject, what's new in it (the quoted earlier messages fold away), its files, and whether a reply went out. The
 * HTML of an email is never rendered: it's shown as text, so nothing in it runs or loads.
 */

const when = (m: EmailMessage) => m.sent_at ?? m.created_at

export function EmailMessages({ messages, fresh }: { messages: EmailMessage[]; fresh: Set<string> }) {
  return (
    <>
      {messages.map((m, i) => {
        const prev = messages[i - 1]
        const newDay = !prev || new Date(when(prev)).toDateString() !== new Date(when(m)).toDateString()
        return (
          <div key={m.id} style={{ display: 'contents' }}>
            {newDay && <div style={{ alignSelf: 'center', fontSize: 11.5, color: 'var(--ink-3)', margin: '8px 0' }}>{fmtDate(when(m), 'weekdayYear')}</div>}
            <EmailCard m={m} isNew={fresh.has(m.id)} showSubject={!prev || baseSubject(prev.subject) !== baseSubject(m.subject)} />
          </div>
        )
      })}
    </>
  )
}

function EmailCard({ m, isNew, showSubject }: { m: EmailMessage; isNew: boolean; showSubject: boolean }) {
  const incoming = m.direction === 'inbound'
  const { main, quoted } = splitQuoted(bodyOf(m))
  const [open, setOpen] = useState(false)
  const suspicious = incoming && m.authentication && [m.authentication.spf, m.authentication.dkim, m.authentication.dmarc].includes('fail')
  const status = incoming ? '' : m.status === 'failed' ? ` · Not sent${m.error ? `: ${m.error.slice(0, 120)}` : ''}` : m.status === 'sending' ? ' · Sending…' : ' · Sent'
  return (
    <div style={{ alignSelf: incoming ? 'flex-start' : 'flex-end', width: 'min(85%, 620px)' }}>
      <div style={{
        padding: '10px 14px', borderRadius: 12, fontSize: 14, lineHeight: 1.55, color: 'var(--ink)',
        background: incoming ? 'var(--rule)' : '#2563eb1a', outline: isNew ? '2px solid #2563eb80' : undefined,
      }}>
        {showSubject && m.subject && <div style={{ fontWeight: 650, marginBottom: 4 }}>{m.subject}</div>}
        {suspicious && (
          <div style={{ fontSize: 12, color: 'var(--rv-bad, #b91c1c)', marginBottom: 4 }}>
            This email didn’t pass the sender checks (SPF, DKIM or DMARC): it may not really be from {m.contact_email}.
          </div>
        )}
        <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{main || <i style={{ color: 'var(--ink-3)' }}>No text</i>}</div>
        {quoted && (
          <>
            <button onClick={() => setOpen(o => !o)} aria-expanded={open}
              style={{ marginTop: 4, border: 0, background: 'none', padding: 0, fontSize: 12, color: 'var(--ink-3)', textDecoration: 'underline', cursor: 'pointer' }}>
              {open ? 'Hide earlier messages' : 'Show earlier messages'}
            </button>
            {open && <div style={{ marginTop: 6, paddingLeft: 10, borderLeft: '2px solid var(--rule)', color: 'var(--ink-3)', fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{quoted}</div>}
          </>
        )}
        {m.attachments.length > 0 && (
          <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {m.attachments.map(a => (
              <a key={a.id} href={`/api/admin/inbox/email/attachment?m=${m.id}&a=${encodeURIComponent(a.id)}`} target="_blank" rel="noreferrer"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12.5, color: 'var(--ink)', border: '1px solid var(--rule)', borderRadius: 999, padding: '2px 10px', textDecoration: 'none', background: 'var(--surface)' }}>
                <Icon name="file" size={13} /> {a.filename || 'file'}{a.size ? ` · ${Math.max(1, Math.round(a.size / 1024))} KB` : ''}
              </a>
            ))}
          </div>
        )}
        <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 4, textAlign: 'right' }}>
          {!incoming && <span style={{ marginRight: 6, padding: '0 6px', borderRadius: 999, fontWeight: 600, border: '1px solid #2563eb66', color: '#2563eb' }}>{m.source === 'ai' ? 'AI' : 'Team · portal'}</span>}
          {incoming && m.cc.length > 0 && `Cc ${m.cc.join(', ')} · `}
          {fmtDate(when(m), 'time')}{status}{isNew && <b style={{ color: '#2563eb' }}> · New</b>}
        </div>
      </div>
    </div>
  )
}

/**
 * The reply box under an email conversation: a real email from the community's address. It answers the newest
 * email in the thread (Re: subject, quoted below); with nothing to answer yet (writing first, from a booking) it asks
 * for a subject. POST /api/admin/inbox/email sends it.
 */
export function EmailComposer({ to, name, mailbox, canSend, hasThread, suggestedSubject, onSent }: {
  to: string; name: string; mailbox: string; canSend: boolean; hasThread: boolean; suggestedSubject: string; onSent: () => void
}) {
  const [text, setText] = useState('')
  const [subject, setSubject] = useState(suggestedSubject)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [ref, setRef] = useState(() => crypto.randomUUID())

  const field = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--rule)', background: 'var(--bg, var(--surface))', color: 'var(--ink)', fontSize: 13.5 } as const
  const ready = canSend && text.trim() && (hasThread || subject.trim())

  const send = async () => {
    if (!ready) return
    if (!confirm(`Send this as a real email from ${mailbox} to ${name}?`)) return
    setBusy(true); setNote(null)
    try {
      const res = await fetch('/api/admin/inbox/email', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, text, client_ref: ref, ...(hasThread ? {} : { subject }) }),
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
      {!hasThread && <input value={subject} onChange={e => setSubject(e.target.value)} maxLength={300} placeholder="Subject" aria-label="Subject" style={field} />}
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={50000} placeholder={`Email ${name}…`} aria-label="Email reply"
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send() }} disabled={!canSend}
          style={{ ...field, resize: 'vertical', minHeight: 60, flex: 1 }} />
        <button onClick={send} disabled={busy || !ready}
          style={{ padding: '8px 16px', borderRadius: 999, border: 0, fontSize: 13.5, fontWeight: 600, cursor: busy || !ready ? 'default' : 'pointer',
            background: busy || !ready ? 'var(--rule)' : '#2563eb', color: busy || !ready ? 'var(--ink-3)' : '#fff' }}>
          {busy ? 'Sending…' : 'Send'}
        </button>
      </div>
      <span style={{ fontSize: 11.5, color: note ? (note.ok ? '#15803d' : 'var(--rv-bad, #b91c1c)') : 'var(--ink-4, var(--ink-3))' }}>
        {note ? note.text : canSend
          ? `Sends a real email from ${mailbox}${hasThread ? ', as a reply in this thread' : ''}. It also shows in Gmail’s Sent folder.`
          : 'Replies aren’t switched on yet (the INBOX_SMTP_PASSWORD secret). You can read emails here meanwhile.'}
      </span>
    </div>
  )
}
