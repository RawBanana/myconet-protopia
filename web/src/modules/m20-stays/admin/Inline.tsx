'use client'

/**
 * One line of the side panel you change where it stands (Roux, 21 Dec 2026: "click on any of these items on the
 * right-hand side and … change them inline with a drop-down or free text"). Text, a number or a day: click it, type,
 * and it saves on Enter or when you leave the box (a long text: when you leave it, or Ctrl/Cmd + Enter); Escape puts it
 * back. A list saves as soon as you pick. What was there can be put back with Undo for a few seconds. `save` answers with
 * what went wrong, or null once the panel shows the new value.
 */
import { useEffect, useRef, useState } from 'react'

export interface Option { value: string; label: string; group?: string; off?: boolean }
export type Save = (value: string) => Promise<string | null>

const UNDO_MS = 10000

export function Inline({ label, value, show, kind = 'text', options = [], placeholder = 'Add', can, save, after, hint, max, undo = true }: {
  label: string; value: string
  /** The value in words, when it isn't the value itself ("$600", "5 Dec 2026") */
  show?: React.ReactNode
  kind?: 'text' | 'long' | 'number' | 'date' | 'email' | 'tel' | 'select'
  options?: Option[]; placeholder?: string
  /** Who can't change it reads it */
  can: boolean
  save: Save
  /** Beside the value: a link that opens it (WhatsApp, email) */
  after?: React.ReactNode
  hint?: React.ReactNode; max?: number
  /** false: this change can't simply be put back (a status) */
  undo?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [was, setWas] = useState<string | null>(null)
  // Enter saves and then the box loses focus, which would save a second time
  const saving = useRef(false)
  useEffect(() => {
    if (was === null) return
    const t = setTimeout(() => setWas(null), UNDO_MS)
    return () => clearTimeout(t)
  }, [was])

  async function commit(next: string, undoing = false) {
    if (saving.current) return
    if (next === value || next === value.trim()) { setDraft(null); setError(''); return }
    saving.current = true
    setBusy(true); setError(''); setWas(null); setDraft(next)
    const before = value
    let wrong: string | null
    try { wrong = await save(next) } catch (e) { wrong = e instanceof Error ? e.message : String(e) }
    saving.current = false
    setBusy(false)
    if (wrong !== null) {
      setError(wrong)
      if (kind === 'select' || undoing) setDraft(null)
      return
    }
    setDraft(null)
    if (undo && !undoing) setWas(before)
  }
  const cancel = () => { setDraft(null); setError('') }
  const keys = (e: React.KeyboardEvent) => {
    // Escape leaves the box, not the whole panel
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel() }
    if (e.key === 'Enter' && (kind !== 'long' || e.metaKey || e.ctrlKey)) { e.preventDefault(); void commit((draft ?? '').trim()) }
  }
  const words = kind === 'select' ? options.find(o => o.value === value)?.label ?? value : value
  const read = show ?? (words || null)

  let field: React.ReactNode
  if (!can) field = read ?? <span className="sty-quiet">–</span>
  else if (kind === 'select') {
    const groups = [...new Set(options.map(o => o.group ?? ''))]
    const list = (g: string) => options.filter(o => (o.group ?? '') === g).map(o => <option key={o.value} value={o.value} disabled={o.off}>{o.label}</option>)
    field = (
      <select className="in-select" aria-label={label} value={draft ?? value} disabled={busy} onChange={e => void commit(e.target.value)}>
        {groups.map(g => (g ? <optgroup key={g} label={g}>{list(g)}</optgroup> : list(g)))}
      </select>
    )
  } else if (draft === null) {
    field = <button type="button" className={`in-v no-min-height${read ? '' : ' in-v--empty'}`} title={`Change: ${label}`} onClick={() => { setWas(null); setDraft(value) }}>{read ?? placeholder}</button>
  } else {
    const common = {
      className: 'v4-input in-box', 'aria-label': label, value: draft, disabled: busy, autoFocus: true, maxLength: max,
      onKeyDown: keys, onBlur: () => void commit(draft.trim()),
    }
    field = kind === 'long'
      ? <textarea {...common} rows={3} onChange={e => setDraft(e.target.value)} />
      : <input {...common} type={kind === 'number' ? 'text' : kind} inputMode={kind === 'number' ? 'decimal' : undefined} placeholder={placeholder} onChange={e => setDraft(e.target.value)} />
  }
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <span className="in-line">{field}{after}</span>
        {busy && <small className="in-note" role="status">Saving…</small>}
        {!busy && was !== null && <small className="in-note in-note--ok" role="status">Saved · <button type="button" className="no-min-height" onClick={() => void commit(was, true)}>Undo</button></small>}
        {error && <small className="in-note in-note--bad" role="alert">{error}</small>}
        {hint && <small className="in-note">{hint}</small>}
      </dd>
    </>
  )
}
