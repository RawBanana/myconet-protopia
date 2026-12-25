/**
 * Your day (the portal's first page): what's yours, in the order to start on it. Pure, so it's tested (today.test.ts);
 * today-server.ts reads the rows, TodayV4.tsx shows them.
 */

/** A step of the order of events: what the community does now, or next (brain_focus) */
export type Focus = { state: 'now' | 'next'; title: string; initiative_id: string }

export interface DayTask {
  id: string
  title: string
  /** backlog · in_progress · review */
  status: string
  priority: string
  due: string | null
  dueTime: string | null
  notes: string | null
  /** A bigger task with a page of its own: opened, not ticked */
  big: boolean
  parentId: string | null
  parent: string | null
  circle: string | null
  initiative: string | null
  who: string | null
}

/** Someone's turn on the schedule */
export interface Turn { id: string; day: string; name: string; section: string; times: string | null; note: string | null; with: string[]; for: string | null }

const RANK: Record<string, number> = { high: 0, medium: 1, low: 2 }
const rank = (p: string) => RANK[p] ?? 3

/**
 * Late or due today, then the step the community is on, then what's already started; inside each, the order of the morning
 * WhatsApp list (whatsapp_team: priority, then the date)
 */
export function sortTasks(tasks: DayTask[], today: string, focus: Focus[] = []): DayTask[] {
  const now = focus.find(f => f.state === 'now')?.initiative_id
  const group = (t: DayTask) => t.due && t.due <= today && t.status !== 'review' ? 0 : now && t.initiative === now ? 1 : t.status === 'in_progress' ? 2 : t.status === 'review' ? 4 : 3
  return [...tasks].sort((a, b) => group(a) - group(b) || rank(a.priority) - rank(b.priority)
    || (a.due ?? '9').localeCompare(b.due ?? '9') || a.title.localeCompare(b.title))
}

/** Tasks nobody has first (they can be taken), then what the others are on */
export function sortTeam(tasks: DayTask[], today: string, focus: Focus[] = []): DayTask[] {
  const sorted = sortTasks(tasks, today, focus)
  return [...sorted.filter(t => !t.who), ...sorted.filter(t => t.who)]
}

/** For someone without a circle or a crew: what nobody has yet in the step we're on, or in the next one when there's nothing */
export function freeForStep(tasks: DayTask[], focus: Focus[]): { step: string | null; tasks: DayTask[] } {
  const free = [...new Map(tasks.filter(t => !t.who).map(t => [t.id, t])).values()]
  for (const state of ['now', 'next'] as const) {
    for (const f of focus.filter(x => x.state === state)) {
      const list = free.filter(t => t.initiative === f.initiative_id)
      if (list.length) return { step: f.title, tasks: list }
    }
  }
  return { step: null, tasks: [] }
}

/** "Late, was due Fri 5 Dec" · "Due today" · "Due tomorrow" · "Due Fri 5 Dec"; null without a date */
export function dueWords(due: string | null, status: string, today: string, day: (iso: string) => string): { text: string; late: boolean } | null {
  if (!due) return null
  if (due < today) return status === 'review' ? { text: `Due ${day(due)}`, late: false } : { text: `Late, was due ${day(due)}`, late: true }
  if (due === today) return { text: 'Due today', late: false }
  return { text: due === nextDay(today) ? 'Due tomorrow' : `Due ${day(due)}`, late: false }
}
export function nextDay(d: string): string {
  const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + 1)
  return x.toISOString().slice(0, 10)
}

export interface SlotRow { id: string; day: string; duty_id: string; profile_id: string | null; name: string; duty: { name: string; section: string; times: string | null; note: string | null; sort: number; circle: string | null } }

/** Your turns from the week's slots, each with who else is on it; `forWhat`: what a crew's time is for that week, by "monday|duty" */
export function myTurns(slots: SlotRow[], me: string, monday: (day: string) => string, forWhat: Map<string, string> = new Map()): Turn[] {
  return slots.filter(s => s.profile_id === me)
    .sort((a, b) => a.day.localeCompare(b.day) || a.duty.sort - b.duty.sort)
    .map(s => ({
      id: s.id, day: s.day, name: s.duty.name, section: s.duty.section, times: s.duty.times, note: s.duty.note,
      with: slots.filter(o => o.day === s.day && o.duty_id === s.duty_id && o.id !== s.id && o.profile_id !== me).map(o => o.name),
      for: forWhat.get(`${monday(s.day)}|${s.duty_id}`) ?? null,
    }))
}
