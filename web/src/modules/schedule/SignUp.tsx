'use client'

import { Button } from '@/core/components/v4'
import { DAY_SHORT, weekDays, mondayOf, type Duty, type WeekJob } from './store'

/**
 * A job for the whole week, such as the chickens or sweeping (Roux, 1 Jan 2027). The portal gives each to one person;
 * where it found nobody, one tap takes the days that are open and one tap gives them back.
 */
export function SignUp({ job, duty, here, busy, onChange }: { job: WeekJob; duty: Duty; here: boolean; busy: string; onChange: (on: boolean) => void }) {
  const saving = busy === 'sign' + duty.id
  if (job.mine) return (
    <div className="sched-signup">
      <b>You have this job this week</b>
      <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => onChange(false)} aria-label={`Give back ${duty.name}`}>{saving ? 'Saving…' : 'Give it back'}</Button>
    </div>
  )
  if (!job.open.length) return null
  const days = weekDays(mondayOf(job.open[0]))
  const all = job.open.length === duty.days.length
  return (
    <div className="sched-signup">
      <span>{all ? 'Open for the week' : <>Open: {job.open.map(d => DAY_SHORT[days.indexOf(d)]).join(' ')}</>}</span>
      {here && <Button size="sm" disabled={!!busy} onClick={() => onChange(true)} aria-label={`I’ll do ${duty.name} this week`}>{saving ? 'Saving…' : 'I’ll do it'}</Button>}
    </div>
  )
}
