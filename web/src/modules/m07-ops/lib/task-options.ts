import type { TaskPerson, TaskProjectOption, TaskTeamOption } from '../TaskModal'
import type { Db } from '@/core/types/database'

/**
 * What a task's pop-up offers (v4.34.0): everyone a task can be given to (shared admin accounts left out), the
 * open projects it can be filed into, and the circles' teams (org_units of kind 'team'). The task's own project
 * is added by the caller when it isn't open any more.
 */
export async function loadTaskOptions(supabase: Db): Promise<{ people: TaskPerson[]; projectOptions: TaskProjectOption[]; teams: TaskTeamOption[] }> {
  const [{ people, teams }, p] = await Promise.all([
    loadPeopleAndTeams(supabase),
    supabase.from('projects').select('id, title, circle, team_id').in('status', OPEN).order('title'),
  ])
  return { people, projectOptions: (p.data ?? []), teams }
}

const OPEN = ['pending', 'backlog', 'in_progress', 'review']
/** The open ones of tasks a page already read, as loadTaskOptions gives them */
export const openProjectOptions = (rows: (TaskProjectOption & { status: string })[]): TaskProjectOption[] =>
  rows.filter(p => OPEN.includes(p.status)).map(({ id, title, circle, team_id }) => ({ id, title, circle, team_id })).sort((a, b) => a.title.localeCompare(b.title))

/** Without the projects, for a page that read them. `names`: everyone, shared admin accounts too, by id */
export async function loadPeopleAndTeams(supabase: Db): Promise<{ people: TaskPerson[]; teams: TaskTeamOption[]; names: Record<string, { first_name: string | null; username: string | null }> }> {
  const [u, t] = await Promise.all([
    supabase.from('user_profiles').select('id, first_name, last_name, username, avatar_url').order('first_name'),
    supabase.from('org_units').select('id, name, circle').eq('kind', 'team').order('sort_order'),
  ])
  const rows = u.data ?? []
  return {
    people: rows
      .map(r => ({ id: r.id, name: [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || r.username || 'Member', username: r.username ?? null, avatar_url: r.avatar_url ?? null }))
      .filter(r => !/admin/i.test(`${r.name} ${r.username ?? ''}`)),
    teams: (t.data ?? []),
    names: Object.fromEntries(rows.map(r => [r.id, { first_name: r.first_name ?? null, username: r.username ?? null }])),
  }
}
