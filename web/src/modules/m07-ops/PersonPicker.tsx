'use client'

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/core/components/v4'
import { NAME_TAG } from './NameTag'
import type { TaskPerson } from './TaskModal'
import './task-window.css'
import { initials } from '@/core/lib/format'

/** A round avatar: the person's photo, or their initials */
export function PersonAvatar({ name, src, size = 26 }: { name: string; src?: string | null; size?: number }) {
  // A photo that doesn't load (a removed file) shows the initials instead of an empty circle
  const [broken, setBroken] = useState<string | null>(null)
  const photo = src && broken !== src ? src : null
  return (
    <span className="pp-av" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} aria-hidden>
      {photo ? <img src={photo} alt="" loading="lazy" decoding="async" onError={() => setBroken(photo)} /> : initials(name)}
    </span>
  )
}

/**
 * Who a task is given to (Protopia's board review, 28 Nov: "dropdown for names - it should show up with the avatar round
 * and full name, nicer visually"). A button showing the chosen person; it opens a list with a search box, each person
 * with their round avatar and full name. Same values as the old select: '' nobody, a person's id, or NAME_TAG for a
 * typed name (someone not on the portal yet).
 */
export function PersonPicker({ id, value, onChange, people, userId, allowNameTag = true, emptyLabel = 'Nobody yet' }: {
  id?: string
  value: string
  onChange: (v: string) => void
  people: TaskPerson[]
  userId: string | null
  allowNameTag?: boolean
  emptyLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const wrap = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)

  // Close on a click outside
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [open])
  useEffect(() => { if (open) setTimeout(() => search.current?.focus(), 0) }, [open])
  function toggle(next = !open) { if (next) { setQ(''); setHi(0) } setOpen(next) }

  const me = userId ? people.find(p => p.id === userId) : undefined
  const chosen = people.find(p => p.id === value)
  const needle = q.trim().toLowerCase()
  const match = (p: TaskPerson) => !needle || p.name.toLowerCase().includes(needle) || (p.username ?? '').toLowerCase().includes(needle)
  // Me first, then everyone else by name; "Nobody yet" and "Type a name…" only without a search
  type Row = { value: string; name: string; note?: string; person?: TaskPerson }
  const rows: Row[] = [
    ...(!needle ? [{ value: '', name: emptyLabel }] : []),
    ...(me && match(me) ? [{ value: me.id, name: me.name, note: 'Me', person: me }] : []),
    ...people.filter(p => p.id !== userId && match(p)).map(p => ({ value: p.id, name: p.name, person: p })),
    ...(allowNameTag && !needle ? [{ value: NAME_TAG, name: 'Type a name…', note: 'Someone not on the portal yet' }] : []),
  ]

  function pick(v: string) { onChange(v); setOpen(false) }
  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(rows.length - 1, h + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (rows[hi]) pick(rows[hi].value) }
  }

  const label = value === NAME_TAG ? 'A typed name' : chosen ? chosen.name : value ? 'Someone' : emptyLabel
  return (
    <div className="pp" ref={wrap}>
      <button type="button" id={id} className={`pp-btn v4-input pj5-field${open ? ' on' : ''}`} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => toggle()} onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); toggle(true) } }}>
        {chosen ? <PersonAvatar name={chosen.name} src={chosen.avatar_url} size={24} /> : <span className="pp-av pp-av--empty" style={{ width: 24, height: 24 }}><Icon name="user" size={14} /></span>}
        <span className={`pp-name${chosen ? '' : ' pp-name--empty'}`}>{label}{chosen && chosen.id === userId ? <small> · Me</small> : null}</span>
        <Icon name="down" size={16} />
      </button>
      {open && (
        <div className="pp-pop" onKeyDown={onKey}>
          <div className="pp-search">
            <Icon name="search" size={15} />
            <input ref={search} className="v4-input pp-q" value={q} onChange={e => { setQ(e.target.value); setHi(0) }} placeholder="Search people" aria-label="Search people" />
          </div>
          <ul role="listbox" aria-label="People" className="pp-list">
            {rows.length === 0 && <li className="pp-none">Nobody by that name</li>}
            {rows.map((r, i) => (
              <li key={r.value || 'none'} role="option" aria-selected={r.value === value}
                className={`pp-row${i === hi ? ' hi' : ''}${r.value === value ? ' on' : ''}`}
                onMouseEnter={() => setHi(i)} onMouseDown={e => e.preventDefault()} onClick={() => pick(r.value)}>
                {r.person ? <PersonAvatar name={r.person.name} src={r.person.avatar_url} size={28} />
                  : <span className="pp-av pp-av--empty" style={{ width: 28, height: 28 }}><Icon name={r.value === NAME_TAG ? 'pencil' : 'user'} size={14} /></span>}
                <span className="pp-row-text">
                  <b>{r.name}</b>
                  {r.note && <small>{r.note}</small>}
                </span>
                {r.value === value && <Icon name="check" size={16} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * Everyone else on a task or subtask besides its lead / the person it's assigned to (Protopia's board review, 15 Dec:
 * "How do you add someone else? You can't"). Chips with a ✕, and a picker to add one more. `exclude` is the lead or the
 * person it's assigned to, who isn't offered twice.
 */
export function PeoplePicker({ id, value, onChange, people, userId, exclude }: {
  id?: string
  value: string[]
  onChange: (v: string[]) => void
  people: TaskPerson[]
  userId: string | null
  exclude?: string | null
}) {
  const chosen = value.map(v => people.find(p => p.id === v) ?? { id: v, name: 'Someone', username: null })
  const left = people.filter(p => p.id !== exclude && !value.includes(p.id))
  return (
    <div className="pp-many">
      {chosen.map(p => (
        <span key={p.id} className="pp-chip">
          <PersonAvatar name={p.name} src={p.avatar_url} size={20} />{p.name}
          <button type="button" aria-label={`Take ${p.name} off`} onClick={() => onChange(value.filter(v => v !== p.id))}><Icon name="x" size={12} /></button>
        </span>
      ))}
      <PersonPicker id={id} value="" onChange={v => { if (v && !value.includes(v)) onChange([...value, v]) }} people={left} userId={userId} allowNameTag={false} emptyLabel="Add someone" />
    </div>
  )
}

/** The read-only list of people on it */
export function PeopleRead({ ids, people }: { ids: string[]; people: TaskPerson[] }) {
  const named = ids.map(v => people.find(p => p.id === v)).filter((p): p is TaskPerson => !!p)
  if (!named.length) return <div className="pm-read" style={{ color: 'var(--ink-4)' }}>Nobody else</div>
  return <div className="pp-many">{named.map(p => <span key={p.id} className="pp-chip"><PersonAvatar name={p.name} src={p.avatar_url} size={20} />{p.name}</span>)}</div>
}
