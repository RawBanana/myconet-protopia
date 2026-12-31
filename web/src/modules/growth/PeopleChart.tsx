'use client'

import { useEffect, useRef, useState } from 'react'
import { fmtDate } from '@/core/lib/format'
import { addDays, mondayOf, type Projection, type Week } from './lib'

const L = 30, R = 14, T = 12, H = 210, GAP = 26, BARS = 92
/** The drawing is as wide as its card, so its text is the same size on a phone and on a big screen */
function useWidth() {
  const ref = useRef<SVGSVGElement>(null), [W, setW] = useState(720)
  useEffect(() => {
    if (!ref.current) return
    const o = new ResizeObserver(([e]) => { if (e.contentRect.width > 0) setW(Math.round(e.contentRect.width)) })
    o.observe(ref.current)
    return () => o.disconnect()
  }, [])
  return [ref, W] as const
}
/** Round steps for an axis with whole people */
export const steps = (max: number) => { const s = [1, 2, 5, 10, 20, 50, 100].find(x => max / x <= 4) ?? 200; return Array.from({ length: Math.ceil(max / s) + 1 }, (_, i) => i * s) }
const span = (w: string) => `${fmtDate(w)} – ${fmtDate(addDays(w, 6))}`

/**
 * Weeks side by side: how many sleep here on Sunday night (booked, and where it would go if people keep booking as they do),
 * and under it who came and who left. Point at a week or use the arrow keys; the weeks are also a table.
 */
