import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import type { ChatItem } from '@/modules/chat/lib'

/**
 * Admin › Inbox, the community chat's side: the messages the portal marked as needing someone (modules/chat/server.ts), in the
 * topics it may read. Read with the admin's own session; the database checks they're an admin. Null when it can't be read,
 * also while its database change isn't there yet: the rest of the inbox doesn't wait for it.
 */
export async function readChatItems(): Promise<ChatItem[] | null> {
  if (!moduleOn('chat')) return null
  const { data, error } = await ((await createClient()) as unknown as SupabaseClient).rpc('chat_inbox')
  return error ? null : (data ?? []) as ChatItem[]
}
