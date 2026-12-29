import type { SupabaseClient } from '@supabase/supabase-js'
import { GUEST_TYPE_LABEL, type GuestType } from '@/modules/m20-stays/lib/guest-type'
import { testProfiles } from '@/modules/m20-stays/lib/test-accounts'
import { initiativeProgress } from '@/modules/m07-ops/lib/initiatives'
import type { Db } from '@/core/types/database'
import { pickable } from '@/modules/year/gate'
import { arriving } from './arrivals.ts'
import { CHECK_COLUMNS, path, STEP_COLUMNS, type Check, type Measure, type PathStep, type Step, type StepWork } from './lib'
import type { Team, Work, World } from './who'

/** What the order of events reads, once, for every page that shows it. Each read is the viewer's own: the database decides */

type Card = Parameters<typeof initiativeProgress>[1][number] & { title: string; updated_at: string | null }
type Row = Parameters<typeof initiativeProgress>[2][number] & { title: string; assignee_name: string | null; updated_at: string | null }
type Here = { day: string; profile_id: string | null; name: string }

export const communityToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: process.env.COMMUNITY_TIME_ZONE || 'America/Costa_Rica' }).format(new Date())
/** A day from the address, or today. Not further back than today, nor more than a year ahead */
export function dayFrom(raw: string | string[] | undefined, today: string): string {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || raw <= today) return today
  const d = new Date(`${raw}T00:00:00Z`)
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw || d.getTime() - Date.parse(`${today}T00:00:00Z`) > 366 * 86400e3 ? today : raw
}
const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10)

export interface Order {
  steps: PathStep[]; measures: Measure[]
  /** Per project: the count and the few next things, as the step's card shows them */
  work: Record<string, StepWork>
  /** Per project: everything open, subtasks too, with who it's with */
  open: Record<string, Work[]>
  projects: { id: string; title: string; lead_user_id: string | null }[]
  world: World
  missing: boolean
}

