'use client'
import { CircleSeal } from '@/core/components/v4/CircleSeal'

import { useEffect, useRef, useState } from 'react'
import type { CalendarEvent, EventRsvp } from './types'
import {
  DAY_LABELS, WEEK_LABELS, addDays, dayKey, fmtDayLong, fmtEventWhen, fmtTime, groupByDay, isPast,
  monthGrid, sameDay, startOfDay, wall, weekDays,
} from './lib/calendar'
import { EventCard } from './CalendarReview'
import { EveryDay, splitRhythm } from './EveryDay'
import { InlineIcon } from '@/core/components/v4'

// Moved to lib/colors.ts so the design-review cards can share them; re-exported for the existing imports
export { eventColor, categoryColor } from './lib/colors'
import { eventColor, categoryColor } from './lib/colors'
import { fmtDate } from '@/core/lib/format'

function EventChip({ event, onOpen, showTime = true }: { event: CalendarEvent; onOpen: (id: string) => void; showTime?: boolean }) {
  const color = eventColor(event)
  return (
    <button
      onClick={ev => { ev.stopPropagation(); onOpen(event.id) }}
      title={`${event.title} · ${fmtEventWhen(event)}`}
      className={`ev-chip ev-chip--${event.kind}`}
      style={{
        display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer',
        fontSize: 11, lineHeight: 1.3, fontWeight: 600, color,
        background: `color-mix(in srgb, ${color} 10%, var(--surface))`,
        border: 'none', borderLeft: `3px solid ${color}`, borderRadius: 4,
        padding: '2px 5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}
    >
      {event.category && <span aria-hidden className="ev-catdot" style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: categoryColor(event.category), marginRight: 4, verticalAlign: 1 }} />}
      {event.circle && <CircleSeal slug={event.circle} size={12} className="ev-seal" />}
      {showTime && !event.all_day && <span style={{ fontWeight: 500, opacity: 0.8 }}>{fmtTime(event.starts_at)} </span>}
      {event.title}
    </button>
  )
}

// ─── Month ───────────────────────────────────────────────────────────────────

