'use client'

import { useState } from 'react'
import { btn, bad, field, h2, hint, label, p, row } from './styles'

/** "Try a question": what someone would be answered on WhatsApp. Nothing is sent or changed. */
interface Tried { reply: string; failed: boolean; pass_on: boolean; steps: string[] }

export default function TryHub({ people }: { people: { id: string; name: string }[] }) {
  const [who, setWho] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [out, setOut] = useState<Tried | null>(null)

  const go = async () => {
    setBusy(true); setError(''); setOut(null)
    const res = await fetch('/api/admin/whatsapp/hub/try', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: who, text }) }).catch(() => null)
    const body = res ? await res.json().catch(() => ({})) : {}
    setBusy(false)
    if (res?.ok) setOut(body as Tried); else setError((body as { error?: string }).error ?? 'Something went wrong. Try again.')
  }

  return (<>
    <h3 style={{ ...h2, fontSize: 14, marginTop: 16 }}>Try a question</h3>
    <p style={hint}>See what someone would be answered. Nothing is sent and nothing changes.</p>
    <label style={label} htmlFor="hub-try-who">As</label>
    <select id="hub-try-who" style={{ ...field, width: '100%', maxWidth: 320 }} value={who} onChange={e => setWho(e.target.value)}>
      <option value="">Choose a person</option>
      {people.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
    </select>
    <label style={label} htmlFor="hub-try-text">Message</label>
    <textarea id="hub-try-text" style={{ ...field, width: '100%', minHeight: 60, resize: 'vertical' }} maxLength={2000} value={text} placeholder="Who is cooking tonight?" onChange={e => setText(e.target.value)} />
    <div style={{ marginTop: 8 }}><button style={btn(true)} disabled={busy || !who || !text.trim()} onClick={() => void go()}>{busy ? 'Thinking…' : 'Try'}</button></div>
    {error && <p role="alert" style={{ ...bad, marginTop: 8 }}>{error}</p>}
    {out && (
      <div style={{ ...row, marginTop: 10 }} aria-live="polite">
        <p style={{ ...p, margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{out.pass_on ? 'This goes to the assistant for guests, or to a person on the team.' : out.reply}</p>
        {out.steps.length > 0 && <p style={{ ...hint, margin: '8px 0 0', overflowWrap: 'anywhere' }}>Looked at: {[...new Set(out.steps)].join(' · ')}</p>}
      </div>
    )}
  </>)
}
