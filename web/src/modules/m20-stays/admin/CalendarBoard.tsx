'use client'

/**
 * Bookings' Calendar, made clear (Sonia, 28 Nov: "the bookings - the way it is organized doesn't really make sense to
 * me with the filtering"): one filter row (month arrows · room type · Show requests · Fold all · the colours and tips
 * behind a button), then a month with one row per bed, grouped by kind of room (a group folds away under its line) with free beds per night, bars in their
 * status's colour. A bar opens the person in the same side panel as People. Admins drag a booked stay's ends to change
 * its dates (Oz, 7 Dec): the stay and its room booking move together (stay_change_dates), with Undo.
 */
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '@/core/components/v4'
import { addDays, dates } from '../lib/show'
import { STATUS_LABEL, STATUSES, type Stage, type Status } from '../lib/stages'
import type { ContactRow } from './contacts-server'
import type { Ctx } from './ContactsTable'
import { Fold } from './Fold'
import { PersonPanel } from './PersonPanel'
import { stc } from './status-ui'
import { useKept } from './use-kept'
import '../sheets.css'
import '../status.css'
import { fmtDate } from '@/core/lib/format'

export interface CalSeg { key: string; itemId: string; from: string; to: string; request: boolean; name: string; title: string; status: Status; stayId: string | null; rowKey: string | null; stage: Stage | null }

/** The stays whose ends an admin can drag: booked, from Approved to On site (what stay_change_dates takes) */
const RESIZABLE: Stage[] = ['confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site']
type Span = { from: string; to: string }
type Drag = { key: string; edge: 'from' | 'to'; x0: number; cell: number; delta: number }
type Said = { tone: 'good' | 'bad'; text: string; undo?: { x: CalSeg; back: Span } }

/** A bar's nights with one end moved by `delta` days: at least one night, and someone on site can't arrive after today */
function shifted(x: CalSeg, edge: 'from' | 'to', delta: number, today: string): Span {
  if (edge === 'to') {
    const to = addDays(x.to, delta)
    return { from: x.from, to: to <= x.from ? addDays(x.from, 1) : to }
  }
  let from = addDays(x.from, delta)
  if (x.stage === 'on_site' && from > today) from = today
  if (from >= x.to) from = addDays(x.to, -1)
  return { from, to: x.to }
}

/**
 * A bar that started before the dates on screen keeps its name in view (the name is sticky at the left edge, CSS);
 * when only a little of the bar shows, the name is narrowed to that part so it ends in "…" instead of losing its start
 */
function fitNames(box: HTMLElement | null) {
  const room = box?.querySelector<HTMLElement>('.mg-row--head .mg-room')
  if (!box || !room) return
  const edge = box.getBoundingClientRect().left + room.offsetWidth
  box.querySelectorAll<HTMLElement>('.mg-bar').forEach(bar => {
    const name = bar.firstElementChild as HTMLElement | null
    if (!name) return
    const r = bar.getBoundingClientRect()
    name.style.maxWidth = r.left < edge && r.right > edge ? `${Math.max(0, r.right - edge - 12)}px` : ''
  })
}

/** Under its group's heading a bed needs only its own part: "Male dorm – bed 3" → "Bed 3" (the full name is its title) */
function bedLabel(name: string) {
  const bed = /\s[–—-]\s*(bed\s*\d+.*)$/i.exec(name)?.[1]
  return bed ? bed[0].toUpperCase() + bed.slice(1) : name
}

