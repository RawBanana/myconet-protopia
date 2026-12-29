'use client'

/**
 * Does someone fit in a room, said the same way while a bar is dragged on the calendar and in the window that asks
 * (Roux, 29 Dec 2026: show whether they share the room, a clash and the gaps): in words, and as a drawing of the nights,
 * room by room. Colour never says it alone: a clash is also striped and named.
 */
import type { ReactNode } from 'react'
import { addDays, dates, day, daysBetween } from '../lib/show'
import { fitIn, gapsAround, worst, type Fit, type InRoom, type Leg, type Stretch } from '../lib/rooms'
import '../rooms.css'

/** An empty stretch longer than this isn't a gap, it's just a free room */
const GAP_MAX = 21

/** Who is there, each once, on the nights that count */
function whoIn(list: Stretch[]): InRoom[] {
  const out = new Map<string, InRoom>()
  const from = list[0]?.from ?? '', to = list[list.length - 1]?.to ?? ''
  for (const x of list) for (const p of x.people) out.set(`${p.stayId}|${p.name}|${p.from}`, { ...p, from: p.from > from ? p.from : from, to: p.to < to ? p.to : to })
  return [...out.values()]
}

/** "free on all those nights", "would share with Oli, 2 – 9 Jan", "clash with Oli, 2 – 9 Jan" */
export function FitWords({ list }: { list: Stretch[] }) {
  const fit = worst(list), people = whoIn(list)
  if (fit === 'free') return <span className="rf-say rf-say--free">free on all those nights</span>
  const names = people.slice(0, 3).map((p, i) => <span key={i}>{i > 0 && ', '}<span translate="no">{p.name}</span> ({dates(p.from, p.to)})</span>)
  return <span className={`rf-say rf-say--${fit}`}>{fit === 'full' ? 'clash with' : 'would share with'} {names}{people.length > 3 && ` +${people.length - 3}`}</span>
}

const nights = (n: number): ReactNode => (n === 1 ? '1 empty night' : <>{n} empty nights</>)

/** The people on either side of a gap, when it is short enough to be one */
export function gaps(item: string, from: string, to: string, stayId: string, beds: InRoom[]) {
  const { before, after } = gapsAround(item, from, to, stayId, beds)
  const b = before ? daysBetween(before.to, from) : 0, a = after ? daysBetween(to, after.from) : 0
  return { before: b <= GAP_MAX ? before : null, after: a <= GAP_MAX ? after : null, b, a }
}
export const hasGap = (item: string, from: string, to: string, stayId: string, beds: InRoom[]) => { const g = gaps(item, from, to, stayId, beds); return !!(g.before || g.after) }

/** The nights that would stand empty beside it: worth knowing before the room is cut into pieces nobody can book */
export function GapWords({ item, from, to, stayId, beds }: { item: string; from: string; to: string; stayId: string; beds: InRoom[] }) {
  const { before, after, b, a } = gaps(item, from, to, stayId, beds)
  const says: ReactNode[] = []
  if (before) says.push(<span key="b">{nights(b)} before, <span translate="no">{before.name}</span> leaves {day(before.to)}</span>)
  if (after) says.push(<span key="a">{nights(a)} after, <span translate="no">{after.name}</span> comes {day(after.from)}</span>)
  return says.length ? <span className="rf-gap">{says}</span> : null
}

const MARK: Record<Fit, string> = { free: '\u2713', shared: '+', full: '\u00d7' }
/** The word beside a room's name while a bar is up; on a phone only its sign */
export function FitTag({ fit }: { fit: Fit }) {
  return <em className={`rf-tag rf-tag--${fit}`}><i aria-hidden="true">{MARK[fit]}</i><span>{fit === 'free' ? 'Free' : fit === 'shared' ? 'Would share' : 'Taken'}</span></em>
}

export interface StripRoom { id: string | null; label: string; capacity: number }

/** The nights of the stay and a few around it: one row for each room in it, who else is there above, they below */
export function NightStrip({ rooms, was, next, stayId, name, beds, children }: { rooms: StripRoom[]; was: Leg[]; next: Leg[]; stayId: string; name: string; beds: InRoom[]; children?: ReactNode }) {
  const lo = [was[0].from, next[0].from].sort()[0], hi = [was[was.length - 1].to, next[next.length - 1].to].sort()[1]
  const pad = Math.max(2, Math.round(daysBetween(lo, hi) * 0.12))
  const from = addDays(lo, -pad), to = addDays(hi, pad), all = daysBetween(from, to)
  const at = (d: string) => (Math.max(0, Math.min(all, daysBetween(from, d < from ? from : d))) / all) * 100
  const place = (a: string, b: string) => ({ left: `${at(a)}%`, width: `${Math.max(1, at(b) - at(a))}%` })
  return (
    <div className="rf" role="group" aria-label="The nights, room by room">
      {rooms.map(r => {
        const there = r.id ? beds.filter(b => b.item === r.id && b.stayId !== stayId && b.from < to && b.to > from).sort((a, b) => a.from.localeCompare(b.from)) : []
        const ends: string[] = []
        const placed = there.map(b => { let i = ends.findIndex(e => e <= b.from); if (i < 0) i = ends.length; ends[i] = b.to; return { b, i } })
        const mine = next.filter(l => l.item === r.id), left = was.filter(l => l.item === r.id)
        const rows = Math.max(1, ends.length)
        return (
          <div key={r.id ?? 'none'} className="rf-row">
            <span className="rf-room">{r.label}</span>
            <span className="rf-track" style={{ height: rows * 20 + 26 }}>
              {placed.map(({ b, i }, k) => <span key={k} className="rf-bar rf-bar--other" translate="no" title={`${b.name} · ${dates(b.from, b.to)}`} style={{ ...place(b.from, b.to), top: 2 + i * 20 }}>{b.name}</span>)}
              {r.id && mine.flatMap(l => fitIn(r.id!, l.from, l.to, stayId, beds, r.capacity)).filter(x => x.fit !== 'free').map(x => <span key={`f${x.from}`} className={`rf-over rf-over--${x.fit}`} aria-hidden="true" style={place(x.from, x.to)} />)}
              {left.map(l => <span key={`w${l.from}`} className="rf-bar rf-bar--was" aria-hidden="true" style={{ ...place(l.from, l.to), top: rows * 20 + 2 }} />)}
              {mine.map(l => <span key={l.from} className={`rf-bar rf-bar--me${r.id ? '' : ' rf-bar--none'}`} title={`${name} · ${dates(l.from, l.to)}`} style={{ ...place(l.from, l.to), top: rows * 20 + 2 }}>{dates(l.from, l.to)}</span>)}
            </span>
          </div>
        )
      })}
      {children && <div className="rf-row rf-row--cut"><span className="rf-room" /><span className="rf-slide"><span style={{ left: `${at(was[0].from)}%`, width: `${at(was[was.length - 1].to) - at(was[0].from)}%` }}>{children}</span></span></div>}
    </div>
  )
}
