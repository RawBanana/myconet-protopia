import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { moduleOn } from '@/core/lib/modules'
import { createServiceClient } from '@/core/lib/supabase/service'
import { adminUser } from './messages'

/**
 * For Admin › WhatsApp's API routes: the module is on and the person is a signed-in admin. Gives the admin's id and the
 * service client (the WhatsApp tables aren't in the generated types), or the response to send back.
 */
export async function whatsappAdmin(): Promise<{ id: string; db: SupabaseClient } | NextResponse> {
  if (!moduleOn('whatsapp')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const who = await adminUser()
  if (who === 'signed-out') return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  if (!who) return NextResponse.json({ error: 'Only admins use WhatsApp here.' }, { status: 403 })
  return { id: who.id, db: createServiceClient() as unknown as SupabaseClient }
}

export const noStore = { 'Cache-Control': 'no-store' }
