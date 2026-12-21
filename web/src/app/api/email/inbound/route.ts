import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/core/lib/supabase/service'
import { EmailError, inboxAddress, saveInbound } from '@/modules/inbox/email'
import { verifySvix } from '@/modules/inbox/email-parse'

/**
 * POST /api/email/inbound: Resend's "email.received" webhook. Gmail forwards the community's address (config
 * "inbox.email") to Resend's receiving address; Resend calls here, signed with RESEND_WEBHOOK_SECRET. The payload has
 * only the email's id, so the portal fetches the whole email from Resend (RESEND_API_KEY) and saves it for Admin ›
 * Inbox. A failure answers 5xx so Resend tries again later; a repeat saves nothing twice.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET
  if (!inboxAddress() || !secret) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const raw = await req.text()
  const ok = await verifySvix(secret, {
    id: req.headers.get('svix-id'), timestamp: req.headers.get('svix-timestamp'), signature: req.headers.get('svix-signature'),
  }, raw)
  if (!ok) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })

  let event: { type?: string; data?: { email_id?: string } }
  try { event = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Not JSON' }, { status: 400 }) }
  if (event.type !== 'email.received' || !event.data?.email_id) return NextResponse.json({ ignored: event.type ?? 'unknown' })

  try {
    const result = await saveInbound(createServiceClient() as unknown as SupabaseClient, event.data.email_id)
    return NextResponse.json({ result })
  } catch (e) {
    const status = e instanceof EmailError ? e.status : 500
    // A bad email (no sender) won't get better on a retry: say so with a 200 so Resend stops
    if (status === 400 || status === 422) return NextResponse.json({ skipped: (e as Error).message })
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not save the email.' }, { status: status >= 500 ? status : 500 })
  }
}
