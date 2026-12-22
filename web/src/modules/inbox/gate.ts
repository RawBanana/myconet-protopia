import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { moduleOn } from '@/core/lib/modules'
import { createServiceClient } from '@/core/lib/supabase/service'
import { adminUser } from '@/modules/whatsapp/messages'

/**
 * Admin › Inbox is there when the community has WhatsApp (module "whatsapp") or an inbox email address
 * (config "inbox.email"). Read on the server: INBOX_EMAIL isn't sent to the browser.
 */
export const inboxOn = () => moduleOn('whatsapp') || Boolean(process.env.INBOX_EMAIL)

/** For the inbox's API routes: on, and a signed-in admin. Gives the admin's id and the service client, or the answer */
export async function inboxAdmin(): Promise<{ id: string; db: SupabaseClient } | NextResponse> {
  if (!inboxOn()) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const who = await adminUser()
  if (who === 'signed-out') return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  if (!who) return NextResponse.json({ error: 'Only admins use the inbox.' }, { status: 403 })
  return { id: who.id, db: createServiceClient() as unknown as SupabaseClient }
}
