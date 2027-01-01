'use client'
import { useState } from 'react'
import { birthdayText, daysIn, MONTHS, readBirthday } from './birthdays'
import './birthdays.css'

/** A day and a month, as two lists. `onChange` gets "12 March", or '' while one of them is still missing */
export default function BirthdayInput({ value, onChange, label, disabled }: { value: string; onChange: (text: string) => void; label: string; disabled?: boolean }) {
  const [d, setD] = useState(() => readBirthday(value))
  const set = (x: Partial<typeof d>) => {
    const next = { ...d, ...x }
    if (next.month && next.day > daysIn(next.month)) next.day = 0
    setD(next)
    onChange(birthdayText(next.day, next.month))
  }
  return (
    <span className="bd-input" role="group" aria-label={label}>
      <select aria-label="Day" value={d.day} disabled={disabled} onChange={e => set({ day: Number(e.target.value) })}>
        <option value={0}>Day</option>
        {Array.from({ length: daysIn(d.month || 1) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
      </select>
      <select aria-label="Month" value={d.month} disabled={disabled} onChange={e => set({ month: Number(e.target.value) })}>
        <option value={0}>Month</option>
        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
      </select>
    </span>
  )
}
