'use client'

import { useId } from 'react'
import { USES } from './assets'

/** Why we have it and how it can be used, so it's found when it's needed */
export default function AboutFields({ reason, uses, offered, disabled, onChange }: {
  reason: string; uses: string[]; offered: string[]; disabled?: boolean; onChange: (to: { reason: string; uses: string[] }) => void
}) {
  const id = useId()
  return (
    <>
      <label className="v4-field"><span>Reason <small>why we have it</small></span>
        <input className="v4-input" list={id} maxLength={40} disabled={disabled} placeholder="Launch, Ask people…" value={reason} onChange={e => onChange({ reason: e.target.value, uses })} />
        <datalist id={id}>{offered.map(r => <option key={r} value={r} />)}</datalist></label>
      <div className="v4-field"><span>Good for</span>
        <div className="v4-chiprow mkt-uses">{Object.entries(USES).map(([k, l]) => {
          const on = uses.includes(k)
          return <button key={k} type="button" disabled={disabled} aria-pressed={on} className={`v4-chip${on ? ' v4-chip--on' : ''}`} onClick={() => onChange({ reason, uses: on ? uses.filter(u => u !== k) : [...uses, k] })}>{l}</button>
        })}</div></div>
    </>
  )
}
