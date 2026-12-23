import type { SupabaseClient } from '@supabase/supabase-js'
import type { Db } from '@/core/types/database'

/** Badges (instance/migrations/20270219900000_protopia_badges.sql). The generated types don't have Protopia's own tables. */
export interface Badge {
  key: string; title: string; description: string; hint: string
  glyph: string; color: string; how: 'given' | 'earned'; active: boolean
}
export interface Award {
  id: string; badge_key: string; user_id: string; edition: string; reason: string | null; awarded_at: string
  link: string; shared_at: string | null; share_name: string | null; share_reason: boolean
}
export interface GivenAward extends Award { who: string }
export interface SharedBadge {
  title: string; edition: string; description: string; glyph: string; color: string
  name: string; reason: string | null; earned_at: string
}
export interface ProfileBadge { link: string; title: string; edition: string; glyph: string; color: string }

export const badgesDb = (db: Db) => db as unknown as SupabaseClient

const AWARD = 'id, badge_key, user_id, edition, reason, awarded_at, link, shared_at, share_name, share_reason'
type Name = { first_name: string | null; last_name: string | null; username: string }
export const nameOf = (p: Name | null | undefined) => [p?.first_name, p?.last_name].filter(Boolean).join(' ') || p?.username || 'Someone'

export async function loadBadges(db: Db): Promise<Badge[]> {
  const { data } = await badgesDb(db).from('badges').select('key, title, description, hint, glyph, color, how, active').order('sort_order').order('created_at')
  return (data ?? []) as Badge[]
}

export async function loadMyAwards(db: Db, userId: string): Promise<Award[]> {
  const { data } = await badgesDb(db).from('badge_awards').select(AWARD).eq('user_id', userId).is('taken_back_at', null).order('awarded_at', { ascending: false })
  return (data ?? []) as Award[]
}

/** The newest badges people gave (admins; the database checks) */
export async function loadGiven(db: Db): Promise<GivenAward[]> {
  const { data } = await badgesDb(db).from('badge_awards')
    .select(`${AWARD}, user:user_profiles!badge_awards_user_id_fkey(first_name, last_name, username)`)
    .is('taken_back_at', null).not('awarded_by', 'is', null).order('awarded_at', { ascending: false }).limit(30)
  return ((data ?? []) as unknown as (Award & { user: Name | null })[]).map(({ user, ...a }) => ({ ...a, who: nameOf(user) }))
}

/** A shared badge's public page; null when there's none, or its person stopped sharing it */
export async function loadSharedBadge(db: Db, link: string): Promise<SharedBadge | null> {
  if (!/^[0-9a-f]{20}$/.test(link)) return null
  const { data } = await badgesDb(db).rpc('shared_badge', { p_link: link })
  return ((data ?? []) as SharedBadge[])[0] ?? null
}

/** The badges someone shares, for their profile */
export async function loadProfileBadges(db: Db, userId: string): Promise<ProfileBadge[]> {
  const { data } = await badgesDb(db).rpc('shared_badges_of', { p_user: userId })
  return (data ?? []) as ProfileBadge[]
}
