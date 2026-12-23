import type { SupabaseClient } from '@supabase/supabase-js'
import { moduleOn } from '@/core/lib/modules'
import { isAdmin } from '@/core/lib/roles'
import { createClient } from '@/core/lib/supabase/server'
import type { Audience, PlaybookPage, PlaybookVersion } from './lib'

/**
 * Reads the Playbook as the person asking (never the service client), so row security decides which pages come back.
 * The tables aren't in the generated types yet.
 */
export const MIGRATION = 'instance/migrations/20270213900000_protopia_playbook.sql'
export const PAGE_COLUMNS = 'id, slug, section, title, summary, body, audience, sort, updated_at'

export interface PlaybookViewer { db: SupabaseClient; signedIn: boolean; admin: boolean }

/** Who's asking, or null when the module is off */
export async function playbookViewer(): Promise<PlaybookViewer | null> {
  if (!moduleOn('playbook')) return null
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { data: profile } = user
    ? await supabase.from('user_profiles').select('role').eq('id', user.id).maybeSingle()
    : { data: null }
  return { db: supabase as unknown as SupabaseClient, signedIn: !!user, admin: isAdmin(profile?.role ?? '') }
}

const missing = (e: { code?: string }) => e.code === 'PGRST205' || e.code === '42P01' || e.code === 'PGRST202'

export function storeError(e: { code?: string; message: string }): string {
  if (missing(e)) return `The Playbook needs a database change that hasn’t been applied yet (${MIGRATION}).`
  if (e.code === '23505') return 'Another page already has this address. Use another title.'
  if (e.code === '42501') return 'Only admins change the Playbook.'
  return e.message
}

export async function listPages(db: SupabaseClient): Promise<PlaybookPage[]> {
  const { data, error } = await db.from('playbook_pages').select(PAGE_COLUMNS).order('sort').order('title')
  if (error) throw new Error(storeError(error))
  return (data ?? []) as PlaybookPage[]
}

/** The layer this person reads up to; the public one when it can't be read */
export async function readLevel(db: SupabaseClient): Promise<Audience> {
  const { data } = await db.rpc('playbook_level')
  return data === 'team' || data === 'residents' ? data : 'everyone'
}

/** A page's earlier versions, newest first (admins; nobody else gets rows) */
export async function listVersions(db: SupabaseClient, pageId: string): Promise<PlaybookVersion[]> {
  const { data } = await db.from('playbook_versions').select('id, title, section, summary, body, audience, sort, written_at')
    .eq('page_id', pageId).order('replaced_at', { ascending: false }).limit(20)
  return (data ?? []) as PlaybookVersion[]
}
