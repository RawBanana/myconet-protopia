'use client'

import Link from 'next/link'
import { Button, Icon, SectionHead } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { useTieCall } from '@/modules/ties/call'
import { missed, type GuestTurn } from './lib'
import './guest-steps.css'

/** Today: what you do with a guest today or tomorrow. The hosting team also sees what nobody has yet, and what didn't
 *  happen by itself */
export default function GuestTurns({ turns, today }: { turns: GuestTurn[]; today: string }) {
  const { call, busy, error } = useTieCall()
  if (!turns.length) return null
  const when = (t: GuestTurn) => (t.due === today ? 'Today' : t.due < today ? `Was due ${fmtDate(t.due, 'weekday')}` : 'Tomorrow')
  const keyOf = (t: GuestTurn) => `${t.stay}-${t.step}`
  const name = (t: { names: string; href: string | null }) => (t.href ? <Link href={t.href} prefetch={false}>{t.names}</Link> : t.names)
  return (
    <section aria-label="For our guests">
      <SectionHead title="For our guests" />
      <ul className="gst-turns">
        {turns.filter(t => t.how === 'person').map(t => (
          <li key={keyOf(t)}>
            <span className="gst-ico"><Icon name="hand" size={20} /></span>
            <span className="gst-turn">
              <b>{name(t)}: {t.title}</b>
              <small>{when(t)}{!t.mine && ' · Nobody has this yet'}</small>
              {t.mine && t.note && <small>{t.note}</small>}
              {error(keyOf(t)) && <small className="gst-error" role="alert">{error(keyOf(t))}</small>}
            </span>
            <Button variant="secondary" size="sm" disabled={busy(keyOf(t))} aria-label={`Done: ${t.title}, ${t.names}`} onClick={() => call(keyOf(t), 'guest_step_mark', { p_stay: t.stay, p_step: t.step, p_state: 'done' })}>Done</Button>
          </li>
        ))}
        {missed(turns).map(m => (
          <li key={m.stay}>
            <span className="gst-ico gst-ico--late"><Icon name="alert" size={20} /></span>
            <span className="gst-turn">
              <b>{name(m)}: still missing</b>
              <small>{m.what}</small>
              {m.why && <small>{m.why}</small>}
            </span>
            {m.href && <Button variant="secondary" size="sm" href={m.href} aria-label={`Open the stay of ${m.names}`}>Open</Button>}
          </li>
        ))}
      </ul>
    </section>
  )
}
