'use client'

/**
 * Bookings' Calendar, made clear (Sonia, 28 Nov: "the bookings - the way it is organized doesn't really make sense to
 * me with the filtering"): one filter row (month arrows · room type · Show requests · Fold all · the colours and tips
 * behind a button), then a month with one row per bed, grouped by kind of room (a group folds away under its line) with free beds per night, bars in their
 * status's colour. A bar opens the person in the same side panel as People.
 *
 * Admins change it where it stands (Roux, 28 Dec 2026): drag a bar to another room (the window asks: the whole stay, or
 * from a day, so one stay can go room, then room, then room), along its own row to move its dates, or an end to change
 * one of them; between two rooms the end is the day they change. On a phone press and hold a bar, then drag. Every
 * drop asks first (RoomPlan.tsx) and can be undone. A free night opens "Add someone" (AddPerson.tsx). Someone booked or
 * here without a room waits in "No room yet" on top.
 *
 * Splitting a stay and seeing what fits (Roux, 29 Dec 2026): "Split a stay" turns a press on a bar into a cut on that
 * day; the two parts then move on their own, and nothing is saved until one is dropped and confirmed. While a bar is up,
 * every room shows its nights: free, shared or taken, with who is there and the gaps in words (RoomFit.tsx). Dragging is never the only way: the side panel has the same window.
 *
 * A retreat stands in its own row on top, with who has the place in words; when it's only them, its nights are shaded in
 * every room (Retreats.tsx).
 */
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '@/core/components/v4'
import { addDays, dates, day } from '../lib/show'
import { KIND } from '../lib/retreats'
import { ahead, fitIn, planEdge, planShift, samePlan, worst, type InRoom, type Leg, type Stretch } from '../lib/rooms'
import { EARLY, STATUS_LABEL, STATUSES, type Stage, type Status } from '../lib/stages'
import { AddPerson } from './AddPerson'
import type { ContactRow } from './contacts-server'
import type { GuestType } from '../lib/guest-type'
import type { Ctx } from './ContactsTable'
import { Fold } from './Fold'
import { PersonPanel } from './PersonPanel'
import { MoveDialog, type MoveStart, type Mover } from './RoomPlan'
import { FitTag, FitWords, gaps, GapWords } from './RoomFit'
import { KindTag, RetreatChips, RetreatDialog, RetreatForm, type RetreatView } from './Retreats'
import { setRooms, undoAdd } from './rooms-client'
import { stc } from './status-ui'
import { useKept } from './use-kept'
import '../sheets.css'
import '../status.css'
import { fmtDate } from '@/core/lib/format'
import { tr } from '@/core/i18n/current'

export interface CalSeg { key: string; itemId: string; from: string; to: string; request: boolean; name: string; title: string; status: Status; stayId: string | null; rowKey: string | null; stage: Stage | null; legs: Leg[]; leg: number
  /** One of the two parts of a bar that is cut here, not saved yet */
  piece?: 'a' | 'b' }

/** The stays an admin can move: booked, from Approved to On site, and requests, which only name a room until Approve */
const MOVABLE: Stage[] = [...EARLY, 'waiting_list', 'confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site']
/** Drawn where the beds are, for people without one (SheetViews) */
const NO_ROOM = ''
/** An end being dragged, or a whole bar: `over` is the room under the finger, `by` the days along its own row */
type Drag = { key: string; edge: 'from' | 'to'; x0: number; cell: number; delta: number }
type Lift = { key: string; night: string; over: string | null; by: number }
type Said = { tone: 'good' | 'bad'; text: string; undo?: () => void }
/** How far a mouse goes before a click is a drag; how long a finger rests before it lifts a bar (less is a scroll) */
const SLOP = 6, HOLD_MS = 350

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

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** The name beside the pointer: above a finger, which would hide it, and never off the screen */
function place(g: HTMLElement | null, p: { px: number; py: number; touch: boolean } | null) {
  if (g && p) g.style.transform = `translate(${Math.max(8, Math.min(p.px + 12, window.innerWidth - g.offsetWidth - 8))}px, ${p.touch ? Math.max(8, p.py - g.offsetHeight - 26) : Math.min(p.py + 14, window.innerHeight - g.offsetHeight - 8)}px)`
}

/** A bar in two: the icon of "Split a stay" */
const CutMark = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M9 8H5a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h4M15 8h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4M12 4v3M12 10.5v3M12 17v3" /></svg>

