import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Team check-ins: reads and writes the whatsapp_team_* tables (instance/migrations/20270201900000_protopia_whatsapp_team.sql)
 * for Admin › WhatsApp › Team. Called with the service client after the admin check (gate.ts).
 */

export interface TeamSettings {
  daily_on: boolean
  timezone: string
  apply_mode: 'apply' | 'confirm'
  template_name: string
  open_hours: number
  auto_asks_on?: boolean
  arrivals_ask_at?: string
  // Guest community invite (instance/migrations/20270209900000_protopia_whatsapp_community_invite.sql)
  community_invite_on?: boolean
  community_invite_at?: string
  community_invite_link?: string | null
  community_invite_lang?: 'en' | 'es'
  community_invite_template?: string
}

/** A guest arriving tomorrow who gets (or got) the community invite */
export interface InviteGuest { first_name: string; phone: string; check_in: string; already_sent: boolean }

export const COMMUNITY_LINK = /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]+$/

/** Drops the ?mode=… tail WhatsApp adds when sharing, so "https://chat.whatsapp.com/AbC?mode=x" is accepted */
export function cleanCommunityLink(raw: unknown): string | null {
  const v = String(raw ?? '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '')
  if (!v) return null
  if (!COMMUNITY_LINK.test(v)) throw new Error('Paste the WhatsApp community invite link, like https://chat.whatsapp.com/AbC123.')
  return v
}

export interface TeamPerson {
  user_id: string
  name: string
  phone: string
  language: 'en' | 'es'
  daily_tasks: boolean
  send_at: string
  days: number[]
  how_many: number
}

export interface TeamAsk {
  id: string
  kind: 'daily_tasks' | 'question' | 'on_demand'
  user_id: string | null
  name: string
  body: string
  status: string
  answer: string | null
  answer_summary: string | null
  answered_at: string | null
  created_at: string
}

export interface TeamChange {
  id: string
  deliverable_id: string | null
  task_title: string | null
  task_project: string | null
  field: string
  old_value: string | null
  new_value: string | null
  state: string
  created_at: string
  name: string
}

export interface Member { id: string; name: string }

const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')
const nameOf = (p: { first_name?: string | null; last_name?: string | null; username?: string | null } | null | undefined) =>
  [p?.first_name, p?.last_name].filter(Boolean).join(' ').trim() || p?.username || 'Someone'

export async function readTeam(db: SupabaseClient) {
  const [settings, people, asks, changes, members, invites] = await Promise.all([
    db.from('whatsapp_team_settings').select('*').eq('id', true).maybeSingle(),
    db.from('whatsapp_team_people').select('user_id, phone, language, daily_tasks, send_at, days, how_many').order('updated_at'),
    db.from('whatsapp_team_asks').select('id, kind, user_id, body, status, answer, answer_summary, answered_at, created_at').order('created_at', { ascending: false }).limit(40),
    db.from('whatsapp_team_changes').select('id, ask_id, deliverable_id, field, old_value, new_value, state, created_at').order('created_at', { ascending: false }).limit(60),
    db.from('user_profiles').select('id, first_name, last_name, username').order('first_name').limit(1000),
    // Missing until the community invite migration is applied: the page then just doesn't list anyone
    db.rpc('whatsapp_community_invite_preview'),
  ])
  for (const r of [settings, people, asks, changes]) if (r.error) throw new Error(r.error.message)
  const names = new Map<string, string>((members.data ?? []).map(m => [m.id as string, nameOf(m)]))
  const askOwner = new Map<string, string | null>((asks.data ?? []).map(a => [a.id as string, a.user_id as string | null]))
  const taskIds = [...new Set((changes.data ?? []).map(c => c.deliverable_id).filter(Boolean))] as string[]
  const titles = new Map<string, { title: string; project: string | null }>()
  if (taskIds.length) {
    const { data } = await db.from('deliverables').select('id, title, project_id').in('id', taskIds)
    for (const t of data ?? []) titles.set(t.id as string, { title: t.title as string, project: (t.project_id as string | null) ?? null })
  }
  return {
    settings: (settings.data ?? { daily_on: false, timezone: 'America/Costa_Rica', apply_mode: 'apply', template_name: 'protopia_team_checkin', open_hours: 36 }) as TeamSettings,
    people: (people.data ?? []).map(p => ({ ...p, send_at: String(p.send_at).slice(0, 5), name: names.get(p.user_id as string) ?? 'Someone' })) as TeamPerson[],
    asks: (asks.data ?? []).map(a => ({ ...a, name: names.get(a.user_id as string) ?? 'Someone' })) as TeamAsk[],
    changes: (changes.data ?? []).map(c => ({
      ...c,
      task_title: c.deliverable_id ? titles.get(c.deliverable_id as string)?.title ?? null : null,
      task_project: c.deliverable_id ? titles.get(c.deliverable_id as string)?.project ?? null : null,
      name: names.get(askOwner.get(c.ask_id as string) ?? '') ?? '',
    })) as TeamChange[],
    members: [...names].map(([id, name]) => ({ id, name })) as Member[],
    invites: (invites.error ? [] : invites.data ?? []).map((g: InviteGuest) => ({
      first_name: g.first_name, phone: g.phone, check_in: g.check_in, already_sent: g.already_sent })) as InviteGuest[],
  }
}

export async function saveSettings(db: SupabaseClient, raw: Record<string, unknown>, by: string) {
  const row = {
    daily_on: raw.daily_on === true,
    apply_mode: raw.apply_mode === 'confirm' ? 'confirm' : 'apply',
    template_name: /^[a-z0-9_]{1,200}$/.test(String(raw.template_name ?? '')) ? String(raw.template_name) : 'protopia_team_checkin',
    open_hours: Math.max(1, Math.min(168, Math.round(Number(raw.open_hours) || 36))),
    ...(typeof raw.auto_asks_on === 'boolean' ? { auto_asks_on: raw.auto_asks_on } : {}),
    ...(/^\d{2}:\d{2}/.test(String(raw.arrivals_ask_at ?? '')) ? { arrivals_ask_at: String(raw.arrivals_ask_at).slice(0, 5) } : {}),
    ...('community_invite_link' in raw ? { community_invite_link: cleanCommunityLink(raw.community_invite_link) } : {}),
    ...(typeof raw.community_invite_on === 'boolean' ? { community_invite_on: raw.community_invite_on } : {}),
    ...(/^\d{2}:\d{2}/.test(String(raw.community_invite_at ?? '')) ? { community_invite_at: String(raw.community_invite_at).slice(0, 5) } : {}),
    ...(raw.community_invite_lang === 'en' || raw.community_invite_lang === 'es' ? { community_invite_lang: raw.community_invite_lang } : {}),
    ...(/^[a-z0-9_]{1,200}$/.test(String(raw.community_invite_template ?? '')) ? { community_invite_template: String(raw.community_invite_template) } : {}),
    updated_at: new Date().toISOString(),
    updated_by: by,
  }
  if (row.community_invite_on && !('community_invite_link' in row ? row.community_invite_link : raw.community_invite_link))
    throw new Error('Add the community link before turning the invite on.')
  const { error } = await db.from('whatsapp_team_settings').update(row).eq('id', true)
  if (error) throw new Error(error.message)
}

export async function savePerson(db: SupabaseClient, raw: Record<string, unknown>, by: string) {
  const phone = digits(raw.phone)
  if (!/^[0-9]{6,16}$/.test(phone)) throw new Error('Type the WhatsApp number with its country code, e.g. +506 8888 1111.')
  if (typeof raw.user_id !== 'string' || !raw.user_id) throw new Error('Choose a person.')
  const days = Array.isArray(raw.days) ? [...new Set(raw.days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))] : [1, 2, 3, 4, 5]
  const sendAt = /^\d{2}:\d{2}$/.test(String(raw.send_at ?? '')) ? String(raw.send_at) : '08:45'
  const { error } = await db.from('whatsapp_team_people').upsert({
    user_id: raw.user_id,
    phone,
    language: raw.language === 'es' ? 'es' : 'en',
    daily_tasks: raw.daily_tasks === true,
    send_at: sendAt,
    days,
    how_many: Math.max(1, Math.min(10, Math.round(Number(raw.how_many) || 5))),
    updated_at: new Date().toISOString(),
    updated_by: by,
  })
  if (error) throw new Error(error.code === '23505' ? 'That number is already on the list for someone else.' : error.message)
}

export async function removePerson(db: SupabaseClient, userId: string) {
  const { error } = await db.from('whatsapp_team_people').delete().eq('user_id', userId)
  if (error) throw new Error(error.message)
}

export async function sendQuestion(db: SupabaseClient, userId: string, text: string, by: string) {
  const { data, error } = await db.rpc('whatsapp_team_ask', { p_user: userId, p_text: text, p_by: by })
  if (error) throw new Error(error.message)
  return data as string
}

export async function decideChange(db: SupabaseClient, id: string, action: 'undo' | 'apply' | 'dismiss', by: string) {
  const { error } = await db.rpc('whatsapp_team_decide', { p_change: id, p_action: action, p_by: by })
  if (error) throw new Error(error.message)
}
