/** How often a task comes back (deliverables.repeats). Marking it done makes the next one: private.task_repeats() */
export const REPEATS = [
  { value: 'week', label: 'Every week' },
  { value: 'two_weeks', label: 'Every two weeks' },
  { value: 'month', label: 'Every month' },
] as const

export const repeatLabel = (v: string | null | undefined) => REPEATS.find(r => r.value === v)?.label ?? 'Does not repeat'
