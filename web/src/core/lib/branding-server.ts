import { cache } from 'react'
import { BRANDING_SELECT, NO_BRANDING, type Branding } from './branding'
import type { Db } from '@/core/types/database'

const KEEP_MS = 10 * 60_000
let kept: { at: number; branding: Branding } | null = null

/** The community's logo and banner, fetched once per request. */
export const loadBranding = cache(async (supabase: Db): Promise<Branding> => {
  const { data } = await supabase.from('community_settings').select(BRANDING_SELECT).maybeSingle()
  if (data) kept = { at: Date.now(), branding: data }
  return (data) ?? NO_BRANDING
})

/**
 * The same for a page's title, icon and link preview, up to ten minutes old: every link the browser gets ready asks for
 * those again, some twenty reads of this one row each time a page opened. It's the same for everyone, signed in or not.
 */
export async function loadBrandingForHead(supabase: Db): Promise<Branding> {
  return kept && Date.now() - kept.at < KEEP_MS ? kept.branding : loadBranding(supabase)
}
