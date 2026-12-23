'use client'

/** A section that folds away under its heading (Roux, 21 Dec 2026: "make every section … collapsible"); this browser remembers it */
import { Icon } from '@/core/components/v4'
import { useKept } from './use-kept'

export function Fold({ id, title, count, className = 'sty-group', children }: {
  id: string; title: string; count?: React.ReactNode; className?: string; children: React.ReactNode
}) {
  const [folded, setFolded] = useKept(`bookings-fold-${id}`, '')
  const open = folded !== '1'
  return (
    <section className={className}>
      <h2 className="sty-h2 bk-fold">
        <button type="button" className="no-min-height" aria-expanded={open} onClick={() => setFolded(open ? '1' : '')}>
          <Icon name="down" size={14} />{title} {count !== undefined && <span className="sty-n">{count}</span>}
        </button>
      </h2>
      {open && children}
    </section>
  )
}
