'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/core/components/v4'
import { ComboBox } from '@/core/components/v4/ComboBox'
import BirthdayInput from '@/modules/birthdays/BirthdayInput'
import { DIETS, toggleDietWord, readDietAnswer, writeDietAnswer, dietReady, KIND_LABEL, LEADS, PLACEHOLDER, type GapKind, type Person } from './store'

export async function gapCall(body: Record<string, unknown>): Promise<{ error?: string; status?: string; made?: string; label?: string }> {
  const res = await fetch('/api/data-gaps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  if (!res) return { error: 'No connection. Try again.' }
  const data = await res.json().catch(() => ({})) as { error?: string; status?: string; made?: string; label?: string }
  return res.ok ? data : { error: data.error ?? 'Something went wrong.' }
}

/** Answers that need no typing. Those about money only say yes or no to the amount in the question */
const QUICK: Partial<Record<GapKind, { text: string; label: string }[]>> = {
  stay_price_check: [{ text: 'yes', label: 'Yes, that’s agreed' }],
  stay_price: [{ text: 'nothing', label: 'They don’t pay' }],
  stay_paid: [{ text: 'yes', label: 'Yes, it arrived' }, { text: 'no', label: 'Not yet' }],
  leaving: [{ text: 'no end date', label: 'No end date' }],
  birthday: [{ text: 'rather not say', label: 'Rather not say' }],
  project_place: [{ text: 'now', label: 'With what we do now' }, { text: 'next', label: 'With what’s next' }, { text: 'not part of the order', label: 'Not part of the order' }],
}

/** The field for one kind of fact: a list, a day, a person or a box to type in */
/** `more`: a diet answer can also say Other and allergies. Only where the answer fills a gap, because only that path saves them */
export function ValueInput({ kind, value, onChange, label, people, disabled, more }: { kind: GapKind; value: string; onChange: (v: string) => void; label: string; people?: Person[]; disabled?: boolean; more?: boolean }) {
  if (kind === 'diet') {
    const a = readDietAnswer(value)
    const on = a.words ? a.words.split(' and ') : []
    const set = (x: Partial<typeof a>) => onChange(writeDietAnswer({ ...a, ...x }))
    return (
      <div className="gap-diet">
        <div className="gap-diets" role="group" aria-label={label}>
          {DIETS.map(d => <button key={d.value} type="button" aria-pressed={on.includes(d.value)} disabled={disabled}
            onClick={() => set({ words: toggleDietWord(a.words, d.value) })}>{d.label}</button>)}
          {more && <button type="button" aria-pressed={a.other !== null} disabled={disabled}
            onClick={() => set(a.other === null ? { other: '', words: a.words === 'everything' ? '' : a.words } : { other: null })}>Other</button>}
        </div>
        {more && a.other !== null && <input aria-label="What else they don’t eat" value={a.other} disabled={disabled} maxLength={200}
          placeholder="For example: no cilantro" onChange={e => set({ other: e.target.value })} />}
        {more && <input aria-label="Allergies" value={a.allergies} disabled={disabled} maxLength={500}
          placeholder="Allergies, if any (for example: peanuts)" onChange={e => set({ allergies: e.target.value })} />}
      </div>
    )
  }
  if (kind === 'birthday') return <BirthdayInput value={value} onChange={onChange} label={label} disabled={disabled} />
  if (LEADS.includes(kind) && people?.length) return (
    <ComboBox className="gap-who" options={people.map(p => ({ value: p.id, label: p.name }))} value={value} onChange={onChange} label="Choose a person" searchLabel="Search people" disabled={disabled} />
  )
  if (kind === 'other') return <textarea aria-label={label} value={value} disabled={disabled} rows={2} maxLength={1000} placeholder={PLACEHOLDER.other} onChange={e => onChange(e.target.value)} />
  return <input aria-label={label} value={value} disabled={disabled} placeholder={PLACEHOLDER[kind]} onChange={e => onChange(e.target.value)}
    type={kind === 'leaving' ? 'date' : kind === 'email' ? 'email' : kind === 'phone' ? 'tel' : 'text'} inputMode={kind === 'event_people' ? 'numeric' : undefined} />
}

/** One missing fact and its field: type, choose or tap, and it's saved where it belongs. `change`: it was saved, and this replaces it */
export default function AnswerField({ id, kind, label, people, initial = '', change, onSaved, onCancel }: {
  id: string; kind: GapKind; label: string; people?: Person[]
  /** An answer that came in but couldn't be read, or the one to replace */
  initial?: string; change?: boolean; /** `status`: 'skipped' when the answer was that there is none, or that they'd rather not say */ onSaved?: (status?: string) => void; onCancel?: () => void
}) {
  const router = useRouter()
  // A choice or a day can't start from free words
  const [text, setText] = useState(kind === 'diet' || kind === 'leaving' || LEADS.includes(kind) ? '' : initial)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)

  async function save(value: string) {
    if (!value.trim() || busy) return
    setBusy(true); setNote(null)
    const r = await gapCall({ action: change ? 'change' : 'answer', id, text: value })
    setBusy(false)
    if (r.error) return setNote({ text: r.error, bad: true })
    if (r.status === 'check') setNote({ text: `I couldn’t read that as ${KIND_LABEL[kind].replace(/\?$/, '').toLowerCase()}. Try it another way.`, bad: true })
    else if (r.status === 'open') { setText(''); setNote({ text: 'Noted. It stays here, and we’ll ask again later.', bad: false }) }
    else onSaved?.(r.status)
    router.refresh()
  }

  const quick = QUICK[kind]?.map(q => <Button key={q.text} size="sm" variant="secondary" disabled={busy} onClick={() => save(q.text)}>{q.label}</Button>)
  return (
    <form className="gap-answer" onSubmit={e => { e.preventDefault(); save(text) }}>
      {kind !== 'birthday' && quick}
      <ValueInput kind={kind} value={text} onChange={setText} label={label} people={people} disabled={busy} more />
      <Button size="sm" type="submit" disabled={busy || !text.trim() || (kind === 'diet' && !dietReady(readDietAnswer(text)))}>Save</Button>
      {kind === 'birthday' && quick}
      {onCancel && <Button size="sm" variant="quiet" disabled={busy} onClick={onCancel}>Cancel</Button>}
      {note && <small role={note.bad ? 'alert' : 'status'} className={note.bad ? undefined : 'gap-ok'}>{note.text}</small>}
    </form>
  )
}
