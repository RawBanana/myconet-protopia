'use client'

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { PRIORITIES } from './Priority'
import type { TaskPerson } from './TaskModal'

/** What the pickers on a card can change */
export interface CardChange { status?: string; priority?: string; person?: string | null; due?: string | null }

/**
 * A card's status, person, date and priority, changed on the card itself (Roux, 25 Dec 2026: everything editable in place on a
 * phone). For touch screens, where a card can't be dragged; with a mouse the card stays as it was. They sit beside the
 * card's link, not inside it, so a tap here never opens the task.
 */
export function CardControls({ title, status, statuses, person, personName, people, due, late, priority, onChange }: {
  title: string
  status: string
  statuses: { key: string; label: string }[]
  person: string | null
  /** Someone with no account: only a name */
  personName?: string | null
  people: TaskPerson[]
  due: string | null
  late?: boolean
  /** Left out for a task with subtasks, which has none */
  priority?: string
  onChange: (c: CardChange) => void
}) {
  return (
    <div className="ops7-ctl">
      <select className="ops7-pill" value={status} aria-label={`Status of ${title}`} onChange={e => onChange({ status: e.target.value })}>
        {statuses.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
      <PersonSelect className="ops7-pill" value={person} name={personName} people={people} label={`Who does ${title}`} onChange={v => onChange({ person: v })} />
      <DatePill value={due} late={late} label={`Due date of ${title}`} onChange={v => onChange({ due: v })} />
      {priority !== undefined && (
        <select className="ops7-pill" value={priority} data-empty={priority === 'none' ? '' : undefined} aria-label={`Priority of ${title}`} onChange={e => onChange({ priority: e.target.value })}>
          {PRIORITIES.map(p => <option key={p.value} value={p.value}>{p.value === 'none' ? 'No priority' : p.value === 'medium' ? 'Medium' : p.label}</option>)}
        </select>
      )}
    </div>
  )
}

// One observer for every picker on the page: the board has hundreds
let watcher: IntersectionObserver | null = null
const waiting = new WeakMap<Element, () => void>()
/** True once the element has been near the screen (never while it's hidden, e.g. on a computer's board) */
function useNear<T extends Element>() {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    watcher ??= new IntersectionObserver(seen => {
      for (const e of seen) if (e.isIntersecting) { waiting.get(e.target)?.(); watcher?.unobserve(e.target) }
    }, { rootMargin: '600px' })
    waiting.set(el, () => setNear(true))
    watcher.observe(el)
    return () => watcher?.unobserve(el)
  }, [])
  return [ref, near] as const
}

/**
 * One person from the list, or nobody. Everyone's name goes in only when the picker comes near the screen: with
 * hundreds of cards and about 80 people, writing them all in at once made Operations 2 MB (localhost, 25 Dec 2026).
 * A person with only a name tag stays until someone is chosen */
export function PersonSelect({ value, name, people, label, className, style, disabled, onChange }: {
  value: string | null; name?: string | null; people: TaskPerson[]; label: string; className?: string; style?: React.CSSProperties; disabled?: boolean
  onChange: (id: string | null) => void
}) {
  const tag = !value && name ? '__name__' : ''
  const [ref, near] = useNear<HTMLSelectElement>()
  const chosen = value ? people.find(p => p.id === value) : undefined
  return (
    <select ref={ref} className={className} style={style} value={value ?? tag} disabled={disabled} aria-label={label} data-empty={!value && !name ? '' : undefined}
      onChange={e => { if (e.target.value !== '__name__') onChange(e.target.value || null) }}>
      <option value="">Nobody yet</option>
      {tag && <option value={tag}>{name}</option>}
      {(near ? people : chosen ? [chosen] : []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      {value && !chosen && <option value={value}>{name ?? 'Someone else'}</option>}
    </select>
  )
}

/**
 * A date as a pill: "Add date" or "5 Jan", with the phone's own date picker on tap. A wheel picker sends every date it
 * passes, so it saves a moment after the last one, or when it closes.
 */
export function DatePill({ value, late, label, disabled, onChange }: { value: string | null; late?: boolean; label: string; disabled?: boolean; onChange: (v: string | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const shown = draft ?? value ?? ''
  function send(v: string) {
    clearTimeout(timer.current)
    setDraft(null)
    if (v !== (value ?? '')) onChange(v || null)
  }
  return (
    <span className={`ops7-pill ops7-date${late ? ' is-late' : ''}`} data-empty={!shown ? '' : undefined}>
      <Icon name="calendar" size={16} />{shown ? `${late ? 'Late · ' : ''}${fmtDate(shown, 'day')}` : 'Add date'}
      <input type="date" value={shown} disabled={disabled} aria-label={label}
        // A mouse only opens the picker from its small icon, so open it from anywhere on the pill
        onClick={e => { try { e.currentTarget.showPicker() } catch { /* not in this browser: the field itself works */ } }}
        onChange={e => { const v = e.target.value; setDraft(v); clearTimeout(timer.current); timer.current = setTimeout(() => send(v), 900) }}
        onBlur={() => { if (draft !== null) send(draft) }} />
    </span>
  )
}
