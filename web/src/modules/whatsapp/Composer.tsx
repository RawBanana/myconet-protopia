'use client'

import { useEffect, useState } from 'react'
import { fillTemplate, fmtLeft, type Window } from './rules'
import { useTemplates } from './templates-client'

/**
 * The reply box under a conversation. Inside WhatsApp's 24-hour window: a free-form message. Outside it: an approved
 * template, with its values. Either way it's a real WhatsApp message from the business number, queued by
 * POST /api/admin/whatsapp/send (which checks the window again itself); the community's Lovable site sends it.
 */
export default function Composer({ phone, name, window: w, onSent }: { phone: string; name: string; window: Window; onSent: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  // Outside the window only a template; inside it, a message unless they chose a template
  const [wantTemplate, setWantTemplate] = useState(false)
  const mode: 'text' | 'template' = w.open && !wantTemplate ? 'text' : 'template'
  const [choice, setChoice] = useState('')
  const [values, setValues] = useState<string[]>([])
  // One reference per message being written: a retry of the same message is never sent twice
  const [ref, setRef] = useState(() => crypto.randomUUID())
  const t = useTemplates()

  useEffect(() => { if (mode === 'template') t.ask() }, [mode, t])

  const template = t.templates.find(x => `${x.name}|${x.language}` === choice)
  const preview = template ? fillTemplate(template.body, values) : ''

  const send = async () => {
    const body = mode === 'text'
      ? { phone, client_ref: ref, text }
      : template ? { phone, client_ref: ref, template: { name: template.name, language: template.language, params: values.slice(0, template.params) } } : null
    if (!body) return
    if (!confirm(`Send this as a real WhatsApp message to ${name}?`)) return
    setBusy(true); setNote(null)
    try {
      const res = await fetch('/api/admin/whatsapp/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const r = await res.json().catch(() => ({}))
      if (!res.ok) { setNote({ ok: false, text: r.error ?? `Not sent (${res.status}).` }); return }
      setNote({ ok: true, text: 'Queued: the website sends it in a moment.' })
      setText(''); setValues([]); setRef(crypto.randomUUID())
      onSent()
    } catch {
      setNote({ ok: false, text: 'Could not reach the portal. Not sent.' })
    } finally {
      setBusy(false)
    }
  }

  const field = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--rule)', background: 'var(--bg, var(--surface))', color: 'var(--ink)', fontSize: 13.5 } as const

  return (
    <div style={{ borderTop: '1px solid var(--rule)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: 'var(--ink-3)' }}>
        <span aria-hidden style={{ width: 7, height: 7, borderRadius: 999, background: w.open ? '#16a34a' : '#d97706' }} />
        {w.open ? <>Free reply open · {fmtLeft(w.msLeft)} left</> : <>24-hour window closed: only an approved template</>}
        {w.open && (
          <button onClick={() => setWantTemplate(x => !x)} style={{ marginLeft: 'auto', border: 0, background: 'none', color: 'var(--ink-3)', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>
            {mode === 'text' ? 'Use a template' : 'Write a message'}
          </button>
        )}
      </div>

      {mode === 'text' ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <textarea value={text} onChange={e => setText(e.target.value)} rows={2} maxLength={4096} placeholder={`Message ${name}…`} aria-label="Reply"
            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send() }}
            style={{ ...field, resize: 'vertical', minHeight: 40, flex: 1 }} />
          <button onClick={send} disabled={busy || !text.trim()} style={sendBtn(busy || !text.trim())}>{busy ? 'Sending…' : 'Send'}</button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {t.error ? (
            <span style={{ fontSize: 12.5, color: t.error.startsWith('Template list not available') ? 'var(--ink-3)' : 'var(--rv-bad, #b91c1c)' }}>{t.error} <button onClick={t.retry} style={{ border: 0, background: 'none', textDecoration: 'underline', cursor: 'pointer', color: 'inherit', fontSize: 12.5 }}>Try again</button></span>
          ) : (
            <select value={choice} onChange={e => { setChoice(e.target.value); setValues([]) }} aria-label="Template" style={field} disabled={t.loading}>
              <option value="">{t.loading ? 'Loading templates…' : t.templates.length ? 'Choose an approved template…' : 'No approved templates'}</option>
              {t.templates.map(x => <option key={`${x.name}|${x.language}`} value={`${x.name}|${x.language}`}>{x.name} · {x.language} · {x.category.toLowerCase()}</option>)}
            </select>
          )}
          {template && Array.from({ length: template.params }, (_, i) => (
            <input key={i} value={values[i] ?? ''} onChange={e => setValues(v => { const n = [...v]; n[i] = e.target.value; return n })} placeholder={`Value for {{${i + 1}}}`} style={field} />
          ))}
          {template && <div style={{ fontSize: 13, whiteSpace: 'pre-wrap', background: 'var(--rule)', borderRadius: 8, padding: '8px 10px' }}>{preview}</div>}
          <button onClick={send} disabled={busy || !template || values.slice(0, template.params).filter(Boolean).length < template.params}
            style={{ ...sendBtn(busy || !template), alignSelf: 'flex-end' }}>{busy ? 'Sending…' : 'Send template'}</button>
        </div>
      )}
      <span style={{ fontSize: 11.5, color: note ? (note.ok ? '#15803d' : 'var(--rv-bad, #b91c1c)') : 'var(--ink-4, var(--ink-3))' }}>
        {note ? note.text : 'Sends a real WhatsApp message from the community’s number.'}
      </span>
    </div>
  )
}

const sendBtn = (off: boolean) => ({
  padding: '8px 16px', borderRadius: 999, border: 0, fontSize: 13.5, fontWeight: 600, cursor: off ? 'default' : 'pointer',
  background: off ? 'var(--rule)' : '#16a34a', color: off ? 'var(--ink-3)' : '#fff',
}) as const