export async function loadOrder(db: SupabaseClient, day: string): Promise<Order> {
  const [steps, checks, now, projects, people, tasks, subtasks, roles, holders, circles, members, leads, here, types, tests] = await Promise.all([
    db.from('brain_steps').select(STEP_COLUMNS),
    db.from('brain_checks').select(CHECK_COLUMNS),
    db.rpc('brain_now'),
    db.from('initiatives').select('id, title, lead_user_id, target_date').order('title'),
    pickable(db),
    db.from('projects').select('id, title, status, circle, deadline, lead_user_id, people, initiative_id, updated_at').not('initiative_id', 'is', null),
    db.from('deliverables').select('id, title, project_id, status, circle, due_date, due_time, assignee_id, assignee_name, people, needs_review, initiative_id, updated_at').order('created_at'),
    db.from('core_roles').select('id, name, place').order('sort').order('name'),
    db.from('core_role_people').select('role_id, profile_id'),
    db.from('circles').select('slug, name').is('archived_at', null).order('name'),
    db.from('org_unit_members').select('user_id, org_units(circle)'),
    db.from('user_profiles').select('id, lead_circles'),
    db.rpc('schedule_on_site', { p_from: day, p_to: plus(day, 14) }),
    // Only for who manages stays; no rows for the others
    db.rpc('schedule_people_on', { p_day: day }),
    testProfiles(db as unknown as Db),
  ])
  const measures = ((now.data ?? []) as Measure[]).map(m => ({ ...m, value: m.value == null ? null : Number(m.value), before: m.before == null ? null : Number(m.before) }))
  const order = path((steps.data ?? []) as Step[], ((checks.data ?? []) as Check[]).map(c => ({ ...c, target: c.target == null ? null : Number(c.target) })), new Map(measures.map(m => [m.key, m])))

  // The work behind each step is its project in Operations: the same count as on the project's own page
  const name = (id: string | null | undefined) => people.find(p => p.id === id)?.name ?? null
  const cards = (tasks.data ?? []) as Card[], rows = (subtasks.data ?? []) as Row[]
  const toDo = (status: string) => status !== 'done' && status !== 'later'
  const work: Record<string, StepWork> = {}, open: Record<string, Work[]> = {}
  for (const id of new Set(order.flatMap(s => s.initiative_id ?? []))) {
    const p = projects.data?.find(x => x.id === id)
    if (!p) continue
    const count = initiativeProgress(id, cards, rows)
    const mine = cards.filter(t => t.initiative_id === id && toDo(t.status))
    const card = (t: Card): Work => ({ kind: 'card', id: t.id, title: t.title, href: `/operations/${t.id}`, status: t.status, circle: t.circle ?? null, due: t.deadline ?? null, ownerId: t.lead_user_id ?? null, ownerName: null, others: (t.people ?? []).filter(x => x !== t.lead_user_id), parent: null, parentId: null, changed: t.updated_at })
    const row = (t: Row, parent: Card | null): Work => ({
      kind: 'task', id: t.id, title: t.title, href: `/operations?task=${t.id}`, status: t.status, circle: t.circle ?? null, due: t.due_date ?? null,
      ownerId: t.assignee_id ?? null, ownerName: t.assignee_id ? null : t.assignee_name, others: (t.people ?? []).filter(x => x !== t.assignee_id), parent: parent?.title ?? null, parentId: parent?.id ?? null, changed: t.updated_at,
    })
    const going = (a: Work, b: Work) => Number(b.status === 'in_progress') - Number(a.status === 'in_progress')
    const own = [...mine.map(card), ...rows.filter(t => !t.project_id && t.initiative_id === id && toDo(t.status)).map(t => row(t, null))].sort(going)
    // A draft nobody confirmed yet isn't work, as in the count
    open[id] = [...own.filter(x => x.kind === 'card' || !rows.find(r => r.id === x.id)?.needs_review), ...mine.flatMap(t => rows.filter(r => r.project_id === t.id && toDo(r.status) && !r.needs_review).map(r => row(r, t)))]
    work[id] = { title: p.title, lead: name(p.lead_user_id), until: p.target_date, done: count.stepsDone, total: count.steps, next: own.slice(0, 4).map(x => ({ id: x.id, title: x.title, who: name(x.ownerId) ?? x.ownerName, href: x.href })) }
  }

  // Who is here: the schedule's own answer (stays, the team's word, days away)
  const nights = ((here.data ?? []) as Here[]).filter((h): h is Here & { profile_id: string } => !!h.profile_id)
  const onDay = new Set(nights.filter(h => h.day === day).map(h => h.profile_id))
  const arrivals = arriving((here.data ?? []) as Here[], day).map(a => ({ ...a, name: name(a.id) ?? a.name })).filter(a => !a.id || !tests.has(a.id))
  const byType = new Map<string, string[]>()
  for (const t of (types.data ?? []) as { profile_id: string; stay_type: string }[]) byType.set(t.stay_type, [...(byType.get(t.stay_type) ?? []), t.profile_id])
  const unit = (m: { org_units: unknown }) => (Array.isArray(m.org_units) ? m.org_units[0] : m.org_units) as { circle: string } | null
  const inCircle = (slug: string) => [...new Set([
    ...(leads.data ?? []).filter(p => ((p.lead_circles ?? []) as string[]).includes(slug)).map(p => p.id as string),
    ...(members.data ?? []).filter(m => unit(m)?.circle === slug).map(m => m.user_id as string),
  ])]
  const anywhere = new Set((roles.data ?? []).filter(r => r.place !== 'on_site').map(r => r.id))
  const world: World = {
    people: people.map(p => (tests.has(p.id) ? { ...p, test: true } : p)), day, here: [...onDay], soon: arrivals.flatMap(a => a.id ?? []), arrivals,
    remote: [...new Set((holders.data ?? []).flatMap(h => (h.profile_id && anywhere.has(h.role_id) ? [h.profile_id as string] : [])))],
    roles: (roles.data ?? []).map((r): Team => ({ key: r.id, name: r.name, people: (holders.data ?? []).flatMap(h => (h.role_id === r.id && h.profile_id ? [h.profile_id as string] : [])) })),
    circles: (circles.data ?? []).map((c): Team => ({ key: c.slug, name: c.name, people: inCircle(c.slug) })),
    types: [...byType].map(([k, ids]): Team => ({ key: k, name: GUEST_TYPE_LABEL[k as GuestType] ?? k, people: ids })).sort((a, b) => a.name.localeCompare(b.name)),
  }
  return { steps: order, measures, work, open, projects: (projects.data ?? []) as Order['projects'], world, missing: !!steps.error }
}

/** Who is on site on each of these days, for scenarios set on another day than the one loaded */
export async function hereOn(db: SupabaseClient, days: string[]): Promise<Record<string, string[]>> {
  const lists = await Promise.all(days.map(d => db.rpc('schedule_on_site', { p_from: d, p_to: d })))
  return Object.fromEntries(days.map((d, i) => [d, [...new Set(((lists[i].data ?? []) as Here[]).flatMap(h => h.profile_id ?? []))]]))
}
