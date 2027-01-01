'use client'

import { useEffect, useRef, useState } from 'react'
import { fmtDate } from '@/core/lib/format'
import { sum, ticks, tickWord, usd, type Month } from './lib'

const L = 56, R = 10, T = 12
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
const name = (m: string) => fmtDate(m, 'monthLongYear')

/** Pointing at a month or the arrow keys read it; pressing it or Enter picks it for the page */
function useMonths(months: Month[], picked: string, pick: (m: string) => void, W: number) {
  const at = Math.max(0, months.findIndex(m => m.month === picked)), [over, setOver] = useState<number | null>(null)
  const last = months.length - 1, i = Math.min(over ?? at, last), slot = (W - L - R) / months.length
  const near = (e: React.PointerEvent | React.MouseEvent) => { const b = e.currentTarget.getBoundingClientRect(); return Math.min(last, Math.max(0, Math.floor((((e.clientX - b.left) / b.width) * W - L) / slot))) }
  const on = {
    tabIndex: 0,
    onPointerMove: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') setOver(near(e)) }, onPointerLeave: () => setOver(null), onBlur: () => setOver(null),
    onClick: (e: React.MouseEvent) => { pick(months[near(e)].month); setOver(null) },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); setOver(Math.max(0, i - 1)) }
      if (e.key === 'ArrowRight') { e.preventDefault(); setOver(Math.min(last, i + 1)) }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(months[i].month) }
    },
  }
  return { i, slot, x: (n: number) => L + slot * (n + 0.5), on }
}
/** A block with its far end rounded, from one height to another */
function block(x: number, w: number, from: number, to: number) {
  const r = Math.min(4, Math.abs(to - from), w / 2), k = to < from ? r : -r
  return `M${x},${from}V${to + k}Q${x},${to} ${x + r},${to}H${x + w - r}Q${x + w},${to} ${x + w},${to + k}V${from}Z`
}
function Axis({ marks, y, W }: { marks: number[]; y: (v: number) => number; W: number }) {
  return <>{marks.map(v => <g key={v}><line className={v === 0 ? 'mny-zero' : 'mny-grid'} x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text className="mny-tick" x={L - 6} y={y(v) + 4} textAnchor="end">{tickWord(v, marks)}</text></g>)}</>
}
function Names({ months, x, slot, y, at }: { months: Month[]; x: (n: number) => number; slot: number; y: number; at: number }) {
  const every = Math.ceil(34 / slot)
  return <>{months.map((m, n) => (n % every === 0 || n === at) && (n === at || Math.abs(n - at) >= every) && <text key={m.month} className={`mny-tick${n === at ? ' is-at' : ''}`} x={x(n)} y={y} textAnchor="middle">{fmtDate(m.month, 'month')}</text>)}</>
}