export function CalendarBoard({ monthLabel, rangeLabel, prev, next, prevLabel, nextLabel, days, today, rooms, groups, segs, losing, rows, ctx, retreats }: {
  month?: string; monthLabel: string; rangeLabel: string; prev: string; next: string; prevLabel: string; nextLabel: string
  days: string[]; today: string; rooms: { id: string; name: string; group: string; capacity: number }[]; groups: string[]
  segs: CalSeg[]; losing: { key: string; name: string; dates: string; room: string; stayId: string | null }[]
  rows: ContactRow[]; ctx: Ctx; retreats: RetreatView[]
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
  // "Split a stay": the next press on a bar cuts it. The cut lives only here until one of the parts is moved
  const [cutting, setCutting] = useState(false)
  const [cut, setCut] = useState<{ key: string; day: string } | null>(null)
  const [aim, setAim] = useState<{ key: string; day: string } | null>(null)
  const cutSeg = cut ? segs.find(x => x.key === cut.key && x.from < cut.day && cut.day < x.to) : undefined
  const drawn = useMemo(() => (cut ? shownSegs.flatMap((x): CalSeg[] => (x.key === cut.key && x.from < cut.day && cut.day < x.to
    ? [{ ...x, key: `${x.key}|a`, to: cut.day, piece: 'a' }, { ...x, key: `${x.key}|b`, from: cut.day, piece: 'b' }] : [x])) : shownSegs), [shownSegs, cut])
  const beds = useMemo(() => segs.filter(x => !x.request && x.itemId && x.stage !== 'left').map((x): InRoom => ({ item: x.itemId, from: x.from, to: x.to, stayId: x.stayId, name: x.name })), [segs])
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

  // ── Changing it where it stands (admins) ──
  const router = useRouter()
  const [drag, setDrag] = useState<Drag | null>(null)
  const [lift, setLift] = useState<Lift | null>(null)
  const [ask, setAsk] = useState<{ who: Mover; start: MoveStart } | null>(null)
  const [adding, setAdding] = useState<{ item?: string; day?: string; out?: string; type?: GuestType } | null>(null)
  // The retreat whose window is open (its key: the lists follow the page when it's read again), or being changed ('' = a new one)
  const [retreat, setRetreat] = useState<{ key: string; edit?: boolean } | null>(null)
  const shownRetreat = retreat?.key ? retreats.find(r => r.key === retreat.key) : undefined
  const retreatsHere = retreats.filter(r => r.from <= days[days.length - 1] && r.to > first)
  /** The retreat that has every room on this night */
  const wholeOn = (n: string) => retreatsHere.find(r => r.whole && r.from <= n && n < r.to)
  // Two on the same days: a line each
  const retreatLanes = useMemo(() => {
    const ends: string[] = []
    return new Map(retreats.map(r => { let i = ends.findIndex(e => e <= r.from); if (i < 0) i = ends.length; ends[i] = r.to; return [r.key, i] }))
  }, [retreats])
  const isGuest = (stayId: string) => retreats.some(r => r.guests.some(g => g.stayId === stayId))
  const [said, setSaid] = useState<Said | null>(null)
  const [saving, setSaving] = useState(false)
  const ghost = useRef<HTMLDivElement>(null)
  // The press before it is a drag, and the last place of the finger, which moves faster than the screen is drawn
  const press = useRef<{ x: CalSeg; el: HTMLElement; id: number; x0: number; y0: number; px: number; py: number; cell: number; night: string; timer?: ReturnType<typeof setTimeout>; lifted: boolean; touch: boolean; roll?: number } | null>(null)
  const dropped = useRef(false)
  const movable = (x: CalSeg) => ctx.access.admin && !!x.stayId && !!x.stage && MOVABLE.includes(x.stage) && x.legs.length > 0 && (!x.piece || !!moving(x))
  const isHere = (x: CalSeg) => x.stage === 'on_site' && x.legs[0].from < today
  /** The nights a drop in another room would move, as the window opens filled in */
  const moving = (x: CalSeg) => ahead({ from: x.from, to: x.to }, isHere(x), today)
  /** The days a bar can be cut on: a night on each side, and nothing already slept */
  const cutRange = (x: CalSeg) => {
    const lo = addDays(x.from, 1), hi = addDays(x.to, -1)
    return { lo: isHere(x) && lo < today ? today : lo, hi }
  }
  const canCut = (x: CalSeg) => !x.request && !x.piece && movable(x) && cutRange(x).lo <= cutRange(x).hi
  /** The line between two days nearest to a point */
  const cutNear = (x: CalSeg, clientX: number) => {
    const day0 = scroller.current?.querySelector<HTMLElement>('.mg-row--head .mg-day')?.getBoundingClientRect(), { lo, hi } = cutRange(x)
    const d = day0 ? addDays(first, Math.round((clientX - day0.left) / day0.width)) : lo
    return d < lo ? lo : d > hi ? hi : d
  }
  const askPart = (x: CalSeg, item?: string | null) => {
    const span = moving(x)
    if (span) setAsk({ who: mover(x), start: { kind: 'move', item, span: { ...span, edge: x.piece === 'a' ? 'to' : 'from' } } })
  }
  const mover = (x: CalSeg): Mover => ({ stayId: x.stayId!, name: x.name, stage: x.stage!, legs: x.legs })
  const cellWidth = () => scroller.current?.querySelector<HTMLElement>('.mg-row--head .mg-day')?.getBoundingClientRect().width || 32
  /** The night under a point of the grid */
  const nightAt = (clientX: number) => {
    const day0 = scroller.current?.querySelector<HTMLElement>('.mg-row--head .mg-day')?.getBoundingClientRect()
    return day0 ? addDays(first, Math.max(0, Math.min(days.length - 1, Math.floor((clientX - day0.left) / day0.width)))) : first
  }
  const edgePlan = (x: CalSeg, d: Drag) => planEdge(x.legs, x.leg, d.edge, addDays(d.edge === 'from' ? x.from : x.to, d.delta), x.stage === 'on_site' ? today : undefined)
  const dragSeg = drag?.delta ? segs.find(x => x.key === drag.key) : undefined
  const dragPlan = dragSeg && drag ? edgePlan(dragSeg, drag) : null
  const liftSeg = lift ? drawn.find(x => x.key === lift.key) : undefined
  const liftPlan = liftSeg && lift?.by ? planShift(liftSeg.legs, lift.by) : null
  /** Where a bar is drawn: moved while it, or the room beside it in the same stay, is being dragged */
  const spanOf = (x: CalSeg) => {
    if (x.piece) return { from: x.from, to: x.to }
    const plan = x.stayId && x.stayId === dragSeg?.stayId ? dragPlan : x.stayId && x.stayId === liftSeg?.stayId ? liftPlan : null
    return plan?.[x.leg] ?? { from: x.from, to: x.to }
  }
  // What the drag would mean in each room: the moved nights when it goes to another one, else the new dates where they are
  const away = !!lift && !!liftSeg && lift.over !== liftSeg.itemId
  const liftSpan = liftSeg ? moving(liftSeg) : null
  const trial = (roomId: string): Stretch[] => {
    const capacity = rooms.find(r => r.id === roomId)?.capacity ?? 1
    if (!roomId) return []
    if (lift && liftSeg && !liftPlan) return liftSpan && roomId !== liftSeg.itemId ? fitIn(roomId, liftSpan.from, liftSpan.to, liftSeg.stayId, beds, capacity) : []
    const plan = dragPlan ?? liftPlan, whose = dragSeg ?? liftSeg
    return plan && whose ? plan.filter(l => l.item === roomId).flatMap(l => fitIn(roomId, l.from, l.to, whose.stayId, beds, capacity)).filter(x => x.fit !== 'free') : []
  }
  // The new dates run into someone, in whichever of their rooms
  const datesClash = (dragPlan ?? liftPlan)?.map(l => l.item).filter((x, i, a): x is string => !!x && a.indexOf(x) === i).flatMap(trial) ?? []
  const done = (text: string, undo?: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setAsk(null); setAdding(null); setRetreat(null); setCut(null); setCutting(false)
    setSaid({ tone: 'good', text, undo: undo && (() => {
      setSaving(true); setSaid(null)
      void undo().then(r => { setSaving(false); setSaid(r.ok ? { tone: 'good', text: 'Put back as it was' } : { tone: 'bad', text: `Not undone: ${r.error}` }); router.refresh() })
    }) })
    router.refresh()
  }

  // An end: its day follows the pointer, the window asks when it is let go
  const grab = (x: CalSeg, edge: 'from' | 'to') => (e: React.PointerEvent<HTMLSpanElement>) => {
    e.stopPropagation()
    if (e.button !== 0 || saving) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setSaid(null)
    setDrag({ key: x.key, edge, x0: e.clientX, cell: cellWidth(), delta: 0 })
  }
  const pull = (e: React.PointerEvent) => {
    if (!drag) return
    e.stopPropagation()
    const delta = Math.round((e.clientX - drag.x0) / drag.cell)
    if (delta !== drag.delta) setDrag({ ...drag, delta })
  }
  const drop = (x: CalSeg) => (e: React.PointerEvent) => {
    if (!drag) return
    e.stopPropagation()
    const next = drag.delta ? edgePlan(x, drag) : x.legs
    setDrag(null)
    if (!samePlan(next, x.legs)) setAsk({ who: mover(x), start: { kind: 'plan', next } })
  }

  // The whole bar. The ghost under the finger and the rolling at the edges run outside React; the screen is drawn
  // again only when the room or the day under it changes
  function under(p: { x: CalSeg; px: number; py: number; x0: number; cell: number }) {
    // The row under everything that floats over it (this line, the assistant's button)
    const rowEl = document.elementsFromPoint(p.px, p.py).map(el => el.closest<HTMLElement>('[data-room]')).find(el => el)
    const over = rowEl ? rowEl.dataset.room! : null
    // A part of a cut stay goes to another room; its dates move with the whole
    return { over, by: over === p.x.itemId && !p.x.piece ? Math.round((p.px - p.x0) / p.cell) : 0 }
  }
  function track() {
    const p = press.current
    if (!p?.lifted) return
    place(ghost.current, p)
    const { over, by } = under(p)
    setLift(l => (l && (l.over !== over || l.by !== by) ? { ...l, over, by } : l))
  }
  function roll() {
    const p = press.current, box = scroller.current
    if (!p?.lifted || !box) return
    const r = box.getBoundingClientRect(), near = 44, room = box.querySelector<HTMLElement>('.mg-row--head .mg-room')?.offsetWidth ?? 0
    // The phone's tabs cover the last rows: roll before the finger is on them
    const tabs = document.querySelector('.v4-tabbar')?.getBoundingClientRect()
    const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, tabs?.height ? tabs.top : window.innerHeight)
    const dy = p.py < top + near ? -10 : p.py > bottom - near ? 10 : 0
    const dx = p.px < r.left + room ? -8 : p.px > Math.min(r.right, window.innerWidth) - near ? 8 : 0
    // The grid first, then whatever it stands in: on a phone the page scrolls inside the portal's frame, not the window
    if (dy) for (let el: HTMLElement | null = box; el; el = el.parentElement) { const was = el.scrollTop; el.scrollTop += dy; if (el.scrollTop !== was) break }
    if (dx) { const was = box.scrollLeft; box.scrollLeft += dx; p.x0 -= box.scrollLeft - was }
    if (dx || dy) track()
    p.roll = requestAnimationFrame(roll)
  }
  function pickUp() {
    const p = press.current
    if (!p || p.lifted) return
    p.lifted = true
    try { p.el.setPointerCapture(p.id) } catch { /* let go in the meantime */ }
    if (p.timer) { clearTimeout(p.timer); navigator.vibrate?.(12) }
    setSaid(null)
    setLift({ key: p.x.key, night: p.night, over: p.x.itemId, by: 0 })
    p.roll = requestAnimationFrame(() => { track(); roll() })
  }
  function letGo() {
    const p = press.current
    if (p?.timer) clearTimeout(p.timer)
    if (p?.roll) cancelAnimationFrame(p.roll)
    press.current = null
    setLift(null)
  }
  const hold = (x: CalSeg) => (e: React.PointerEvent<HTMLElement>) => {
    dropped.current = false
    if (e.button !== 0 || saving || cutting || !movable(x)) return
    const p = { x, el: e.currentTarget, id: e.pointerId, x0: e.clientX, y0: e.clientY, px: e.clientX, py: e.clientY, cell: cellWidth(), night: nightAt(e.clientX), lifted: false, touch: e.pointerType !== 'mouse' }
    press.current = e.pointerType === 'mouse' ? p : { ...p, timer: setTimeout(pickUp, HOLD_MS) }
  }
  const carry = (e: React.PointerEvent) => {
    const p = press.current
    if (!p || e.pointerId !== p.id) return
    p.px = e.clientX; p.py = e.clientY
    if (p.lifted) return track()
    if (Math.hypot(p.px - p.x0, p.py - p.y0) < SLOP) return
    // A finger that moves before the bar is up is scrolling
    if (p.timer) letGo()
    else pickUp()
  }
  const putDown = (e: React.PointerEvent) => {
    const p = press.current
    if (!p || e.pointerId !== p.id) return
    // Read where it is let go, not where the screen was last drawn: a quick drop is one too
    const was = p.lifted ? under(p) : null
    letGo()
    if (!p.lifted) return
    dropped.current = true
    if (!was || was.over === null) return
    if (was.over !== p.x.itemId && p.x.piece) askPart(p.x, was.over || null)
    else if (was.over !== p.x.itemId) setAsk({ who: mover(p.x), start: { kind: 'move', item: was.over || null, leg: p.x.legs.length > 1 ? p.x.leg : undefined, day: p.night } })
    else if (was.by) setAsk({ who: mover(p.x), start: { kind: 'plan', next: planShift(p.x.legs, was.by) } })
  }
  // It says more over another room: put again where it fits
  useLayoutEffect(() => place(ghost.current, press.current), [lift])
  const roomShort = (id: string | null) => (id === null ? null : id === NO_ROOM ? 'No room yet' : rooms.find(r => r.id === id)?.name ?? null)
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
  useLayoutEffect(() => fitNames(scroller.current), [drawn, group, kept])
  // While a bar is up the page under the finger stays still, and a long press opens no menu; Escape puts it back
  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const still = (e: Event) => { if (press.current?.lifted) e.preventDefault() }
    const menu = (e: Event) => { if (press.current) e.preventDefault() }
    const esc = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (press.current) { dropped.current = true; letGo() } else { setCutting(false); setAim(null) } }
    box.addEventListener('touchmove', still, { passive: false })
    box.addEventListener('contextmenu', menu)
    window.addEventListener('keydown', esc)
    return () => { box.removeEventListener('touchmove', still); box.removeEventListener('contextmenu', menu); window.removeEventListener('keydown', esc) }
  }, [])
  // Each bed's bars on as many lines as they need: a shared room (a bed for 2) or a request over a booking gets a
  // second line under the room, instead of a line with no room name running under the sticky room column
  const lanesOf = useMemo(() => {
    const out = new Map<string, { segs: { x: CalSeg; lane: number }[]; lines: number; shared: boolean }>()
    for (const r of [{ id: NO_ROOM }, ...rooms]) {
      const mine = drawn.filter(x => x.itemId === r.id).sort((a, b) => Number(a.request) - Number(b.request) || a.from.localeCompare(b.from))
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
  }, [rooms, drawn])

  /** Free beds on a night. None for anyone else while a retreat has the whole place */
  const count = (d: string, i: number, n: number, cls = '') => {
    const whose = wholeOn(d)
    return <span key={d} className={`mg-n${whose ? ' rt-n' : cls}`} title={whose?.title} style={{ gridColumn: i + 2 }}>{whose ? '–' : n}</span>
  }

  /** One bed's nights: its bars, and free nights an admin clicks to add someone */
  function bedRow(id: string, name: string) {
    const { segs: placed, lines, shared } = lanesOf.get(id) ?? { segs: [], lines: 1, shared: false }
    const canAdd = ctx.access.admin && id !== NO_ROOM && !cutting
    const around = lift?.over === id && away && id && liftSpan && liftSeg ? gaps(id, liftSpan.from, liftSpan.to, liftSeg.stayId!, beds) : null
    // The empty nights it would leave on either side, in the room under the finger
    const holes = around && liftSpan ? [around.before && { from: around.before.to, to: liftSpan.from }, around.after && { from: liftSpan.to, to: around.after.from }].filter(x => x !== null) : []
    const fits = trial(id), fit = lift && !liftPlan && fits.length ? worst(fits) : null
    return (
      <div key={id} data-room={id} className={`mg-row${lines > 1 ? ' mg-row--lines' : ''}${canAdd ? ' mg-row--add' : ''}${lift?.over === id && liftSeg?.itemId !== id ? ` mg-row--over${fit ? ` mg-row--${fit}` : ''}` : ''}`}
        onClick={canAdd ? e => { if (e.target === e.currentTarget && !dropped.current) setAdding({ item: id, day: nightAt(e.clientX) }); dropped.current = false } : undefined}>
        <span className="mg-room" title={name} style={lines > 1 ? { gridRow: `1 / span ${lines}` } : undefined}>
          <span>{bedLabel(name)}{lines > 1 && name && <small>{shared ? 'Shared' : `${lines} lines`}</small>}</span>
          {fit && <FitTag fit={fit} />}
        </span>
        {[...holes.map(x => ({ ...x, fit: 'gap' })), ...fits].map(x => { const a = col(x.from), b = col(x.to); return a < b && <span key={`fit${x.from}`} className={`mg-fit mg-fit--${x.fit}`} aria-hidden="true" style={{ gridColumn: `${a + 2} / ${b + 2}`, gridRow: `1 / span ${lines}` }} /> })}
        {placed.map(({ x, lane }) => {
          const { from, to } = spanOf(x)
          const a = col(from), b = Math.max(a + 1, col(to))
          const cutL = from < first, cutR = col(to) >= days.length && to > days[days.length - 1]
          const canDrag = movable(x)
          // A room change inside the stay: the bar is straight there, so it reads as going on in another room
          const goesOn = x.piece === 'a' || x.leg < x.legs.length - 1, cameFrom = x.piece === 'b' || x.leg > 0
          const cuttable = cutting && canCut(x)
          const cls = `mg-bar ${stc(x.status)}${x.request ? ' mg-bar--ask' : ''}${cutL ? ' cut-l' : ''}${cutR ? ' cut-r' : ''}${goesOn ? ' mg-bar--on' : ''}${cameFrom ? ' mg-bar--came' : ''}${canDrag && !cutting ? ' mg-bar--resize mg-bar--move' : ''}${x.piece ? ` mg-bar--piece mg-bar--piece-${x.piece}` : ''}${cutting ? cuttable ? ' mg-bar--cuttable' : ' mg-bar--nocut' : ''}${drag?.key === x.key ? ' mg-bar--dragging' : ''}${lift?.key === x.key ? ' mg-bar--lifted' : ''}${open?.stayId && open.stayId === x.stayId ? ' mg-bar--open' : ''}`
          const style = { gridColumn: `${a + 2} / ${b + 2}`, gridRow: lane + 1 }
          // A grip at each end on screen: dragging it moves that day; a click on it opens nothing
          const grip = (edge: 'from' | 'to') => (
            <span className={`mg-grip mg-grip--${edge === 'from' ? 'l' : 'r'}`} aria-hidden="true"
              title={edge === 'from' ? (cameFrom ? 'Drag to change the day they move here' : 'Drag to change the arrival day') : goesOn ? 'Drag to change the day they move on' : 'Drag to change the leaving day'}
              onPointerDown={grab(x, edge)} onPointerMove={pull} onPointerUp={drop(x)} onPointerCancel={() => setDrag(null)}
              onClick={e => { e.preventDefault(); e.stopPropagation() }} />
          )
          // The name stays in view at the left edge when the bar starts before the dates on screen
          // (the grip being dragged stays, even past the dates on screen, or it would lose the pointer)
          const held = (edge: 'from' | 'to') => drag?.key === x.key && drag.edge === edge
          const grips = canDrag && !x.request && !x.piece && !cutting
          const label = <>{grips && (!cutL || held('from')) && grip('from')}<span className="mg-name">{x.request ? '?' : ''}{x.name}</span>{grips && (!cutR || held('to')) && grip('to')}
            {cuttable && aim?.key === x.key && <span className="mg-cutline" aria-hidden="true" style={{ left: `${((col(aim.day) - a) / (b - a)) * 100}%` }} />}</>
          const who = x.rowKey ? rows.find(rr => rr.key === x.rowKey) : undefined
          const moves = canDrag ? { onPointerDown: hold(x), onPointerMove: carry, onPointerUp: putDown, onPointerCancel: letGo } : {}
          const aims = cuttable ? { onPointerMove: (e: React.PointerEvent) => { const d = cutNear(x, e.clientX); if (aim?.key !== x.key || aim.day !== d) setAim({ key: x.key, day: d }) }, onPointerLeave: () => setAim(null) } : {}
          // The click that ends a drag opens nothing
          const click = (e: React.MouseEvent, go?: () => void) => { if (dropped.current) { e.preventDefault(); dropped.current = false; return }
            if (!cutting) return go?.()
            e.preventDefault()
            if (!canCut(x)) return setSaid({ tone: 'bad', text: `${x.name} has no day left to split on. Pick a longer stay.` })
            // From the keyboard there is no point under a pointer: in the middle, then − and +
            const { lo, hi } = cutRange(x)
            setCut({ key: x.key, day: e.detail === 0 ? addDays(lo, Math.floor((Date.parse(hi) - Date.parse(lo)) / 172800000)) : cutNear(x, e.clientX) })
            setCutting(false); setAim(null); setSaid(null)
          }
          if (who) return <button key={x.key} type="button" className={cls} style={style} title={cutting ? undefined : x.title} {...moves} {...aims} onClick={e => click(e, () => setOpen({ key: who.key, stayId: x.stayId, row: who }))}>{label}</button>
          return x.stayId ? <Link prefetch={false} key={x.key} href={`/admin/stays/${x.stayId}`} draggable={false} className={cls} style={style} title={cutting ? undefined : x.title} {...moves} {...aims} onClick={e => click(e)}>{label}</Link> : <span key={x.key} className={cls} style={style} title={x.title}>{label}</span>
        })}
      </div>
    )
  }

  return (
    <div className={`mg${lift ? ' mg--lifting' : ''}${cutting ? ' mg--cutting' : ''}${cutSeg ? ' mg--cut' : ''}`}>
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
        {ctx.access.admin && <button type="button" className="ct-chip ct-chip--go mg-add" onClick={() => setAdding({})}><Icon name="plus" size={14} /> Add someone</button>}
        {ctx.access.admin && <button type="button" className={`ct-chip mg-add${cutting ? ' on' : ''}`} aria-pressed={cutting} onClick={() => { setCut(null); setAim(null); setSaid(null); setCutting(!cutting) }}><CutMark /> Split a stay</button>}
        {ctx.access.admin && <button type="button" className="ct-chip mg-add" onClick={() => setRetreat({ key: '', edit: true })}><Icon name="lock" size={14} /> Add a retreat</button>}
        <details className="mg-keybox">
          <summary className="ct-chip"><Icon name="info" size={14} /> Colours and tips</summary>
          <div className="mg-keybox__in">
            <span className="mg-legend" aria-label="Legend">
              {legend.map(st => <span key={st}><i className={`stc-dot ${stc(st)}`} aria-hidden="true" />{STATUS_LABEL[st]}</span>)}
              {requests && segs.some(x => x.request) && <span><i className="mg-key mg-key--request" aria-hidden="true" />?Name: a request, holds nothing</span>}
            </span>
            <p>Click a name to open and change the booking.{ctx.access.admin ? ' Drag a name to another room, for the whole stay or from a day; along its row to move the dates; an end to change one of them (on a phone, press and hold first). “Split a stay” cuts one in two where you press, so each part can go to its own room. While you drag, green nights are free, yellow ones would be shared and striped red ones are taken. Click a free night to add someone. It always asks before it saves.' : ''}</p>
          </div>
        </details>
      </div>
      <RetreatChips list={retreats} onOpen={r => setRetreat({ key: r.key })} />
      {/* Only while something is happening: it floats, so the calendar doesn't jump */}
      <div className="mg-says" role="status" aria-live="polite">
        {(dragPlan || lift || saving || said || cutting || cutSeg) && (
          <p className={`mg-said${said?.tone === 'bad' && !dragPlan && !lift ? ' mg-said--bad' : ''}`}>
            {dragPlan && dragSeg ? <>{dragSeg.legs.length > 1 && dragPlan[0].from === dragSeg.legs[0].from && dragPlan[dragPlan.length - 1].to === dragSeg.legs[dragSeg.legs.length - 1].to
              ? <span>{dragSeg.name} changes rooms on <b>{day(drag!.edge === 'from' ? dragPlan[dragSeg.leg].from : dragPlan[dragSeg.leg].to)}</b></span>
              : <span>{dragSeg.name}: {dates(dragSeg.legs[0].from, dragSeg.legs[dragSeg.legs.length - 1].to)} → <b>{dates(dragPlan[0].from, dragPlan[dragPlan.length - 1].to)}</b></span>}{datesClash.length > 0 && <FitWords list={datesClash} />}</>
              : lift && liftSeg ? (
                liftPlan ? <><span>{liftSeg.name}: → <b>{dates(liftPlan[0].from, liftPlan[liftPlan.length - 1].to)}</b></span>{datesClash.length > 0 && <FitWords list={datesClash} />}</>
                : away && lift.over !== null ? <><span>{liftSeg.name} → <b>{roomShort(lift.over)}</b>{liftSpan && <>, {dates(liftSpan.from, liftSpan.to)}</>}</span>
                  {lift.over && liftSpan && <><FitWords list={trial(lift.over)} /><GapWords item={lift.over} from={liftSpan.from} to={liftSpan.to} stayId={liftSeg.stayId!} beds={beds} /></>}</>
                : <span>{liftSeg.name}: {liftSeg.piece ? 'drag this part to another room' : 'drag to another room, or along the row for other dates'}</span>)
              : saving ? 'Saving…'
              : said ? <>{said.text}{said.undo && <button type="button" className="ct-chip" onClick={said.undo}>Undo</button>}
                <button type="button" className="mg-said__x no-min-height" aria-label="Close" onClick={() => setSaid(null)}><Icon name="x" size={14} /></button></>
              : cutSeg && cut ? <>
                <span className="mg-step"><span>{cutSeg.name} is split on</span>
                  <button type="button" aria-label="A day earlier" disabled={cut.day <= cutRange(cutSeg).lo} onClick={() => setCut({ ...cut, day: addDays(cut.day, -1) })}>−</button>
                  <b>{day(cut.day)}</b>
                  <button type="button" aria-label="A day later" disabled={cut.day >= cutRange(cutSeg).hi} onClick={() => setCut({ ...cut, day: addDays(cut.day, 1) })}>+</button></span>
                <span className="mg-parts"><span>Drag a part to its room, or pick one for</span>
                  {drawn.filter(x => x.piece && x.stayId === cutSeg.stayId && moving(x)).map(x => <button key={x.key} type="button" className="ct-chip" onClick={() => askPart(x)}>{dates(moving(x)!.from, moving(x)!.to)}</button>)}
                  <button type="button" className="ct-chip" onClick={() => setCut(null)}>Don’t split</button></span></>
              : cutting && <><span>{aim ? <>Split on <b>{day(aim.day)}</b></> : 'Press a stay on the day it should be split'}</span>
                <button type="button" className="ct-chip" onClick={() => { setCutting(false); setAim(null) }}>Cancel</button></>}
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
                <small>{tr(WEEKDAYS[w])[0].toUpperCase()}</small>{Number(d.slice(8))}
              </span>
            })}
          </div>
          {retreatsHere.length > 0 && (
            <div className="mg-row mg-row--rt">
              <span className="mg-room" style={{ gridRow: `1 / span ${Math.max(...retreatsHere.map(r => retreatLanes.get(r.key) ?? 0)) + 1}` }}><span>Retreats</span></span>
              {retreatsHere.map(r => (
                <button key={r.key} type="button" className={`rt-bar rt-bar--${r.status} rt-k--${r.kind}${r.from < first ? ' cut-l' : ''}`} style={{ gridColumn: `${col(r.from) + 2} / ${Math.max(col(r.from) + 1, col(r.to)) + 2}`, gridRow: (retreatLanes.get(r.key) ?? 0) + 1 }}
                  title={`${r.title} · ${dates(r.from, r.last)} · ${tr(KIND[r.kind].label)}`} onClick={() => setRetreat({ key: r.key })}>
                  <span><span translate="no">{r.title}</span><KindTag kind={r.kind} /></span>
                </button>
              ))}
            </div>
          )}
          {retreatsHere.filter(r => r.whole).map(r => <span key={r.key} className={`rt-shade rt-shade--${r.status}`} aria-hidden="true" style={{ ['--from' as string]: col(r.from), ['--nights' as string]: col(r.to) - col(r.from) }} />)}
          {/* People booked or here with no room: on top until they're dragged onto one */}
          {!group && (lanesOf.get(NO_ROOM)?.segs.length || lift) ? (
            <div className="mg-block">
              <div className="mg-row mg-row--group mg-row--none"><span className="mg-room"><span>No room yet</span></span></div>
              {bedRow(NO_ROOM, '')}
            </div>
          ) : null}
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
                  {days.map((d, i) => { const n = free(list, d, false); return count(d, i, n, n === 0 ? ' full' : '') })}
                </div>
                {!folded.has(g) && list.map(r => bedRow(r.id, r.name))}
              </div>
            )
          })}
          <div className="mg-row mg-row--sum">
            <span className="mg-room">Available beds{group ? `: ${group}` : ''}</span>
            {days.map((d, i) => count(d, i, free(rooms.filter(r => !group || r.group === group), d, false)))}
          </div>
          {requests && (
            <div className="mg-row mg-row--sum">
              <span className="mg-room">Available if requests book</span>
              {days.map((d, i) => count(d, i, free(rooms.filter(r => !group || r.group === group), d, true)))}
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
      {lift && liftSeg && <div ref={ghost} className={`mg-ghost ${stc(liftSeg.status)}`} aria-hidden="true">{liftSeg.name}<small>{liftPlan ? dates(liftPlan[0].from, liftPlan[liftPlan.length - 1].to) : away ? roomShort(lift.over) : liftSeg.piece ? dates(liftSeg.from, liftSeg.to) : null}</small>
        {away && lift.over && liftSpan && <FitWords list={trial(lift.over)} />}{liftPlan && datesClash.length > 0 && <FitWords list={datesClash} />}</div>}
      {ask && <MoveDialog who={ask.who} start={ask.start} today={today} retreats={isGuest(ask.who.stayId) ? undefined : retreats} onClose={() => setAsk(null)} onDone={d => done(d.text, () => setRooms(d.stayId, d.was, true))} />}
      {adding && <AddPerson start={adding} today={today} retreats={retreats} onClose={() => setAdding(null)} onDone={d => done(d.text, () => undoAdd(d.stayId))} />}
      {shownRetreat && !retreat?.edit && <RetreatDialog r={shownRetreat} admin={ctx.access.admin} onClose={() => setRetreat(null)} onEdit={() => setRetreat({ key: shownRetreat.key, edit: true })} onSaved={done}
        onAdd={() => { setRetreat(null); setAdding({ day: shownRetreat.from, out: shownRetreat.last > shownRetreat.from ? shownRetreat.last : shownRetreat.to, type: 'event' }) }} />}
      {retreat?.edit && (shownRetreat || !retreat.key) && <RetreatForm r={shownRetreat ?? null} all={retreats} onClose={() => setRetreat(null)} onSaved={done} />}
    </div>
  )
}
