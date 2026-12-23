'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/core/components/v4'
import { DIETS, KIND_LABEL, PLACEHOLDER, type GapKind } from './store'

export async function gapCall(body: Record<string, unknown>): Promise<{ error?: string; status?: string }> {
  const res = await fetch('/api/data-gaps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  if (!res) return { error: 'No connection. Try again.' }
  const data = await res.json().catch(() => ({})) as { error?: string; status?: string }
  return res.ok ? data : { error: data.error ?? 'Something went wrong.' }
}

/** One missing fact and its field: type or choose, and it's saved where it belongs */
export default function AnswerField({ id, kind, label, onSaved }: { id: string; kind: GapKind; label: string; onSaved?: () => void }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  async function save(value: string) {
    if (!value.trim() || busy) return
    setBusy(true); setNote('')
    const r = await gapCall({ action: 'answer', id, text: value })
    setBusy(false)
    if (r.error) return setNote(r.error)
    if (r.status === 'check') setNote(`I couldn’t read that as ${KIND_LABEL[kind].toLowerCase()}. Try it another way.`)
    else onSaved?.()
    router.refresh()
  }

  return (
    <form className="gap-answer" onSubmit={e => { e.preventDefault(); save(text) }}>
      {kind === 'diet'
        ? <select aria-label={label} value={text} disabled={busy} onChange={e => setText(e.target.value)}>
            <option value="">Choose…</option>
            {DIETS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
        : <input aria-label={label} value={text} disabled={busy} placeholder={PLACEHOLDER[kind]} onChange={e => setText(e.target.value)}
            type={kind === 'leaving' ? 'date' : kind === 'email' ? 'email' : kind === 'phone' ? 'tel' : 'text'} inputMode={kind === 'event_people' ? 'numeric' : undefined} />}
      <Button size="sm" type="submit" disabled={busy || !text.trim()}>Save</Button>
      {note && <small role="alert">{note}</small>}
    </form>
  )
}