/** In and out side by side for each month: full colour for what happened, lighter for what is agreed or planned, the target as a dashed line */
export function InOut({ months, today, picked, pick }: { months: Month[]; today: string; picked: string; pick: (m: string) => void }) {
  const [ref, W] = useWidth(), H = 240
  const { i, slot, x, on } = useMonths(months, picked, pick, W)
  const marks = ticks(0, Math.max(100, ...months.flatMap(m => [sum(m.in), sum(m.out), m.target ?? 0])))
  const y = (v: number) => T + (1 - v / marks[marks.length - 1]) * (H - T), bar = Math.min(24, slot * 0.34)
  const m = months[i], now = months.findIndex(v => v.month.slice(0, 7) === today.slice(0, 7)), targets = months.some(v => v.target !== null)
  const col = (at: number, s: Month['in'], c: string) => {
    const a = y(s.done), whole = y(sum(s)), gap = s.done > 0 && a - whole > 4 ? 2 : 0
    return <>{s.done > 0 && <path className={c} d={gap ? `M${at},${y(0)}V${a}H${at + bar}V${y(0)}Z` : block(at, bar, y(0), a)} />}{s.ahead > 0 && <path className={`${c} is-ahead`} d={block(at, bar, a - gap, whole)} />}</>
  }
  return (
    <figure className="mny-chart">
      <p className="mny-read" aria-live="polite"><b>{name(m.month)}</b>{' '}
        <span>Came in {usd(m.in.done)}</span>{m.in.ahead > 0 && <span>, {usd(m.in.ahead)} more expected</span>}<span>. </span>
        {m.out.n ? <><span>Went out {usd(m.out.done)}</span>{m.out.ahead > 0 && <span>, {usd(m.out.ahead)} more planned</span>}<span>.</span></> : <span>No costs entered.</span>}
        {m.target !== null && <span> Target {usd(m.target)}.</span>}</p>
      <svg ref={ref} viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label="Money in and out, month by month" {...on}>
        <rect className="mny-at" x={L + slot * i} y={T - 6} width={slot} height={H - T + 28} rx={8} />
        <Axis marks={marks} y={y} W={W} />
        {months.map((v, n) => <g key={v.month}>{col(x(n) - bar - 1, v.in, 'mny-in')}{col(x(n) + 1, v.out, 'mny-out')}
          {v.target !== null && <line className="mny-target" x1={L + slot * n} x2={L + slot * (n + 1)} y1={y(v.target)} y2={y(v.target)} />}</g>)}
        {now > 0 && <line className="mny-now" x1={L + slot * now} x2={L + slot * now} y1={T - 6} y2={H} />}
        <Names months={months} x={x} slot={slot} y={H + 16} at={i} />
      </svg>
      <figcaption className="mny-key"><span><i className="is-in" />Came in</span><span><i className="is-in is-ahead" />Agreed or planned</span><span><i className="is-out" />Went out</span><span><i className="is-out is-ahead" />Planned</span>{targets && <span><i className="is-target" />Target for money in</span>}</figcaption>
      <details className="mny-more"><summary>As a table</summary>
        <div className="mny-scroll"><table><thead><tr><th>Month</th><th>Came in</th><th>Expected</th><th>Went out</th><th>Planned</th><th>Left over</th><th>Target</th></tr></thead>
          <tbody>{months.map(v => <tr key={v.month}><th scope="row">{fmtDate(v.month, 'monthYear')}</th><td>{usd(v.in.done)}</td><td>{usd(v.in.ahead)}</td><td>{v.out.n ? usd(v.out.done) : '–'}</td><td>{v.out.n ? usd(v.out.ahead) : '–'}</td><td>{v.left === null ? '–' : usd(v.left)}</td><td>{v.target === null ? '–' : usd(v.target)}</td></tr>)}</tbody></table></div>
      </details>
    </figure>
  )
}

/** What is left of each month once its costs are off. A month without costs has no column: its rest isn't known */
export function LeftOver({ months, picked, pick }: { months: Month[]; picked: string; pick: (m: string) => void }) {
  const [ref, W] = useWidth(), H = 190
  const { i, slot, x, on } = useMonths(months, picked, pick, W)
  const all = months.map(m => m.left ?? 0), marks = ticks(Math.min(0, ...all), Math.max(0, ...all), 4), lo = marks[0], hi = marks[marks.length - 1]
  const y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T), bar = Math.min(24, slot * 0.6), m = months[i]
  return (
    <figure className="mny-chart">
      <p className="mny-read" aria-live="polite"><b>{name(m.month)}</b> <span>{m.left === null ? 'No costs entered, so what’s left isn’t known' : m.left < 0 ? `${usd(-m.left)} more out than in` : `${usd(m.left)} left over`}</span>{m.left !== null && m.in.ahead + m.out.ahead > 0 && <span>, with what’s expected</span>}</p>
      <svg ref={ref} viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label="Left over, month by month" {...on}>
        <rect className="mny-at" x={L + slot * i} y={T - 6} width={slot} height={H - T + 28} rx={8} />
        <Axis marks={marks} y={y} W={W} />
        {months.map((v, n) => v.left !== null && Math.abs(y(v.left) - y(0)) > 0.5 && <path key={v.month} className={`${v.left < 0 ? 'mny-out' : 'mny-in'}${v.in.ahead + v.out.ahead > 0 ? ' is-ahead' : ''}`} d={block(x(n) - bar / 2, bar, y(0), y(v.left))} />)}
        <Names months={months} x={x} slot={slot} y={H + 16} at={i} />
      </svg>
      <figcaption className="mny-key"><span><i className="is-in" />Left over</span><span><i className="is-out" />Short</span><span><i className="is-grey is-ahead" />Lighter: part of it is still to come</span></figcaption>
    </figure>
  )
}
