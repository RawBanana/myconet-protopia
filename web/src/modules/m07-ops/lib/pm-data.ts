import { createServiceClient } from '@/core/lib/supabase/service'
import type { AgentSuggestion, PmAction, SuggestionSource } from '../types'
import type { Db } from '@/core/types/database'
import { one } from '@/core/lib/rows'

type Joined<T> = T | T[] | null
/** What decisions.ts reads of a task, a task's meeting line and a meeting */
export interface SourceTask {
  id: string; title: string; status: string; needs_review: boolean; notes: string | null; due_date: string | null; due_time: string | null; priority: string | null
  circle: string | null; team_id: string | null; project_id: string | null; assignee_id: string | null; assignee_name: string | null
  source_meeting_id: string | null; source_item: string | null; created_by: string | null; created_at: string | null
  projects: Joined<{ title: string; is_chores: boolean; circle: string | null; created_by: string | null; lead_user_id: string | null }>
  user_profiles: Joined<{ first_name: string | null; username: string | null }>
}
export interface MeetingLink { deliverable_id: string; meeting_id: string; item_index: number | null; item_text: string; person_name: string | null }
export interface SourceMeeting { id: string; title: string; meeting_date: string | null; created_at: string; circle: string | null; attendees: string[] | null; action_items: { text?: string; speaker?: string | null }[] | null }

/**
 * The project manager's open suggestions (the person's own session) and its own changes of the last two
 * weeks (agent_actions is admin-only to read, so these few fields come through the server). `withSources` adds where
 * each suggestion's tasks came from.
 */
export async function loadSuggestions(supabase: Db): Promise<{ suggestions: AgentSuggestion[]; actions: PmAction[] }> {
  const since = new Date(Date.now() - 14 * 86400_000).toISOString()
  const [{ data: sugs }, { data: acts }] = await Promise.all([
    supabase.from('agent_suggestions').select('id, circle, kind, payload, reason, created_at').eq('status', 'open').order('created_at'),
    loadRecentActions(since),
  ])
  const actions = (acts ?? []).map(a => {
    const d = a.detail as Record<string, any>
    const label = String(a.action).startsWith('do_') ? String(d.summary ?? '')
      : a.action === 'pm_merge' ? `${d.kept} ⟵ ${d.dropped?.title ?? ''}`
      : a.action === 'pm_move' ? `${d.title} → ${d.project ?? 'a project'}`
      : `${d.title} → ${d.person ?? ''}`
    return { id: a.id as string, action: a.action as string, circle: (d.circle ?? '') as string, label, reason: (d.reason ?? null) as string | null }
  })
  return { suggestions: (sugs ?? []) as AgentSuggestion[], actions }
}

/** The tasks a suggestion is about */
export const suggestionTasks = (s: AgentSuggestion): string[] => {
  const p = s.payload as { keep?: unknown; drop?: unknown; task?: unknown; tasks?: unknown }
  return [p.keep, p.drop, p.task, ...(Array.isArray(p.tasks) ? p.tasks : [])].filter((x): x is string => typeof x === 'string')
}

/**
 * Where each suggestion's tasks came from (v4.77.0: Oscar wanted to see "where the project manager is pulling this
 * info from": the meeting, its date, who said it): the meeting and the line it was drafted from, who said it
 * (Fireflies' speaker on that action item), or who added it by hand. Read with the person's own session, so a
 * meeting they may not open shows without its title. The tasks, links and meetings are the ones decisions.ts already
 * read: the two lists are mostly about the same tasks.
 */
export function withSources(suggestions: AgentSuggestion[], tasks: SourceTask[], link: Map<string, MeetingLink>, meeting: Map<string, SourceMeeting>, person: Map<string, string | null>): AgentSuggestion[] {
  const about = new Set(suggestions.flatMap(suggestionTasks))
  if (!about.size) return suggestions
  const rows = tasks.filter(t => about.has(t.id))
  const source = new Map(rows.map(t => {
    const l = link.get(t.id)
    const mid = l?.meeting_id ?? t.source_meeting_id
    const m = mid ? meeting.get(mid) : undefined
    const project = one(t.projects)
    const item = m && l?.item_index != null && Array.isArray(m.action_items) ? m.action_items[l.item_index] : undefined
    const said = (t.source_item ?? l?.item_text ?? item?.text ?? '').trim()
    const out: SuggestionSource = {
      task_id: t.id, title: t.title, status: t.status, draft: t.needs_review,
      project: project && !project.is_chores ? project.title : null,
      person: (t.assignee_id ? person.get(t.assignee_id) : null) ?? t.assignee_name ?? null,
      due_date: t.due_date, priority: t.priority && t.priority !== 'none' ? t.priority : null,
      notes: t.notes?.trim() ? t.notes.trim().slice(0, 400) : null,
      meeting: mid ? { id: mid, title: m?.title ?? null, date: m ? (m.meeting_date ?? m.created_at) : null, circle: m?.circle ?? null, attendees: (m?.attendees ?? []).slice(0, 20) } : null,
      said: mid && said ? said.slice(0, 400) : null,
      said_by: item?.speaker?.trim() || l?.person_name?.trim() || null,
      added_by: t.created_by ? person.get(t.created_by) ?? null : null,
      added_at: t.created_at,
      edit: { circle: t.circle, team_id: t.team_id, project_id: t.project_id, assignee_id: t.assignee_id, assignee_name: t.assignee_name, priority: t.priority ?? 'none', due_date: t.due_date, due_time: t.due_time },
    }
    return [t.id, out]
  }))
  return suggestions.map(s => ({ ...s, sources: [...new Set(suggestionTasks(s))].map(id => source.get(id)).filter((x): x is SuggestionSource => !!x) }))
}

/** Open suggestions per circle, for the circles' "Project manager" buttons */
export async function suggestionCountsByCircle(supabase: Db): Promise<Record<string, number>> {
  const { data } = await supabase.from('agent_suggestions').select('circle').eq('status', 'open')
  const out: Record<string, number> = {}
  for (const s of data ?? []) out[s.circle as string] = (out[s.circle as string] ?? 0) + 1
  return out
}

/** The agent's own recent changes. Without the service key (a community that hasn't set it) the panel is just empty. */
async function loadRecentActions(since: string): Promise<{ data: { id: string; action: string; detail: unknown }[] | null }> {
  try {
    return await createServiceClient().from('agent_actions').select('id, action, detail').or('action.like.pm_%,action.like.do_%').is('undone_at', null).gte('created_at', since).order('created_at', { ascending: false }).limit(40)
  } catch (e) {
    console.error('[pm-data] recent agent actions skipped:', (e as Error).message)
    return { data: null }
  }
}
