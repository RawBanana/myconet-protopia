'use client'

import { useCallback, useEffect, useState } from 'react'
import { fmtDate } from '@/core/lib/format'
import { chatDb } from '@/modules/chat/live'
import FileView from '@/modules/chat/FileView'
import type { ChatItem, Message, Why } from '@/modules/chat/lib'
import { SOURCE_COLOR } from './SourceIcon'

/**
 * A message from the community chat in Admin › Inbox: what was said around it, and an answer that goes in the topic under
 * the admin's own name, where everyone in it reads it. Someone else's answer, or Done, takes it off "Waiting on us".
 */

const COLOR = SOURCE_COLOR.chat
export const WHY: Record<Why, string> = { question: 'Question', problem: 'Problem', request: 'Request' }

export function chatState(c: ChatItem): string {
  if (c.state === 'done') return c.by ? `Done, by ${c.by}` : 'Done'
  if (c.state === 'answered') return c.by ? `Answered by ${c.by}` : 'Looks answered in the chat'
  return c.why === 'question' ? 'Nobody has answered yet' : 'Waits for someone'
}

export default function ChatItemView({ c, onChange }: { c: ChatItem; onChange: () => Promise<void> }) {
  const [around, setAround] = useState<Message[] | null>(null)
  const [text, setText] = useState('')
  const [ref, setRef] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data, error: e } = await chatDb().rpc('chat_inbox_around', { p_id: c.id })
    if (e) setError(e.message); else setAround(data as Message[])
  }, [c.id])
  // Again when someone answered it
  useEffect(() => { void Promise.resolve().then(load) }, [load, c.state])

  const send = async () => {
    if (busy || !text.trim()) return
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/chat/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: c.topic, body: text, ref, reply: c.id, mentions: [] }),
      })
      const r = await res.json().catch(() => ({})) as { error?: string }
      if (!res.ok) { setError(r.error ?? `Not sent (${res.status}).`); return }
      setText(''); setRef(crypto.randomUUID())
      await Promise.all([load(), onChange()])
    } catch { setError('Could not reach the portal. Not sent.') } finally { setBusy(false) }
  }
  const mark = async (done: boolean) => {
    setBusy(true); setError('')
    const { error: e } = await chatDb().rpc('chat_inbox_done', { p_id: c.id, p_done: done })
    if (e) setError(e.message); else await onChange()
    setBusy(false)
  }
  const pill = { display: 'inline-flex', alignItems: 'center', minHeight: 36, padding: '0 14px', borderRadius: 999, fontSize: 13.5, fontWeight: 600, cursor: 'pointer', textDecoration: 'none', border: '1px solid var(--rule)', background: 'transparent', color: 'var(--ink)' } as const
  const ready = !busy && text.trim().length > 0

  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 16px', borderBottom: '1px solid var(--rule)' }}>
        <span role="status" style={{ fontSize: 13, fontWeight: 600, color: c.state === 'open' ? '#b45309' : 'var(--ink-3)', marginRight: 'auto' }}>{WHY[c.why]} · {chatState(c)}</span>
        <a href={`/chat?t=${c.slug}`} style={pill}>Open {c.topicName}</a>
        <button onClick={() => void mark(c.state === 'open')} disabled={busy} style={pill}>{c.state === 'open' ? 'Done' : 'Still waiting'}</button>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 8px', display: 'flex', flexDirection: 'column', gap: 8 }} aria-live="polite">
        {!around && !error && <p style={{ margin: 'auto', fontSize: 13, color: 'var(--ink-3)' }}>Loading…</p>}
        {around?.length === 0 && <p style={{ margin: 'auto', fontSize: 13, color: 'var(--ink-3)' }}>This message was removed.</p>}
        {around?.map((m, i) => {
          const it = m.id === c.id
          const newDay = i === 0 || new Date(around[i - 1].at).toDateString() !== new Date(m.at).toDateString()
          return (
            <div key={m.id} style={{ display: 'contents' }}>
              {newDay && <div style={{ alignSelf: 'center', fontSize: 11.5, color: 'var(--ink-3)', margin: '4px 0' }}>{fmtDate(m.at, 'weekdayYear')}</div>}
              <div aria-current={it || undefined} style={{ alignSelf: 'flex-start', maxWidth: 'min(85%, 560px)', padding: '8px 12px', borderRadius: 14, borderBottomLeftRadius: 4, fontSize: 14, lineHeight: 1.5, color: 'var(--ink)',
                background: it ? `${COLOR}1f` : 'var(--rule)', outline: it ? `2px solid ${COLOR}80` : undefined }}>
                <b translate="no" style={{ fontSize: 12.5 }}>{m.name}</b>
                {m.reply && !it && <div style={{ fontSize: 12, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical' }}><span>To {m.reply.name}</span> · {m.reply.removed ? <span>Message removed</span> : <span translate="no">{m.reply.body}</span>}</div>}
                <FileView m={m} />
                <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.body ? <span translate="no">{m.body}</span> : m.gif ? 'Sent a GIF' : null}</div>
                <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 2, textAlign: 'right' }}>{fmtDate(m.at, 'time')}</div>
              </div>
            </div>
          )
        })}
      </div>
      <div style={{ borderTop: '1px solid var(--rule)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <textarea value={text} onChange={e => setText(e.target.value)} rows={2} maxLength={4000} placeholder={`Answer ${c.name.split(' ')[0]} in ${c.topicName}…`} aria-label={`Answer in ${c.topicName}`}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }}
            style={{ flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--rule)', background: 'var(--bg, var(--surface))', color: 'var(--ink)', fontSize: 13.5, resize: 'vertical', minHeight: 44 }} />
          <button onClick={() => void send()} disabled={!ready}
            style={{ padding: '8px 16px', minHeight: 44, borderRadius: 999, border: 0, fontSize: 13.5, fontWeight: 600, cursor: ready ? 'pointer' : 'default', background: ready ? COLOR : 'var(--rule)', color: ready ? '#fff' : 'var(--ink-3)' }}>
            {busy ? 'Sending…' : 'Send'}
          </button>
        </div>
        <span role={error ? 'alert' : undefined} style={{ fontSize: 11.5, color: error ? 'var(--rv-bad, #b91c1c)' : 'var(--ink-3)' }}>
          {error || `Goes in the chat under your own name. Everyone in ${c.topicName} sees it.`}
        </span>
      </div>
    </>
  )
}
