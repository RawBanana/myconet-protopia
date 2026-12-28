import type { SupabaseClient } from '@supabase/supabase-js'

/** Admin › WhatsApp › Team, "Ask and change anything": reads and writes around the central tools (public.hub_call) */

export interface HubPerson { user_id: string; name: string; anything: boolean }
export interface HubChange { id: string; name: string; surface: 'whatsapp' | 'mcp' | 'portal'; label: string; status: 'pending' | 'done' | 'cancelled' | 'undone'; can_undo: boolean; created_at: string }
export interface HubKey { id: string; label: string; created_at: string; used_at: string | null }
export interface HubData { people: HubPerson[]; changes: HubChange[]; keys: HubKey[] }

const nameOf = (p: { first_name?: string | null; last_name?: string | null; username?: string | null } | undefined) => [p?.first_name, p?.last_name].filter(Boolean).join(' ').trim() || p?.username || 'Someone'

/** `db` is the service client, `me` the signed-in admin's own (keys are theirs alone) */
export async function readHub(db: SupabaseClient, me: SupabaseClient): Promise<HubData> {
  const [people, changes, keys] = await Promise.all([
    db.from('whatsapp_team_people').select('user_id, anything').order('updated_at'),
    db.from('hub_calls').select('id, user_id, surface, tool, label, status, created_at').neq('status', 'failed').order('created_at', { ascending: false }).limit(40),
    me.rpc('hub_key_list'),
  ])
  for (const r of [people, changes, keys]) if (r.error) throw new Error(r.error.message)
  const ids = [...new Set([...(people.data ?? []), ...(changes.data ?? [])].map(x => x.user_id as string))]
  const { data: profiles } = ids.length ? await db.from('user_profiles').select('id, first_name, last_name, username').in('id', ids) : { data: [] }
  const names = new Map((profiles ?? []).map(p => [p.id as string, nameOf(p)]))
  return {
    people: (people.data ?? []).map(p => ({ user_id: p.user_id as string, name: names.get(p.user_id as string) ?? 'Someone', anything: p.anything === true })),
    changes: (changes.data ?? []).map(({ user_id, tool, ...c }) => ({ ...c, name: names.get(user_id as string) ?? 'Someone', can_undo: c.status === 'done' && tool === 'change' })) as HubChange[],
    keys: (keys.data ?? []) as HubKey[],
  }
}

/** Taken back with the rights of the person who made it */
export async function undoHubChange(db: SupabaseClient, id: string) {
  const { data: c, error } = await db.from('hub_calls').select('user_id, surface').eq('id', id).maybeSingle()
  if (error || !c) throw new Error('I can\'t find that change.')
  const r = await db.rpc('hub_call', { p_user: c.user_id, p_surface: c.surface, p_tool: 'undo', p_args: { id } })
  const failed = r.error?.message ?? (r.data as { error?: string } | null)?.error
  if (failed) throw new Error(failed)
}
