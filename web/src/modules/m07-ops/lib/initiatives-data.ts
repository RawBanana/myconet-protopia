import type { Db } from '@/core/types/database'
import type { Initiative } from './initiatives'

export const INITIATIVE_SELECT = 'id, title, description, status, lead_user_id, start_date, target_date, created_by'

/** Every project, and which project each task is in, by the task's id */
export interface InitiativeData {
  initiatives: Initiative[]
  ofTask: Record<string, string>
  ofOwn: Record<string, string>
}

/**
 * The projects (the layer above tasks) and their tasks' links, apart from the board's own queries: null when they can't
 * be read (a visitor, or a database without migration 20270214900000 yet), and then the board works as it did, without
 * them.
 */
export async function loadInitiatives(supabase: Db): Promise<InitiativeData | null> {
  const [i, tasks, own] = await Promise.all([
    supabase.from('initiatives').select(INITIATIVE_SELECT).order('title'),
    supabase.from('projects').select('id, initiative_id').not('initiative_id', 'is', null),
    supabase.from('deliverables').select('id, initiative_id').not('initiative_id', 'is', null),
  ])
  if (i.error || tasks.error || own.error) return null
  const links = (rows: { id: string; initiative_id: string | null }[]) => Object.fromEntries(rows.map(r => [r.id, r.initiative_id as string]))
  return { initiatives: i.data as Initiative[], ofTask: links(tasks.data), ofOwn: links(own.data) }
}

/** The projects alone, for a page whose own rows carry initiative_id. Null when they can't be read */
export async function loadInitiativeList(supabase: Db): Promise<Initiative[] | null> {
  const { data, error } = await supabase.from('initiatives').select(INITIATIVE_SELECT).order('title')
  return error ? null : (data as Initiative[])
}

/** Put a task in a project, or take it out (null). The error to show, or null when it's saved. */
export async function setTaskInitiative(supabase: Db, kind: 'task' | 'own', id: string, initiativeId: string | null): Promise<string | null> {
  // RLS rejects silently (0 rows, no error), so ask for the row back to tell
  const { data, error } = await supabase.from(kind === 'task' ? 'projects' : 'deliverables').update({ initiative_id: initiativeId }).eq('id', id).select('id')
  if (error) return error.message
  return data.length ? null : 'The database didn’t allow this change for your account. Ask a lead of the task’s circle or an admin.'
}
