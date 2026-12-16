import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { isAdmin } from '@/core/lib/roles'

/**
 * Admin › WhatsApp: the rows of `public.whatsapp_messages`, which the main website's WhatsApp webhook writes with the
 * service role. The table isn't exposed to the Data API and isn't in the realtime publication, so the portal reads it
 * on the server, after checking the person is an admin, and the page asks again every few seconds.
 */

export const MESSAGE_COLUMNS =
  'id, direction, source, wa_message_id, contact_phone, contact_name, message_type, body, template_name, media_id, media_mime_type, ' +
  'media_filename, reply_to_wa_message_id, status, error, provider_timestamp, sent_at, delivered_at, read_at, failed_at, ' +
  'created_at, updated_at'

export interface WhatsAppMessage {
  id: string
  direction: string
  source: string
  wa_message_id: string | null
  contact_phone: string
  contact_name: string | null
  message_type: string
  body: string | null
  template_name: string | null
  media_id: string | null
  media_mime_type: string | null
  media_filename: string | null
  reply_to_wa_message_id: string | null
  status: string
  error: unknown
  provider_timestamp: string | null
  sent_at: string | null
  delivered_at: string | null
  read_at: string | null
  failed_at: string | null
  created_at: string
  updated_at: string
}

/** How many messages the page opens with */
export const FIRST_PAGE = 300

/** The signed-in person, if they're an admin; null otherwise */
export async function adminUser(): Promise<{ id: string } | null | 'signed-out'> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 'signed-out'
  const { data: profile } = await supabase.from('user_profiles').select('role').eq('id', user.id).maybeSingle()
  return isAdmin(profile?.role ?? '') ? { id: user.id } : null
}

/**
 * The newest messages, or (with `since`) every message added or changed after that moment, newest first.
 * `db` is the service client: call only after `adminUser()` said yes. The table isn't in the generated types.
 */
export async function readMessages(db: SupabaseClient, since?: string): Promise<WhatsAppMessage[]> {
  let q = db.from('whatsapp_messages').select(MESSAGE_COLUMNS)
  if (since) q = q.gt('updated_at', since).order('updated_at', { ascending: false }).limit(500)
  else q = q.order('created_at', { ascending: false }).limit(FIRST_PAGE)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as WhatsAppMessage[]
}