export function MonthView({ anchor, events, now, onOpen, onPickDay }: {
  anchor: Date; events: CalendarEvent[]; now: Date
  onOpen: (id: string) => void
  /** Clicking a day's empty space or "+N more" jumps to that day's week. */
  onPickDay: (d: Date) => void
}) {
  const days = monthGrid(anchor)
  const byDay = groupByDay(events)
  const MAX = 3

  return (
    <div className="v4-calframe" style={{ border: '1px solid var(--rule)', borderRadius: 10, overflow: 'hidden', background: 'var(--surface)' }}>
      <div className="ev-grid7" style={{ borderBottom: '1px solid var(--rule)', background: 'var(--bg-2)' }}>
        {WEEK_LABELS.map(l => (
          <div key={l} style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-4)', padding: '8px 8px' }}>
            {l}
          </div>
        ))}
      </div>
      <div className="ev-grid7">
        {days.map((d, i) => {
          const list = byDay.get(dayKey(d)) ?? []
          const inMonth = d.getMonth() === anchor.getMonth()
          const isToday = sameDay(d, now)
          return (
            <div
              key={i}
              className="ev-cell"
              onClick={() => onPickDay(d)}
              style={{
                borderRight: i % 7 === 6 ? 'none' : '1px solid var(--rule)',
                borderBottom: i >= 35 ? 'none' : '1px solid var(--rule)',
                padding: 5, cursor: 'pointer', minWidth: 0,
                background: inMonth ? 'transparent' : 'var(--bg-2)',
              }}
            >
              <div style={{
                fontSize: 12, fontWeight: isToday ? 700 : 500, marginBottom: 4,
                color: isToday ? '#fff' : inMonth ? 'var(--ink-2)' : 'var(--ink-4)',
                background: isToday ? 'var(--m14)' : 'none',
                borderRadius: 20, width: 22, height: 22, display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                {d.getDate()}
              </div>
              <div className="ev-chips" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {list.slice(0, MAX).map(e => <EventChip key={e.id} event={e} onOpen={onOpen} />)}
                {list.length > MAX && (
                  <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--ink-3)', padding: '0 4px' }}>+{list.length - MAX} more</div>
                )}
              </div>
              {/* Phones: dots instead of chips */}
              {list.length > 0 && (
                <div className="ev-dots" style={{ gap: 3, flexWrap: 'wrap' }}>
                  {list.slice(0, 4).map(e => (
                    <span key={e.id} className="ev-dot" style={{ width: 6, height: 6, borderRadius: '50%', background: eventColor(e), opacity: isPast(e, now) ? 0.5 : 1 }} />
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Week ────────────────────────────────────────────────────────────────────

const HOUR_PX = 44
const GUTTER_PX = 52
const DAY_MIN_PX = 104

interface Placed { event: CalendarEvent; top: number; height: number; col: number; cols: number }

/** One day's timed events as blocks; events that overlap share the width side by side */
function placeDay(events: CalendarEvent[], day: Date): Placed[] {
  const dayStart = day.getTime()
  const dayEnd = addDays(day, 1).getTime()
  const items = events.map(e => {
    const s = Math.max(wall(e.starts_at).getTime(), dayStart)
    const rawEnd = e.ends_at ? wall(e.ends_at).getTime() : wall(e.starts_at).getTime() + 3600_000
    const end = Math.min(Math.max(rawEnd, s + 15 * 60_000), dayEnd)
    return { event: e, s, end }
  }).sort((a, b) => a.s - b.s || b.end - a.end)

  const placed: Placed[] = []
  let cluster: { item: (typeof items)[number]; col: number }[] = []
  let clusterEnd = 0
  const flush = () => {
    const cols = Math.max(0, ...cluster.map(c => c.col)) + 1
    for (const { item, col } of cluster) {
      placed.push({
        event: item.event, col, cols,
        top: ((item.s - dayStart) / 3600_000) * HOUR_PX,
        height: Math.max(18, ((item.end - item.s) / 3600_000) * HOUR_PX - 2),
      })
    }
    cluster = []
  }
  for (const item of items) {
    if (cluster.length && item.s >= clusterEnd) flush()
    // First column whose last event has ended
    const used = new Set(cluster.filter(c => {
      const last = cluster.filter(x => x.col === c.col).at(-1)!
      return last.item.end > item.s
    }).map(c => c.col))
    let col = 0
    while (used.has(col)) col++
    cluster.push({ item, col })
    clusterEnd = Math.max(clusterEnd, item.end)
  }
  if (cluster.length) flush()
  return placed
}

/** Google-style week on wider screens: hours down the side, one column per day, events at their times; day cards on phones */
export function WeekView(props: { anchor: Date; events: CalendarEvent[]; now: Date; onOpen: (id: string) => void }) {
  // The daily rhythm stands once above the week, so the days have room for what is special; the browser remembers a choice
  const [spread, setSpread] = useState(() => { try { return localStorage.getItem('week-every-day') === 'spread' } catch { return false } })
  const choose = (v: boolean) => { setSpread(v); try { localStorage.setItem('week-every-day', v ? 'spread' : 'once') } catch { /* private window */ } }
  const { daily, rest } = splitRhythm(props.events, weekDays(props.anchor))
  const week = { ...props, events: spread ? props.events : rest }
  return (
    <>
      <EveryDay daily={daily} now={props.now} onOpen={props.onOpen} spread={spread} onSpread={choose} />
      <div className="ev-week-grid"><WeekGrid {...week} /></div>
      <div className="ev-week-cards"><WeekCards {...week} /></div>
    </>
  )
}

function WeekGrid({ anchor, events, now, onOpen }: {
  anchor: Date; events: CalendarEvent[]; now: Date; onOpen: (id: string) => void
}) {
  const days = weekDays(anchor)
  const byDay = groupByDay(events)
  const scroller = useRef<HTMLDivElement>(null)
  // All-day and multi-day events go in the strip at the top; the rest on the grid
  const isBanner = (e: CalendarEvent) => e.all_day || (!!e.ends_at && wall(e.ends_at).getTime() - wall(e.starts_at).getTime() >= 24 * 3600_000)
  const firstHour = Math.min(9, ...days.flatMap(d => (byDay.get(dayKey(d)) ?? []).filter(e => !isBanner(e) && sameDay(wall(e.starts_at), d)).map(e => wall(e.starts_at).getHours()).filter(h => h >= 5)))

  // Open scrolled to the morning (or the week's earliest event)
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = Math.max(0, firstHour * HOUR_PX - 8)
  }, [firstHour, anchor])

  const gridCols = `${GUTTER_PX}px repeat(7, minmax(${DAY_MIN_PX}px, 1fr))`
  const nowTop = ((now.getTime() - startOfDay(now).getTime()) / 3600_000) * HOUR_PX
  const banners = days.map(d => (byDay.get(dayKey(d)) ?? []).filter(isBanner))
  const hasBanners = banners.some(b => b.length)

  return (
    <div ref={scroller} className="v4-calframe" style={{
      border: '1px solid var(--rule)', borderRadius: 10, background: 'var(--surface)',
      overflow: 'auto', maxHeight: 'calc(100vh - 300px)', minHeight: 420, position: 'relative',
    }}>
      <div style={{ minWidth: GUTTER_PX + 7 * DAY_MIN_PX }}>
        {/* Day names, and all-day events, stay on top while scrolling */}
        <div style={{ position: 'sticky', top: 0, zIndex: 3, background: 'var(--surface)', borderBottom: '1px solid var(--rule)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: gridCols }}>
            <div style={{ position: 'sticky', left: 0, background: 'var(--surface)', zIndex: 1 }} />
            {days.map(d => {
              const isToday = sameDay(d, now)
              return (
                <div key={dayKey(d)} style={{ padding: '8px 6px 6px', textAlign: 'center', borderLeft: '1px solid var(--rule)' }}>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: isToday ? 'var(--m14)' : 'var(--ink-4)' }}>
                    {DAY_LABELS[d.getDay()]}
                  </div>
                  <div style={{
                    fontSize: 18, fontWeight: 700, lineHeight: '30px', width: 30, height: 30, margin: '2px auto 0', borderRadius: '50%',
                    color: isToday ? '#fff' : 'var(--ink)', background: isToday ? 'var(--m14)' : 'transparent',
                  }}>{d.getDate()}</div>
                </div>
              )
            })}
          </div>
          {hasBanners && (
            <div style={{ display: 'grid', gridTemplateColumns: gridCols, borderTop: '1px solid var(--rule)' }}>
              <div style={{ position: 'sticky', left: 0, background: 'var(--surface)', fontSize: 10, color: 'var(--ink-4)', padding: '4px 6px', textAlign: 'right' }}>all day</div>
              {banners.map((list, i) => (
                <div key={i} style={{ borderLeft: '1px solid var(--rule)', padding: 3, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                  {list.map(e => <EventChip key={e.id} event={e} onOpen={onOpen} showTime={false} />)}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* The hours */}
        <div style={{ display: 'grid', gridTemplateColumns: gridCols, position: 'relative' }}>
          <div style={{ position: 'sticky', left: 0, zIndex: 2, background: 'var(--surface)' }}>
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} style={{ height: HOUR_PX, position: 'relative' }}>
                {h > 0 && (
                  <span style={{ position: 'absolute', top: -7, right: 6, fontSize: 10, color: 'var(--ink-4)', whiteSpace: 'nowrap' }}>
                    {fmtDate(new Date(2000, 0, 1, h), 'hour')}
                  </span>
                )}
              </div>
            ))}
          </div>
          {days.map(d => {
            const timed = (byDay.get(dayKey(d)) ?? []).filter(e => !isBanner(e))
            const isToday = sameDay(d, now)
            return (
              <div key={dayKey(d)} style={{
                position: 'relative', height: 24 * HOUR_PX, borderLeft: '1px solid var(--rule)',
                backgroundImage: `repeating-linear-gradient(to bottom, var(--rule) 0, var(--rule) 1px, transparent 1px, transparent ${HOUR_PX}px)`,
              }}>
                {placeDay(timed, d).map(({ event: e, top, height, col, cols }) => {
                  const color = eventColor(e)
                  return (
                    <button
                      key={e.id}
                      onClick={() => onOpen(e.id)}
                      title={`${e.title} · ${fmtEventWhen(e)}`}
                      className={`ev-block ev-block--${e.kind}`}
                      style={{
                        position: 'absolute', top, height, left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)`,
                        textAlign: 'left', cursor: 'pointer', overflow: 'hidden', zIndex: 1,
                        border: 'none', borderLeft: `3px solid ${color}`, borderRadius: 4, padding: '2px 4px',
                        background: `color-mix(in srgb, ${color} 16%, var(--surface))`,
                        boxShadow: '0 0 0 1px var(--surface)', opacity: isPast(e, now) ? 0.6 : 1,
                      }}
                    >
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink)', lineHeight: 1.2, overflowWrap: 'anywhere' }}>
                        {e.category && <span aria-hidden className="ev-catdot" style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: categoryColor(e.category), marginRight: 3, verticalAlign: 1 }} />}
                        {e.circle && cols <= 2 && <CircleSeal slug={e.circle} size={12} className="ev-seal" />}
                        {e.title}
                      </div>
                      {height >= 30 && <div className="ev-block__time" style={{ fontSize: 10, color, fontWeight: 600, lineHeight: 1.2 }}>{fmtTime(e.starts_at)}{e.ends_at ? ` – ${fmtTime(e.ends_at)}` : ''}</div>}
                      {height >= 52 && e.location && <div style={{ fontSize: 10, color: 'var(--ink-3)', lineHeight: 1.2 }}><InlineIcon name="pin" />{e.location}</div>}
                    </button>
                  )
                })}
                {isToday && (
                  <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, top: nowTop, height: 2, background: '#dc2626', zIndex: 2 }}>
                    <span style={{ position: 'absolute', left: -4, top: -3, width: 8, height: 8, borderRadius: '50%', background: '#dc2626' }} />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** Phones: one card per day with its events listed (the time grid is too wide) */
function WeekCards({ anchor, events, now, onOpen }: {
  anchor: Date; events: CalendarEvent[]; now: Date; onOpen: (id: string) => void
}) {
  const days = weekDays(anchor)
  const byDay = groupByDay(events)

  return (
    <div className="ev-week" style={{ gap: 8 }}>
      {days.map(d => {
        const list = byDay.get(dayKey(d)) ?? []
        const isToday = sameDay(d, now)
        return (
          <div key={dayKey(d)} style={{
            background: 'var(--surface)', borderRadius: 10, minWidth: 0,
            border: `1px solid ${isToday ? 'var(--m14)' : 'var(--rule)'}`,
            padding: 10, minHeight: 120,
          }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 8 }}>
              <span style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-4)' }}>
                {DAY_LABELS[d.getDay()]}
              </span>
              <span style={{ fontSize: 16, fontWeight: 700, color: isToday ? 'var(--m14)' : 'var(--ink)' }}>{d.getDate()}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {list.length === 0 && <div style={{ fontSize: 11, color: 'var(--ink-4)' }}>—</div>}
              {list.map(e => {
                const color = eventColor(e)
                return (
                  <button
                    key={e.id}
                    onClick={() => onOpen(e.id)}
                    className={`ev-wcard ev-wcard--${e.kind}`}
                    style={{
                      textAlign: 'left', cursor: 'pointer', border: 'none', borderLeft: `3px solid ${color}`,
                      background: `color-mix(in srgb, ${color} 9%, var(--surface))`, borderRadius: 6, padding: '6px 8px',
                      opacity: isPast(e, now) ? 0.6 : 1,
                    }}
                  >
                    <div className="ev-wcard__time" style={{ fontSize: 10.5, fontWeight: 600, color }}>
                      {e.all_day ? 'All day' : fmtTime(e.starts_at)}
                    </div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink)', lineHeight: 1.3, overflowWrap: 'anywhere' }}>{e.title}</div>
                    {e.location && <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 2, overflowWrap: 'anywhere' }}><InlineIcon name="pin" />{e.location}</div>}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** One event as a row with its time, place, circle and RSVPs (List and Day views) */
function EventRow({ event: e, rsvps, userId, onOpen, dim = false }: {
  event: CalendarEvent; rsvps: EventRsvp[]; userId: string | null; onOpen: (id: string) => void
  /** Already over (Day view) */
  dim?: boolean
}) {
  // The design review: a neutral card (CalendarReview.tsx)
  return <EventCard event={e} rsvps={rsvps} userId={userId} onOpen={onOpen} dim={dim} />
}

// ─── Day ─────────────────────────────────────────────────────────────────────

/** One day's events in full; the calendar opens here, on today */
export function DayView({ anchor, events, rsvps, userId, now, onOpen, onPickDay }: {
  anchor: Date; events: CalendarEvent[]; rsvps: EventRsvp[]; userId: string | null; now: Date
  onOpen: (id: string) => void; onPickDay: (d: Date) => void
}) {
  const list = groupByDay(events).get(dayKey(anchor)) ?? []
  if (list.length) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {list.map(e => <EventRow key={e.id} event={e} rsvps={rsvps} userId={userId} onOpen={onOpen} dim={isPast(e, now)} />)}
      </div>
    )
  }
  // Nothing today: point at the next day that has something
  const dayEnd = addDays(anchor, 1).getTime()
  const next = events
    .filter(e => wall(e.starts_at).getTime() >= dayEnd)
    .sort((a, b) => wall(a.starts_at).getTime() - wall(b.starts_at).getTime())[0]
  return (
    <div style={{ background: 'var(--surface)', border: '1px dashed var(--rule)', borderRadius: 10, padding: '32px 20px', textAlign: 'center', fontSize: 13, color: 'var(--ink-3)' }}>
      {sameDay(anchor, now) ? 'Nothing on today.' : 'Nothing on this day.'}
      {next && (
        <div style={{ marginTop: 10 }}>
          <button onClick={() => onPickDay(startOfDay(wall(next.starts_at)))} style={{ fontSize: 13, fontWeight: 600, color: 'var(--m14)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
            Next: {next.title} · {fmtDayLong(startOfDay(wall(next.starts_at)))} →
          </button>
        </div>
      )}
    </div>
  )
}

// ─── List ────────────────────────────────────────────────────────────────────

export function ListView({ events, rsvps, userId, now, showPast, onOpen }: {
  events: CalendarEvent[]; rsvps: EventRsvp[]; userId: string | null; now: Date
  showPast: boolean; onOpen: (id: string) => void
}) {
  // Upcoming: from the start of today, so today's finished events stay in place, greyed out (Sonia, 20 Nov);
  // Past: everything already over, newest first, greyed out
  const today = startOfDay(now).getTime()
  const visible = events
    .filter(e => showPast ? isPast(e, now) : !isPast(e, now) || wall(e.starts_at).getTime() >= today)
    .sort((a, b) => (showPast ? -1 : 1) * (wall(a.starts_at).getTime() - wall(b.starts_at).getTime()))

  if (visible.length === 0) {
    return (
      <div style={{ background: 'var(--surface)', border: '1px dashed var(--rule)', borderRadius: 10, padding: '32px 20px', textAlign: 'center', fontSize: 13, color: 'var(--ink-3)' }}>
        {showPast ? 'No past events here yet.' : 'Nothing coming up here yet.'}
      </div>
    )
  }

  // Group by the event's start day
  const groups: { day: Date; items: CalendarEvent[] }[] = []
  for (const e of visible) {
    const day = startOfDay(wall(e.starts_at))
    const last = groups[groups.length - 1]
    if (last && sameDay(last.day, day)) last.items.push(e)
    else groups.push({ day, items: [e] })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {groups.map(g => (
        <div key={dayKey(g.day)}>
          <div className="v4-evday" style={undefined}>
            {sameDay(g.day, now) ? 'Today · ' : ''}{fmtDayLong(g.day)}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {g.items.map(e => <EventRow key={e.id} event={e} rsvps={rsvps} userId={userId} onOpen={onOpen} dim={isPast(e, now)} />)}
          </div>
        </div>
      ))}
    </div>
  )
}
