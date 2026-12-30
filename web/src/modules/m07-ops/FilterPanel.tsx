'use client'

import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { Count, Icon } from '@/core/components/v4'
import type { Field } from './lib/board-filter'

export type FilterOption = {
  value: string
  label: string
  /** Before its name: a circle's seal, a person's initials */
  mark?: ReactNode
  /** Under its name, when the name alone doesn't tell */
  hint?: string
  /** How many cards it would show, with the other fields as they are */
  count?: number
  /** Someone wrote it (a name, a tag): never translated */
  own?: boolean
  /** Its heading; the options come with their groups together */
  group?: string
  /** Folded away until someone asks for it or searches */
  rare?: boolean
}
export type FilterField = { key: Field; label: string; find?: string; options: FilterOption[] }

/** The board's filter in one window: the fields on the left, the open one's choices on the right, as many as you like */
export function FilterPanel({ fields, value, onToggle, onClear }: {
  fields: FilterField[]
  value: Record<Field, string[]>
  onToggle: (field: Field, value: string) => void
  onClear: (field: Field) => void
}) {
  // Opens where something is on already
  const [at, setAt] = useState<Field>(() => (fields.find(f => value[f.key].length) ?? fields[0]).key)
  const field = fields.find(f => f.key === at) ?? fields[0]
  return (
    <div className="opf">
      <div className="opf-fields" role="group" aria-label="Filter by">
        {fields.map(f => (
          <button key={f.key} type="button" className={`no-min-height${f.key === field.key ? ' on' : ''}`} aria-pressed={f.key === field.key} onClick={() => setAt(f.key)}>
            <span>{f.label}</span>{value[f.key].length > 0 && <Count n={value[f.key].length} label={`${value[f.key].length} on`} />}
          </button>
        ))}
      </div>
      <Choices key={field.key} field={field} chosen={value[field.key]} onToggle={v => onToggle(field.key, v)} onClear={() => onClear(field.key)} />
    </div>
  )
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function Choices({ field, chosen, onToggle, onClear }: { field: FilterField; chosen: string[]; onToggle: (v: string) => void; onClear: () => void }) {
  const [q, setQ] = useState('')
  const [all, setAll] = useState(false)
  // What was on when the list opened stays in sight, and nothing jumps while ticking
  const [kept] = useState(chosen)
  const needle = plain(q.trim())
  const shown = field.options.filter(o => (needle ? plain(`${o.label} ${o.hint ?? ''}`).includes(needle) : all || !o.rare || kept.includes(o.value) || chosen.includes(o.value)))
  const folded = needle || all ? 0 : field.options.length - shown.length

  // Up and down go through the list, from the search box too; Enter in the search box ticks the first one found
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const boxes = [...e.currentTarget.querySelectorAll<HTMLInputElement>('input')]
    const i = boxes.indexOf(e.target as HTMLInputElement)
    if (i < 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); boxes[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus() }
    if (e.key === 'Enter') { e.preventDefault(); if (boxes[i].type === 'checkbox') boxes[i].click(); else if (needle && shown[0]) onToggle(shown[0].value) }
  }

  return (
    <div className="opf-pane" role="group" aria-label={field.label} onKeyDown={onKey}>
      {field.find && field.options.length > 7 && (
        <label className="v4-cf__find">
          <Icon name="search" size={16} />
          <input type="search" className="v4-input no-min-height" value={q} onChange={e => setQ(e.target.value)} placeholder={field.find} aria-label={field.find} />
        </label>
      )}
      <div className="opf-list">
        {shown.map((o, i) => {
          const on = chosen.includes(o.value)
          return (
            <div key={o.value}>
              {o.group && o.group !== shown[i - 1]?.group && <div className="opm-label">{o.group}</div>}
              <label className={`v4-cf__row${on ? ' v4-cf__row--on' : ''}`}>
                <input type="checkbox" className="no-min-height" checked={on} onChange={() => onToggle(o.value)} />
                {o.mark}
                <span className="v4-cf__name"><span translate={o.own ? 'no' : undefined}>{o.label}</span>{o.hint && <small>{o.hint}</small>}</span>
                {o.count !== undefined && <span className="v4-cf__count">{o.count}</span>}
              </label>
            </div>
          )
        })}
        {!shown.length && <p className="v4-cf__none">Nothing found</p>}
        {folded > 0 && <button type="button" className="opm-clear no-min-height" onClick={() => setAll(true)}>{`Show ${folded} more`}</button>}
      </div>
      {chosen.length > 0 && <button type="button" className="opm-clear opf-clear no-min-height" onClick={onClear} aria-label={`Clear ${field.label}`}>Clear</button>}
    </div>
  )
}
