import type { SupabaseClient } from '@supabase/supabase-js'
import { inTestScope, normaliseTestSettings, SAFE_TEST_SETTINGS, type TestSettings } from './rules'
import { storeError } from './store'

/**
 * Test mode for automations (whatsapp_auto_settings, instance/migrations/20270126900000_protopia_whatsapp_test_mode.sql).
 * While it's on, automations act only for the test numbers. If the settings can't be read (table missing, error), it
 * counts as test mode on with no numbers: nothing is sent.
 */

export const TEST_MIGRATION = 'instance/migrations/20270126900000_protopia_whatsapp_test_mode.sql'

export async function readTestSettings(db: SupabaseClient): Promise<{ settings: TestSettings; error: string | null }> {
  const { data, error } = await db.from('whatsapp_auto_settings').select('test_mode, test_numbers').eq('id', true).maybeSingle()
  if (error) {
    const missing = error.code === 'PGRST205' || error.code === '42P01'
    return { settings: SAFE_TEST_SETTINGS, error: missing ? `Test mode needs a database change that hasn't been applied yet (${TEST_MIGRATION}). Until then, automatic replies send nothing.` : storeError(error) }
  }
  return { settings: data ? normaliseTestSettings(data) : SAFE_TEST_SETTINGS, error: null }
}

export async function saveTestSettings(db: SupabaseClient, s: TestSettings, by: string): Promise<string | null> {
  const clean = normaliseTestSettings(s)
  const { error } = await db.from('whatsapp_auto_settings')
    .upsert({ id: true, ...clean, updated_at: new Date().toISOString(), updated_by: by })
  if (!error) return null
  return error.code === 'PGRST205' || error.code === '42P01' ? `Test mode needs a database change that hasn't been applied yet (${TEST_MIGRATION}).` : storeError(error)
}

/**
 * Whether any automation may act for this number right now: true when test mode is off, or when it's on and the number
 * is a test number; false when the settings are missing or can't be read.
 */
export async function automationAllowed(db: SupabaseClient, phone: string): Promise<boolean> {
  const { settings, error } = await readTestSettings(db)
  return !error && inTestScope(settings, phone)
}