export function CalendarBoard({ monthLabel, rangeLabel, prev, next, prevLabel, nextLabel, days, today, rooms, groups, segs, losing, rows, ctx }: {
  month?: string; monthLabel: string; rangeLabel: string; prev: string; next: string; prevLabel: string; nextLabel: string
  days: string[]; today: string; rooms: { id: string; name: string; group: string }[]; groups: string[]
  segs: CalSeg[]; losing: { key: string; name: string; dates: string; room: string; stayId: string | null }[]
  rows: ContactRow[]; ctx: Ctx
}) {
  const [group, setGroup] = useState('')
  const [requests, setRequests] = useState(true)
  const [open, setOpen] = useState<{ key: string; stayId: string | null; row: ContactRow } | null>(null)
  // The groups folded away (Roux, 21 Dec 2026), remembered by this browser; their free beds stay on their line
  const [kept, setKept] = useKept('bookings-folded', '')
  const folded = new Set(kept.split('|').filter(Boolean))
  const fold = (list: Iterable<string>) => setKept([...list].join('|'))
  const toggle = (g: string) => { const next = new Set(folded); if (!next.delete(g)) next.add(g); fold(next) }
  const shownSegs = useMemo(() => segs.filter(x => requests || !x.request), [segs, requests])
  const first = days[0]
  const col = (d: string) => Math.max(0, Math.min(days.length, Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86400000)))
  const on = (x: CalSeg, n: string) => x.from <= n && n < x.to
  const groupsHere = groups.filter(g => rooms.some(r => r.group === g) && (!group || g === group))
  const legend = STATUSES.filter(st => shownSegs.some(x => x.status === st))
  const free = (list: { id: string }[], n: string, withRequests: boolean) =>
    list.filter(r => !segs.some(x => x.itemId === r.id && on(x, n) && (withRequests || !x.request))).length
  // A new email can change the row's key, and a cancelled stay leaves the grid: found again by the stay, else as it was
  const row = open ? rows.find(r => r.key === open.key) ?? rows.find(r => r.stay?.id === open.stayId) ?? open.row : null
  const allFolded = groupsHere.length > 0 && groupsHere.every(g => folded.has(g))

  // ── Dragging a stay's ends (admins) ──
  const router = useRouter()
  const [drag, setDrag] = useState<Drag | null>(null)
  // The bar where it was dropped, until the page's new data arrives
  const [moved, setMoved] = useState<(Span & { key: string }) | null>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const [saving, setSaving] = useState(false)
  const [seenSegs, setSeenSegs] = useState(segs)
  if (segs !== seenSegs) { setSeenSegs(segs); setMoved(null) }
  const resizable = (x: CalSeg) => ctx.access.admin && !x.request && !!x.stayId && !!x.stage && RESIZABLE.includes(x.stage)
  const spanOf = (x: CalSeg): Span =>
    moved?.key === x.key ? moved : drag?.key === x.key && drag.delta ? shifted(x, drag.edge, drag.delta, today) : { from: x.from, to: x.to }
  async function save(x: CalSeg, next: Span, back: Span, undoing = false) {
    setSaving(true); setMoved({ key: x.key, ...next }); setSaid(null)
    try {
      const r = await fetch(`/api/stays/admin/${x.stayId}/dates`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ checkIn: next.from, checkOut: next.to }),
      })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Failed (${r.status})`)
      setSaid({ tone: 'good', text: `${x.name}: ${dates(back.from, back.to)} → ${dates(next.from, next.to)}${undoing ? ' (undone)' : ''}`,
        undo: undoing ? undefined : { x: { ...x, ...next }, back } })
      router.refresh()
    } catch (e) {
      setMoved(null)
      setSaid({ tone: 'bad', text: `${x.name}: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      setSaving(false)
    }
  }
  const grab = (x: CalSeg, edge: 'from' | 'to') => (e: React.PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0 || saving) return
    e.preventDefault(); e.stopPropagation()
    const cell = scroller.current?.querySelector<HTMLElement>('.mg-row--head .mg-day')?.getBoundingClientRect().width || 32
    e.currentTarget.setPointerCapture(e.pointerId)
    setSaid(null)
    setDrag({ key: x.key, edge, x0: e.clientX, cell, delta: 0 })
  }
  const pull = (e: React.PointerEvent) => {
    if (!drag) return
    const delta = Math.round((e.clientX - drag.x0) / drag.cell)
    if (delta !== drag.delta) setDrag({ ...drag, delta })
  }
  const drop = (x: CalSeg) => (e: React.PointerEvent) => {
    if (!drag) return
    e.stopPropagation()
    const next = drag.delta ? shifted(x, drag.edge, drag.delta, today) : null
    setDrag(null)
    if (next && (next.from !== x.from || next.to !== x.to)) void save(x, next, { from: x.from, to: x.to })
  }
  const draggingSeg = drag?.delta ? segs.find(x => x.key === drag.key) : undefined
  const preview = draggingSeg && drag ? shifted(draggingSeg, drag.edge, drag.delta, today) : null
  // The grid spans three months and scrolls sideways. On every month change it opens on today (a day back, to see who
  // just arrived) when today is in it, else on the 1st: the arrows keep the page mounted, so the old sideways position
  // would otherwise stay (December opened on 28 Dec)
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box) return
    const cell = box.querySelector<HTMLElement>('.mg-day.now')
    const room = box.querySelector<HTMLElement>('.mg-row--head .mg-room')
    box.scrollLeft = cell && room ? Math.max(0, cell.offsetLeft - room.offsetWidth - cell.offsetWidth) : 0
    fitNames(box)
  }, [first])
  useLayoutEffect(() => fitNames(scroller.current), [shownSegs, group, kept])
  // Each bed's bars on as many lines as they need: a shared room (a bed for 2) or a request over a booking gets a
  // second line under the room, instead of a line with no room name running under the sticky room column
  const lanesOf = useMemo(() => {
    const out = new Map<string, { segs: { x: CalSeg; lane: number }[]; lines: number; shared: boolean }>()
    for (const r of rooms) {
      const mine = shownSegs.filter(x => x.itemId === r.id).sort((a, b) => Number(a.request) - Number(b.request) || a.from.localeCompare(b.from))
      const ends: string[] = []
      const segs = mine.map(x => {
        let lane = ends.findIndex(e => e <= x.from)
        if (lane < 0) { lane = ends.length; ends.push(x.to) } else ends[lane] = x.to
        return { x, lane }
      })
      const held = mine.filter(x => !x.request)
      out.set(r.id, { segs, lines: Math.max(1, ends.length), shared: held.some(a => held.some(b => a !== b && a.from < b.to && b.from < a.to)) })
    }
    return out
  }, [rooms, shownSegs])

  return (
    <div className="mg">
      <div className="mg-filters">
        <span className="mg-month">
          <Link prefetch={false} className="ct-chip" href={`/admin/bookings?month=${prev}`} aria-label={`Previous month, ${prevLabel}`}>←</Link>
          <b>{monthLabel}</b>
          <Link prefetch={false} className="ct-chip" href={`/admin/bookings?month=${next}`} aria-label={`Next month, ${nextLabel}`}>→</Link>
        </span>
        <label className="mg-f">Rooms <select className="v4-select" value={group} onChange={e => setGroup(e.target.value)}>
          <option value="">All</option>{groups.filter(g => rooms.some(r => r.group === g)).map(g => <option key={g}>{g}</option>)}
        </select></label>
        <label className="mg-f mg-toggle"><input type="checkbox" checked={requests} onChange={e => setRequests(e.target.checked)} /> Show requests</label>
        <button type="button" className="ct-chip" onClick={() => fold(allFolded ? [...folded].filter(g => !groupsHere.includes(g)) : [...folded, ...groupsHere.filter(g => !folded.has(g))])}>{allFolded ? 'Open all' : 'Fold all'}</button>
        <details className="mg-keybox">
          <summary className="ct-chip"><Icon name="info" size={14} /> Colours and tips</summary>
          <div className="mg-keybox__in">
            <span className="mg-legend" aria-label="Legend">
              {legend.map(st => <span key={st}><i className={`stc-dot ${stc(st)}`} aria-hidden="true" />{STATUS_LABEL[st]}</span>)}
              {requests && segs.some(x => x.request) && <span><i className="mg-key mg-key--request" aria-hidden="true" />?Name: a request, holds nothing</span>}
            </span>
            <p>Click a name to open and change the booking.{ctx.access.admin && segs.some(resizable) ? ' Drag either end of a booked stay to change its dates: the room booking moves with it.' : ''}</p>
          </div>
        </details>
      </div>
      {/* Only while something is happening: it floats, so the calendar doesn't jump */}
      <div className="mg-says" role="status" aria-live="polite">
        {(preview || saving || said) && (
          <p className={`mg-said${said?.tone === 'bad' && !preview ? ' mg-said--bad' : ''}`}>
            {preview && draggingSeg ? <span>{draggingSeg.name}: {dates(draggingSeg.from, draggingSeg.to)} → <b>{dates(preview.from, preview.to)}</b>. Let go to save.</span>
              : saving ? 'Saving…'
              : said && <>{said.text}{said.undo && <button type="button" className="ct-chip" onClick={() => { const u = said.undo!; void save(u.x, u.back, { from: u.x.from, to: u.x.to }, true) }}>Undo</button>}
                <button type="button" className="mg-said__x no-min-height" aria-label="Close" onClick={() => setSaid(null)}><Icon name="x" size={14} /></button></>}
          </p>
        )}
      </div>

      <div className="sh-scroll" ref={scroller} onScroll={e => fitNames(e.currentTarget)} tabIndex={0} aria-label={`Beds night by night, ${rangeLabel}; scroll sideways for more dates`}>
        <div className="mg-grid" style={{ ['--days' as string]: days.length }}>
          <div className="mg-row mg-row--head">
            <span className="mg-room" />
            {days.map((d, i) => {
              const w = new Date(`${d}T12:00:00Z`).getUTCDay()
              const startsMonth = i > 0 && d.endsWith('-01')
              return <span key={d} className={`mg-day${w === 0 || w === 6 ? ' we' : ''}${d === today ? ' now' : ''}${startsMonth ? ' m1' : ''}`} style={{ gridColumn: i + 2 }}>
                {startsMonth && <em>{fmtDate(`${d}T12:00:00Z`, 'month', { timeZone: 'UTC' })}</em>}
                <small>{'SMTWTFS'[w]}</small>{Number(d.slice(8))}
              </span>
            })}
          </div>
          {groupsHere.map(g => {
            const list = rooms.filter(r => r.group === g)
            return (
              <div key={g} className="mg-block">
                <div className="mg-row mg-row--group">
                  <span className="mg-room">
                    <button type="button" className="mg-fold no-min-height" aria-expanded={!folded.has(g)} title={folded.has(g) ? `Show ${g}` : `Fold ${g} away`} onClick={() => toggle(g)}>
                      <Icon name="down" size={14} /><span>{g} <small>{list.length} {list.length === 1 ? 'bed' : 'beds'} · available</small></span>
                    </button>
                  </span>
                  {days.map((d, i) => { const n = free(list, d, false); return <span key={d} className={`mg-n${n === 0 ? ' full' : ''}`} style={{ gridColumn: i + 2 }}>{n}</span> })}
                </div>
                {!folded.has(g) && list.map(r => {
                  const { segs: placed, lines, shared } = lanesOf.get(r.id) ?? { segs: [], lines: 1, shared: false }
                  return (
                    <div key={r.id} className={`mg-row${lines > 1 ? ' mg-row--lines' : ''}`}>
                      <span className="mg-room" title={r.name} style={lines > 1 ? { gridRow: `1 / span ${lines}` } : undefined}>
                        <span>{bedLabel(r.name)}{lines > 1 && <small>{shared ? 'Shared' : `${lines} lines`}</small>}</span>
                      </span>
                      {placed.map(({ x, lane }) => {
                        const { from, to } = spanOf(x)
                        const a = col(from), b = Math.max(a + 1, col(to))
                        const cutL = from < first, cutR = col(to) >= days.length && to > days[days.length - 1]
                        const canDrag = resizable(x)
                        const cls = `mg-bar ${stc(x.status)}${x.request ? ' mg-bar--ask' : ''}${cutL ? ' cut-l' : ''}${cutR ? ' cut-r' : ''}${canDrag ? ' mg-bar--resize' : ''}${drag?.key === x.key ? ' mg-bar--dragging' : ''}${saving && moved?.key === x.key ? ' mg-bar--saving' : ''}${open?.stayId && open.stayId === x.stayId ? ' mg-bar--open' : ''}`
                        const style = { gridColumn: `${a + 2} / ${b + 2}`, gridRow: lane + 1 }
                        // A grip at each end on screen: dragging it moves that day; a click on it opens nothing
                        const grip = (edge: 'from' | 'to') => (
                          <span className={`mg-grip mg-grip--${edge === 'from' ? 'l' : 'r'}`} aria-hidden="true"
                            title={edge === 'from' ? 'Drag to change the arrival day' : 'Drag to change the leaving day'}
                            onPointerDown={grab(x, edge)} onPointerMove={pull} onPointerUp={drop(x)} onPointerCancel={() => setDrag(null)}
                            onClick={e => { e.preventDefault(); e.stopPropagation() }} />
                        )
                        // The name stays in view at the left edge when the bar starts before the dates on screen
                        // (the grip being dragged stays, even past the dates on screen, or it would lose the pointer)
                        const held = (edge: 'from' | 'to') => drag?.key === x.key && drag.edge === edge
                        const label = <>{canDrag && (!cutL || held('from')) && grip('from')}<span className="mg-name">{x.request ? '?' : ''}{x.name}</span>{canDrag && (!cutR || held('to')) && grip('to')}</>
                        const who = x.rowKey ? rows.find(rr => rr.key === x.rowKey) : undefined
                        if (who) return <button key={x.key} type="button" className={cls} style={style} title={x.title} onClick={() => setOpen({ key: who.key, stayId: x.stayId, row: who })}>{label}</button>
                        return x.stayId ? <Link prefetch={false} key={x.key} href={`/admin/stays/${x.stayId}`} className={cls} style={style} title={x.title}>{label}</Link> : <span key={x.key} className={cls} style={style} title={x.title}>{label}</span>
                      })}
                    </div>
                  )
                })}
              </div>
            )
          })}
          <div className="mg-row mg-row--sum">
            <span className="mg-room">Available beds{group ? `: ${group}` : ''}</span>
            {days.map((d, i) => <span key={d} className="mg-n" style={{ gridColumn: i + 2 }}>{free(rooms.filter(r => !group || r.group === group), d, false)}</span>)}
          </div>
          {requests && (
            <div className="mg-row mg-row--sum">
              <span className="mg-room">Available if requests book</span>
              {days.map((d, i) => <span key={d} className="mg-n" style={{ gridColumn: i + 2 }}>{free(rooms.filter(r => !group || r.group === group), d, true)}</span>)}
            </div>
          )}
        </div>
      </div>

      {requests && (
        <Fold id="losing" className="ct-sec mg-lose" title="Requests that would lose their bed" count={losing.length}>
          {losing.length === 0 ? <p className="sty-quiet">None from {rangeLabel}: every request&apos;s bed is still available on its nights.</p> : (
            <ul>{losing.map(x => (
              <li key={x.key}>{x.stayId ? <Link prefetch={false} href={`/admin/stays/${x.stayId}`}>{x.name}</Link> : x.name} · {x.dates} · {x.room}: the bed is booked on some of those nights. Offer another bed, or other dates.</li>
            ))}</ul>
          )}
        </Fold>
      )}
      {row && <PersonPanel key={open?.stayId ?? open?.key} docked r={row} ctx={ctx} stayId={open?.stayId ?? undefined} onClose={() => setOpen(null)} />}
    </div>
  )
}