export default function PeopleChart({ weeks, today, projection }: { weeks: Week[]; today: string; projection: Projection | null }) {
  const [ref, W] = useWidth()
  const now = Math.max(0, weeks.findIndex(w => w.week === mondayOf(today)))
  const [i, setI] = useState(now)
  const more = new Map(projection?.weeks.map(p => [p.week, p.here]))
  const top = steps(Math.max(4, ...weeks.map(w => w.here), ...(projection?.weeks.map(p => p.here) ?? [])))
  const hi = top[top.length - 1], move = Math.max(3, ...weeks.map(w => Math.max(w.came, w.went)))
  const slot = (W - L - R) / weeks.length, x = (n: number) => L + slot * (n + 0.5)
  const y = (v: number) => T + (1 - v / hi) * (H - T), mid = H + GAP + BARS / 2, h = (v: number) => (v / move) * (BARS / 2 - 4)
  const bar = Math.min(18, slot * 0.6)
  const line = (from: number, to: number, v: (w: Week) => number) => weeks.slice(from, to + 1).map((w, n) => `${x(from + n)},${y(v(w))}`).join(' ')
  const last = weeks.length - 1, w = weeks[Math.min(i, last)], extra = more.get(w.week)
  const near = (e: React.PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); setI(Math.min(last, Math.max(0, Math.floor((((e.clientX - b.left) / b.width) * W - L) / slot)))) }
  // A bar with its far end rounded
  const block = (n: number, v: number, up: boolean) => { const r = Math.min(4, h(v), bar / 2), a = x(n) - bar / 2, z = a + bar, e = up ? mid - 1 - h(v) : mid + 1 + h(v), s = up ? mid - 1 : mid + 1, k = up ? r : -r
    return `M${a},${s}V${e + k}Q${a},${e} ${a + r},${e}H${z - r}Q${z},${e} ${z},${e + k}V${s}Z` }
  return (
    <figure className="grw-chart">
      <p className="grw-read" aria-live="polite">
        <b>{span(w.week)}</b>{' '}
        <span>{w.here} here on Sunday night{i >= now ? ' as booked' : ''}</span>
        {extra !== undefined && extra !== w.here && <span>, about {extra} if people keep booking as they do</span>}
        <span>. {w.came} in, {w.went} out.</span>
      </p>
      <svg ref={ref} viewBox={`0 0 ${W} ${H + GAP + BARS + 18}`} role="img" tabIndex={0} aria-label="People here, coming and leaving, week by week" onPointerMove={near} onPointerDown={near} onPointerLeave={() => setI(now)}
        onKeyDown={e => { if (e.key === 'ArrowLeft') setI(n => Math.max(0, n - 1)); if (e.key === 'ArrowRight') setI(n => Math.min(last, n + 1)) }}>
        {top.map(v => <g key={v}><line className="grw-grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text className="grw-tick" x={L - 6} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
        <rect className="grw-ahead" x={x(now)} y={T} width={W - R - x(now)} height={H + GAP + BARS - T} />
        <line className="grw-at" x1={x(i)} x2={x(i)} y1={T} y2={H + GAP + BARS} />
        <polygon className="grw-wash" points={`${x(0)},${y(0)} ${line(0, last, v => v.here)} ${x(last)},${y(0)}`} />
        {projection && <polyline className="grw-line is-guess" points={line(now, last, v => more.get(v.week) ?? v.here)} />}
        <polyline className="grw-line" points={line(0, last, v => v.here)} />
        {extra !== undefined && <circle className="grw-dot is-guess" cx={x(i)} cy={y(extra)} r={4.5} />}
        <circle className="grw-dot" cx={x(i)} cy={y(w.here)} r={4.5} />
        <line className="grw-grid" x1={L} x2={W - R} y1={mid} y2={mid} />
        {weeks.map((v, n) => <g key={v.week} className={n === i ? 'is-at' : undefined}>
          {v.came > 0 && <path className="grw-came" d={block(n, v.came, true)} />}{v.went > 0 && <path className="grw-went" d={block(n, v.went, false)} />}</g>)}
        {weeks.map((v, n) => (n - now) % (slot * 4 < 70 ? 6 : 4) === 0 && <text key={v.week} className="grw-tick" x={x(n)} y={H + GAP + BARS + 14} textAnchor={x(n) > W - 24 ? 'end' : 'middle'}>{n === now ? 'This week' : fmtDate(v.week)}</text>)}
      </svg>
      <figcaption className="grw-key">
        <span><i className="is-line" />Here, as booked</span>{projection && <span><i className="is-line is-guess" />If people keep booking as they do</span>}
        <span><i className="is-came" />Came or coming</span><span><i className="is-went" />Left or leaving</span>
      </figcaption>
      <details className="grw-more"><summary>Week by week</summary>
        <div className="grw-scroll"><table><thead><tr><th>Week</th><th>Came</th><th>Left</th><th>Here on Sunday</th>{projection && <th>Projected</th>}</tr></thead>
          <tbody>{weeks.map(v => <tr key={v.week}><th scope="row">{span(v.week)}</th><td>{v.came}</td><td>{v.went}</td><td>{v.here}</td>{projection && <td>{more.get(v.week) ?? ''}</td>}</tr>)}</tbody></table></div>
      </details>
    </figure>
  )
}

/** One number a week as columns: new contacts */
export function WeekBars({ rows, label }: { rows: { week: string; n: number }[]; label: string }) {
  const [ref, W] = useWidth()
  const [i, setI] = useState(rows.length - 1)
  const at = rows[Math.min(i, rows.length - 1)], B = 200, hi = steps(Math.max(4, ...rows.map(r => r.n))), max = hi[hi.length - 1]
  const slot = (W - L - R) / rows.length, y = (v: number) => 8 + (1 - v / max) * (B - 8), bar = Math.min(24, slot * 0.6)
  const every = Math.max(1, Math.ceil(56 / slot))
  return (
    <figure className="grw-chart">
      <p className="grw-read" aria-live="polite"><b>{span(at.week)}</b> <span>{at.n} {label}</span></p>
      <svg ref={ref} viewBox={`0 0 ${W} ${B + 20}`} role="img" tabIndex={0} aria-label={`${label}, week by week`} onPointerLeave={() => setI(rows.length - 1)}
        onPointerMove={e => { const b = e.currentTarget.getBoundingClientRect(); setI(Math.min(rows.length - 1, Math.max(0, Math.floor((((e.clientX - b.left) / b.width) * W - L) / slot)))) }}
        onKeyDown={e => { if (e.key === 'ArrowLeft') setI(n => Math.max(0, n - 1)); if (e.key === 'ArrowRight') setI(n => Math.min(rows.length - 1, n + 1)) }}>
        {hi.map(v => <g key={v}><line className="grw-grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text className="grw-tick" x={L - 6} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
        {rows.map((r, n) => { const x = L + slot * (n + 0.5) - bar / 2, t = y(r.n), q = Math.min(4, B - t); return r.n > 0 && <path key={r.week} className={`grw-came${n === i ? ' is-at' : ''}`} d={`M${x},${B}V${t + q}Q${x},${t} ${x + q},${t}H${x + bar - q}Q${x + bar},${t} ${x + bar},${t + q}V${B}Z`} /> })}
        {rows.map((r, n) => (rows.length - 1 - n) % every === 0 && <text key={r.week} className="grw-tick" x={L + slot * (n + 0.5)} y={B + 15} textAnchor="middle">{fmtDate(r.week)}</text>)}
      </svg>
    </figure>
  )
}
