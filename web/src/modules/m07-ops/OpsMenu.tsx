'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Count, Icon, type IconName } from '@/core/components/v4'
import './ops-menu.css'

/**
 * A toolbar button with a panel under it: the board's Filter, Display and More. On a phone the panel is a sheet from the
 * bottom. Closes on Escape, a click outside, Done, or an item with `closes`.
 */
export function OpsMenu({ icon, label, title, count = 0, dot = false, on = false, iconOnly = false, align = 'right', kind = 'form', foot, children }: {
  icon?: IconName
  label: string
  /** The panel's heading, on phones (and its name for screen readers) */
  title: string
  /** How many choices inside are on: a black badge on the button */
  count?: number
  /** Something inside isn't as it starts, without counting it */
  dot?: boolean
  /** The button itself is the chosen one (More, while one of its views is open) */
  on?: boolean
  /** Only the icon shows; the label stays for screen readers and on hover */
  iconOnly?: boolean
  align?: 'left' | 'right'
  /** `list`: a short list of choices, narrower */
  kind?: 'form' | 'list'
  foot?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const id = useId()
  const close = () => { setOpen(false); btn.current?.focus() }

  useEffect(() => {
    if (!open) return
    // The circle list inside Filter closes first: on a phone it sits on <body>, outside this box
    const listOpen = () => !!document.querySelector('.v4-cf__panel')
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !listOpen()) { setOpen(false); btn.current?.focus() } }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element
      if (!box.current?.contains(t) && !t.closest?.('.v4-cf__panel, .v4-cf__scrim')) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [open])

  return (
    <div ref={box} className="opm">
      <button ref={btn} type="button" className={`opm-btn${on ? ' on' : ''}${open ? ' is-open' : ''}${iconOnly ? ' opm-btn--icon' : ''}`}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} title={iconOnly ? label : undefined} onClick={() => setOpen(o => !o)}>
        {icon && <Icon name={icon} size={16} />}
        <span className={iconOnly ? 'sr-only' : 'opm-btn__label'}>{label}</span>
        {count > 0 && <Count n={count} label={`${count} on`} />}
        {dot && <span className="opm-dot" role="img" aria-label="Changed" />}
        {!icon && <Icon name="down" size={16} />}
      </button>
      {open && <>
        <div className="opm-scrim" onClick={close} aria-hidden="true" />
        <div id={id} className={`opm-panel opm-panel--${align} opm-panel--${kind}`} role="dialog" aria-label={title}
          onClick={e => { if ((e.target as Element).closest('[data-closes]')) close() }}>
          <div className="opm-head"><b>{title}</b><button type="button" className="no-min-height" onClick={close} aria-label="Close"><Icon name="x" size={16} /></button></div>
          {children}
          {foot && <div className="opm-foot">{foot}<button type="button" className="v4-btn v4-btn--primary v4-btn--sm" onClick={close}>Done</button></div>}
        </div>
      </>}
    </div>
  )
}

/** One line in a menu: an icon, its name (and what it does), and a tick when it's on */
export function OpsMenuItem({ icon, label, hint, on, closes = false, onClick }: {
  icon: IconName; label: string; hint?: string; on?: boolean
  /** Choosing it closes the menu */
  closes?: boolean
  onClick: () => void
}) {
  return (
    <button type="button" className="opm-item" data-closes={closes || undefined} aria-pressed={on} onClick={onClick}>
      <Icon name={icon} size={16} />
      <span><b>{label}</b>{hint && <small>{hint}</small>}</span>
      {on && <Icon name="check" size={16} className="opm-tick" />}
    </button>
  )
}

/** A named row in the Filter panel */
export function OpsField({ label, children }: { label: string; children: ReactNode }) {
  return <div className="opm-field"><span aria-hidden="true">{label}</span>{children}</div>
}

/** What the board is filtered by, one chip each: click one to take it off */
export function FilterChips({ chips, onClear }: { chips: { key: string; label: ReactNode; name: string; off: () => void }[]; onClear: () => void }) {
  if (!chips.length) return null
  return (
    <div className="opm-chips" role="group" aria-label="Filters on">
      {chips.map(c => (
        <button key={c.key} type="button" className="opm-chip no-min-height" onClick={c.off} aria-label={`Remove filter: ${c.name}`}>
          {c.label}<Icon name="x" size={16} />
        </button>
      ))}
      <button type="button" className="opm-clear no-min-height" onClick={onClear}>Clear all</button>
    </div>
  )
}
