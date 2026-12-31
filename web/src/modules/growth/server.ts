import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/core/lib/supabase/service'
import { CODE, readGrowth, type Growth, type Link, type Tags } from './lib'

/** Everything the page shows, in one read; null for anyone who isn't on the team, and before its database file is run */
export async function loadGrowth(db: unknown): Promise<Growth | null> {
  const { data, error } = await (db as SupabaseClient).rpc('growth_now')
  return error ? null : readGrowth(data)
}

/** The link someone first came by (admins; null when there is none) */
export async function loadLinkOf(db: unknown, lead: string | null | undefined): Promise<Pick<Link, 'code' | 'name' | 'source'> | null> {
  if (!lead) return null
  const { data, error } = await (db as SupabaseClient).rpc('growth_link_of', { p_lead: lead })
  return error ? null : data as Pick<Link, 'code' | 'name' | 'source'> | null
}

// For the server only, with the service role: the database lets nobody else in
const service = () => createServiceClient() as unknown as SupabaseClient

/** Someone opened a link: where it goes, counted unless it is a robot */
export async function follow(code: string, count: boolean): Promise<Tags | null> {
  if (!CODE.test(code)) return null
  const { data, error } = await service().rpc('growth_follow', { p_code: code, p_count: count })
  if (error) console.error('growth follow', error.message)
  return (data as Tags | null) ?? null
}

/** A stay request that came by a link. Never stops the request */
export async function stayCame(stay: string, code: string): Promise<void> {
  const { error } = await service().rpc('growth_arrived', { p_kind: 'stay', p_ref: stay, p_code: code })
  if (error) console.error('growth arrived', error.message)
}

/** The link of a post on its way to the schedule; null when it can't be made, and the post goes without */
export async function linkForPost(p: { post_id: string; name: string; target: string; source: string; campaign: string | null }, by: string): Promise<Tags | null> {
  const { data, error } = await service().rpc('growth_link_for_post', { p, p_by: by })
  if (error) console.error('growth link', error.message)
  return error ? null : data as Tags | null
}
