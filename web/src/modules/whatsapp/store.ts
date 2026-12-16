import type { SupabaseClient } from '@supabase/supabase-js'
import { normaliseRule, type AutoRule } from './rules'

/**
 * The automatic-reply rules and their log, read and written by the portal's server with the service client, after the
 * route has checked the person is an admin. The tables come from
 * instance/migrations/20270125900000_protopia_whatsapp_rules.sql.
 */

export const MIGRATION = 'instance/migrations/20270125900000_protopia_whatsapp_rules.sql'

export const RULE_COLUMNS =
  'id, name, enabled, position, trigger, keywords, hours, response_kind, response_text, template_name, template_language, ' +
  'template_params, delay_seconds, cooldown_hours, stop_after'

export interface RuleRun {
  id: string
  rule_id: string | null
  rule_name: string
  contact_phone: string
  due_at: string
  status: 'pending' | 'sending' | 'sent' | 'skipped' | 'failed'
  reply: string | null
  error: string | null
  created_at: string
  sent_at: string | null
}

/** A database error in words; a missing table means the migration hasn't been applied */
export function storeError(e: { code?: string; message: string }): string {
  if (e.code === 'PGRST205' || e.code === '42P01') return `Automatic replies need a database change that hasn't been applied yet (${MIGRATION}).`
  return e.message
}

export async function readRules(db: SupabaseClient): Promise<AutoRule[]> {
  const { data, error } = await db.from('whatsapp_auto_rules').select(RULE_COLUMNS).order('position').order('created_at')
  if (error) throw new Error(storeError(error))
  return ((data ?? []) as unknown as Partial<AutoRule>[]).map(normaliseRule)
}

export async function readRuns(db: SupabaseClient, limit = 30): Promise<RuleRun[]> {
  const { data, error } = await db.from('whatsapp_auto_rule_runs')
    .select('id, rule_id, rule_name, contact_phone, due_at, status, reply, error, created_at, sent_at')
    .order('created_at', { ascending: false }).limit(limit)
  if (error) throw new Error(storeError(error))
  return (data ?? []) as RuleRun[]
}

/** The fields a rule is saved with (id and timestamps aside) */
export function ruleFields(r: AutoRule, by: string) {
  const { id: _id, ...rest } = r
  return { ...rest, updated_at: new Date().toISOString(), updated_by: by }
}
