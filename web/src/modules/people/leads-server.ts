import type { SupabaseClient } from '@supabase/supabase-js'
import type { Db } from '@/core/types/database'
import { alike, type Lead } from './leads'
import { timelineArgs, type TimelineOf, type TimelinePage } from './timeline-words'

/** Leads and one person's timeline, read with the viewer's own session: the database decides (leads: admins only) */

const rpc = (supabase: Db) => supabase as unknown as SupabaseClient

/** Every lead, the latest first; null when they can't be read */
export async function loadLeads(supabase: Db): Promise<Lead[] | null> {
  const { data, error } = await rpc(supabase).rpc('leads_list')
  return error ? null : (data as Lead[])
}
/** One lead and who could be the same person; null when there's no such lead. Throws when it can't be read, so a slow moment isn't "not found" */
export async function loadLead(supabase: Db, id: string): Promise<{ lead: Lead; same: Lead[] } | null> {
  const { data, error } = await rpc(supabase).rpc('leads_list', { p_lead: id })
  if (error) throw new Error(error.message)
  const all = data as Lead[], lead = all.find(l => l.id === id)
  return lead ? { lead, same: alike(all, lead) } : null
}

/** The newest part of someone's timeline; null when it can't be read */
export async function loadTimeline(supabase: Db, who: TimelineOf): Promise<TimelinePage | null> {
  const { data, error } = await rpc(supabase).rpc('person_timeline', timelineArgs(who))
  return error ? null : (data as TimelinePage)
}
