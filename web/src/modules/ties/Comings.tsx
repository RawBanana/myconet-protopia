'use client'

import { Button, Icon, SectionHead } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { useTieCall } from './call'
import type { Coming } from './ties'
import './ties.css'

/** Who arrives and who leaves in the next week, and who greets each arrival. Everyone in the community sees it */
export default function Comings({ comings, today }: { comings: Coming[]; today: string }) {
  const { call, busy, error } = useTieCall()
  if (!comings.length) return null
  return (
    <section aria-label="Coming and going">
      <SectionHead title="Coming and going" />
      <ul className="tie-list">
        {comings.map(c => (
          <li key={`${c.stay}-${c.way}`}>
            <Icon name={c.way === 'in' ? 'home' : 'right'} size={20} className="tie-icon" />
            <span className="tie-main">
              <b>{c.names}</b>
              <small>{c.way === 'in' ? (c.day < today ? 'Arrived' : 'Arrives') : 'Leaves'} {c.day === today ? 'today' : fmtDate(c.day, 'weekday')}
                {c.way === 'in' && c.host && ` · ${c.mine ? 'You’re welcoming them' : `${c.host} is welcoming them`}`}</small>
            </span>
            {c.way === 'in' && (c.mine
              ? <Button variant="quiet" size="sm" disabled={busy} aria-label={`Undo: stop welcoming ${c.names}`} onClick={() => call('welcome_take', { p_stay: c.stay, p_take: false })}>Undo</Button>
              : !c.host && <Button variant="secondary" size="sm" disabled={busy} aria-label={`I’ll welcome ${c.names}`} onClick={() => call('welcome_take', { p_stay: c.stay })}>I’ll welcome them</Button>)}
          </li>
        ))}
      </ul>
      {comings.some(c => c.way === 'in') && <p className="tie-hint">Welcoming someone: sit down for 15 minutes, show them around, and find out what they’d love to do here.</p>}
      {error && <p className="tie-error" role="alert">{error}</p>}
    </section>
  )
}
