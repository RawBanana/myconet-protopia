import type { SupabaseClient } from '@supabase/supabase-js'
import type { Db } from '@/core/types/database'
import { ACTIVE_PROJECT_STATUSES } from '@/core/lib/project-status'
import { moduleOn } from '@/core/lib/modules'
import { addDays, mondayOf } from '@/modules/schedule/store'
import { freeForStep, myTurns, sortTasks, sortTeam, type DayTask, type Focus, type SlotRow, type Turn } from './today'

const OPEN = ['backlog', 'in_progress', 'review']
const TASK = 'id, title, status, priority, due_date, due_time, notes, project_id, circle, initiative_id, assignee_id, assignee_name, people, needs_review, projects(title, initiative_id), user_profiles(first_name, username)'

export interface MyDay {
  tasks: DayTask[]
  turns: Turn[]
  /** Circles they're in, and the circles of what they do on the schedule this week */
  circles: string[]
  mine: string[]
  team: DayTask[]
  /** The team list is the current step's instead (the next one's when that has nothing free): they aren't in a circle or on a crew yet */
  step: string | null
}

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] : v) ?? null

/**
 * One person's day, read as themselves (the database decides what they see). Two rounds: what's theirs, then their
 * circles' tasks, which need to know the circles. Only published weeks count; the community has no schedule: no turns.
 */
export async function loadMyDay(db: Db, userId: string, today: string): Promise<MyDay & { focus: Focus[] }> {
  // Projects' layer, people, the schedule and the living brain aren't in the generated types
  const any = db as unknown as SupabaseClient
  const until = addDays(today, 6)
  const none = Promise.resolve({ data: [] as unknown[] })
  const on = moduleOn('schedule')
  const [tasksRes, bigRes, unitsRes, meRes, slotsRes, weeksRes, crewsRes, focusRes] = await Promise.all([
    any.from('deliverables').select(TASK).or(`assignee_id.eq.${userId},people.cs.{${userId}}`).in('status', OPEN).not('needs_review', 'is', true).limit(100),
    any.from('projects').select('id, title, status, circle, deadline, initiative_id').or(`lead_user_id.eq.${userId},people.cs.{${userId}}`).in('status', [...ACTIVE_PROJECT_STATUSES]).limit(50),
    any.from('org_unit_members').select('org_units(circle)').eq('user_id', userId),
    any.from('user_profiles').select('lead_circles').eq('id', userId).maybeSingle(),
    on ? any.from('schedule_slots').select('id, day, duty_id, profile_id, name, duty:schedule_duties(name, section, times, note, sort, circle)').gte('day', today).lte('day', until).order('name') : none,
    on ? any.from('schedule_weeks').select('week_start').eq('status', 'published').gte('week_start', mondayOf(today)).lte('week_start', until) : none,
    on ? any.from('schedule_crew_weeks').select('week_start, duty_id, note, initiatives(title)').gte('week_start', mondayOf(today)).lte('week_start', until) : none,
    any.rpc('brain_focus'),
  ])
  const focus = (focusRes.data ?? []) as Focus[]
  const published = new Set(((weeksRes.data ?? []) as { week_start: string }[]).map(w => w.week_start))
  const slots = ((slotsRes.data ?? []) as unknown as (Omit<SlotRow, 'duty'> & { duty: SlotRow['duty'] | SlotRow['duty'][] })[])
    .filter(s => published.has(mondayOf(s.day))).map(s => ({ ...s, duty: one(s.duty)! })).filter(s => s.duty)
  const forWhat = new Map(((crewsRes.data ?? []) as { week_start: string; duty_id: string; note: string | null; initiatives: { title: string } | { title: string }[] | null }[])
    .map(c => [`${c.week_start}|${c.duty_id}`, c.note || one(c.initiatives)?.title || ''] as const).filter(([, v]) => v))
  const turns = myTurns(slots, userId, mondayOf, forWhat)

  const own = ((tasksRes.data ?? []) as Raw[]).map(toTask)
  // A bigger task they lead shows by itself only when none of its subtasks is theirs
  const covered = new Set(own.map(t => t.parentId))
  const big = ((bigRes.data ?? []) as { id: string; title: string; status: string; circle: string | null; deadline: string | null; initiative_id: string | null }[]).filter(p => !covered.has(p.id))
    .map((p): DayTask => ({ id: p.id, title: p.title, status: p.status, priority: 'none', due: p.deadline?.slice(0, 10) ?? null, dueTime: null, notes: null, big: true, parentId: null, parent: null, circle: p.circle, initiative: p.initiative_id, who: null }))

  const mine = [...new Set([
    ...((unitsRes.data ?? []) as { org_units: { circle: string | null } | { circle: string | null }[] | null }[]).map(r => one(r.org_units)?.circle),
    ...((meRes.data?.lead_circles ?? []) as string[]),
  ].filter((c): c is string => !!c))]
  const circles = [...new Set([...mine, ...slots.filter(s => s.profile_id === userId).map(s => s.duty.circle).filter((c): c is string => !!c)])]
  const open = (columns = TASK) => any.from('deliverables').select(columns).in('status', OPEN).not('needs_review', 'is', true)
    .order('due_date', { ascending: true, nullsFirst: false }).limit(200)
  const notMine = (rows: unknown) => ((rows ?? []) as Raw[]).filter(t => t.assignee_id !== userId && !t.people?.includes(userId)).map(toTask)
  let team: DayTask[] = [], step: string | null = null
  if (circles.length) team = notMine((await open().in('circle', circles)).data)
  else if (focus.length) {
    // A task belongs to a step by itself or through its bigger task
    const steps = focus.map(f => f.initiative_id)
    const [direct, inside] = await Promise.all([
      open().in('initiative_id', steps).is('assignee_id', null),
      open(TASK.replace('projects(', 'projects!inner(')).in('projects.initiative_id', steps).is('assignee_id', null),
    ])
    const free = freeForStep(notMine([...(direct.data ?? []), ...(inside.data ?? [])]), focus)
    team = free.tasks; step = free.step
  }
  return { tasks: sortTasks([...own, ...big], today, focus), turns, circles, mine, team: sortTeam(team, today, focus), step, focus }
}

type Raw = {
  id: string; title: string; status: string; priority: string | null; due_date: string | null; due_time: string | null; notes: string | null; project_id: string | null
  circle: string | null; initiative_id: string | null; assignee_id: string | null; assignee_name: string | null; people: string[] | null
  projects: { title: string; initiative_id: string | null } | { title: string; initiative_id: string | null }[] | null
  user_profiles: { first_name: string | null; username: string | null } | { first_name: string | null; username: string | null }[] | null
}
function toTask(t: Raw): DayTask {
  const p = one(t.projects), who = one(t.user_profiles)
  return {
    id: t.id, title: t.title, status: t.status, priority: t.priority ?? 'none', due: t.due_date, dueTime: t.due_time, notes: t.notes, big: false,
    parentId: t.project_id, parent: p?.title ?? null, circle: t.circle, initiative: t.initiative_id ?? p?.initiative_id ?? null,
    who: t.assignee_id ? who?.first_name || who?.username || 'Someone' : t.assignee_name || null,
  }
}
