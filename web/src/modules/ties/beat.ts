import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * One of the portal's own timed jobs says it ran (public.pulse_beat). When it hasn't said so for `everyHours`, admins see
 * it on Today and one WhatsApp message goes out. Never throws: the job's work is done by now.
 */
export async function beat(db: unknown, key: 'portal-daily' | 'portal-invites' | 'portal-brain', everyHours: number, trouble?: string): Promise<void> {
  try {
    await (db as SupabaseClient).rpc('pulse_beat', { p_key: key, p_every_hours: everyHours, p_ok: !trouble, p_detail: trouble?.slice(0, 300) ?? null })
  } catch { /* the next run says it */ }
}
