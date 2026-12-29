'use client'

import { useState } from 'react'
import { fmtDate } from '@/core/lib/format'
import { colorOf, COLOR_LABEL, withUnit, type Light } from './lib'

export interface Point { day: string; value: number }
const W = 560, H = 150, L = 8, R = 8, T = 10, B = 22
const at = (d: string) => Date.parse(`${d}T00:00:00Z`)

/** The number day by day, with the limits as two lines. Point at it or use the arrow keys for one day; the days are also a table */
export default function History({ points, light: l }: { points: Point[]; light: Light }) {
  const [i, setI] = useState(points.length - 1)
  const p = points[Math.min(i, points.length - 1)]
  const values = [...points.map(x => x.value), ...[l.green, l.amber].filter((x): x is number => x != null)]
  const lo = Math.min(0, ...values), hi = Math.max(...values, lo + 1)
  const x0 = at(points[0].day), span = Math.max(1, at(points[points.length - 1].day) - x0)
  const x = (d: string) => L + ((at(d) - x0) / span) * (W - L - R)
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
  const near = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - box.left) / box.width) * W
    setI(points.reduce((best, q, n) => (Math.abs(x(q.day) - px) < Math.abs(x(points[best].day) - px) ? n : best), 0))
  }
  const c = colorOf(p.value, l)
  return (
    <div className="lgt-hist">
      <p aria-live="polite"><b>{withUnit(p.value, l.unit)}</b> on {fmtDate(p.day)}{c !== 'off' && `. ${COLOR_LABEL[c]}`}</p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} aria-label={`${l.label}, ${fmtDate(points[0].day)} to ${fmtDate(points[points.length - 1].day)}`} onPointerMove={near} onPointerDown={near} onPointerLeave={() => setI(points.length - 1)}
        onKeyDown={e => { if (e.key === 'ArrowLeft') setI(n => Math.max(0, n - 1)); if (e.key === 'ArrowRight') setI(n => Math.min(points.length - 1, n + 1)) }}>
        <line className="lgt-hist__base" x1={L} x2={W - R} y1={y(lo)} y2={y(lo)} />
        {l.amber != null && l.amber !== l.green && <line className="lgt-hist__limit is-amber" x1={L} x2={W - R} y1={y(l.amber)} y2={y(l.amber)} />}
        {l.green != null && <line className="lgt-hist__limit is-green" x1={L} x2={W - R} y1={y(l.green)} y2={y(l.green)} />}
        <polyline className="lgt-hist__line" points={points.map(q => `${x(q.day)},${y(q.value)}`).join(' ')} />
        <line className="lgt-hist__at" x1={x(p.day)} x2={x(p.day)} y1={T} y2={H - B} />
        <circle className="lgt-hist__dot" cx={x(p.day)} cy={y(p.value)} r={5} />
      </svg>
      <div className="lgt-hist__days"><span>{fmtDate(points[0].day)}</span>{l.green != null && <span className="lgt-hist__key"><i className="is-green" />green limit{l.amber != null && l.amber !== l.green && <><i className="is-amber" />amber limit</>}</span>}<span>{fmtDate(points[points.length - 1].day)}</span></div>
      <details className="lgt-more"><summary>Day by day</summary><table><tbody>{[...points].reverse().map(q => <tr key={q.day}><th scope="row">{fmtDate(q.day)}</th><td>{withUnit(q.value, l.unit)}</td></tr>)}</tbody></table></details>
    </div>
  )
}
