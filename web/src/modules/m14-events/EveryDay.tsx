'use client'

import type { CSSProperties } from 'react'
import { dayWords } from '@/modules/regular/lib'
import type { CalendarEvent } from './types'
import { categoryColor, eventColor } from './lib/colors'
import { dayKey, fmtTime, isPast, wall } from './lib/calendar'
import { rhythm, type Daily } from './lib/rhythm'

/** Splits a stretch of days into its daily rhythm and what is special. All-day things and board tasks are never rhythm */
export function splitRhythm(events: CalendarEvent[], days: Date[]): { daily: Daily<CalendarEvent>[]; rest: CalendarEvent[] } {
  const keys = new Set(days.map(dayKey))
  const fits = (e: CalendarEvent) => !e.all_day && !e.board && keys.has(dayKey(wall(e.starts_at)))
  const r = rhythm(events.filter(fits).map(e => ({ event: e, day: wall(e.starts_at).getDay() || 7, title: e.title, at: fmtTime(e.starts_at), to: e.ends_at ? fmtTime(e.ends_at) : null })))
  return { daily: r.daily, rest: [...events.filter(e => !fits(e)), ...r.rest] }
}

/** The daily rhythm in a line or two. A tap opens the next time it happens. `onSpread` puts everything back on its days */
export function EveryDay({ daily, now, onOpen, spread, onSpread }: {
  daily: Daily<CalendarEvent>[]; now: Date; onOpen: (id: string) => void; spread?: boolean; onSpread?: (v: boolean) => void
}) {
  if (!daily.length) return null
  return (
    <section className="evd" aria-label="Every day">
      <b>Every day</b>
      {!spread && <ul>
        {daily.map(d => {
          const e = d.events.find(x => !isPast(x, now)) ?? d.events[0]
          return (
            <li key={`${d.title}${d.at}${d.to}`}>
              <button type="button" onClick={() => onOpen(e.id)} style={{ '--evc': e.category ? categoryColor(e.category) : eventColor(e) } as CSSProperties}>
                <time>{d.at}{d.to && `–${d.to}`}</time> {d.title}{d.days.length < 7 && <small>{dayWords(d.days)}</small>}
              </button>
            </li>
          )
        })}
      </ul>}
      {onSpread && <button type="button" className="evr-link" onClick={() => onSpread(!spread)}>{spread ? 'Show it once, up here' : 'Show on each day'}</button>}
    </section>
  )
}
