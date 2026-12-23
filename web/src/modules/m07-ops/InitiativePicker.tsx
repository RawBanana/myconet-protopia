'use client'

import type { InitiativeOption } from './lib/initiatives'

/** Which project a task is in. Done projects are left out, unless the task is in one. */
export function InitiativePicker({ id, value, onChange, initiatives, disabled }: {
  id?: string
  value: string
  onChange: (id: string) => void
  initiatives: InitiativeOption[]
  disabled?: boolean
}) {
  return (
    <select id={id} value={value} onChange={e => onChange(e.target.value)} disabled={disabled} className="v4-input pj5-field">
      <option value="">No project</option>
      {initiatives.filter(i => i.status !== 'done' || i.id === value).map(i => <option key={i.id} value={i.id}>{i.title}</option>)}
    </select>
  )
}
