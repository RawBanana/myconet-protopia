import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/core/lib/supabase/service'
import { instagramOn, saveEvents } from '@/modules/inbox/instagram'
import { messagesIn, verifyMetaSignature } from '@/modules/inbox/instagram-parse'

/**
 * Meta's Instagram webhook (the "messages" field of the community's Instagram account), for Admin › Inbox.
 * GET: Meta's one-time check when the callback URL is saved (INSTAGRAM_VERIFY_TOKEN).
 * POST: new DMs, and replies sent from the Instagram app, signed with INSTAGRAM_APP_SECRET (X-Hub-Signature-256).
 * A failure answers 5xx so Meta tries again; a repeat saves nothing twice.
 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams
  const token = process.env.INSTAGRAM_VERIFY_TOKEN
  if (!instagramOn() || !token) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (p.get('hub.mode') === 'subscribe' && p.get('hub.verify_token') === token) {
    return new NextResponse(p.get('hub.challenge') ?? '', { headers: { 'Content-Type': 'text/plain' } })
  }
  return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
}

export async function POST(req: NextRequest) {
  const secret = process.env.INSTAGRAM_APP_SECRET
  if (!instagramOn() || !secret) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const raw = await req.text()
  if (!(await verifyMetaSignature(secret, req.headers.get('x-hub-signature-256'), raw))) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }
  let payload: unknown
  try { payload = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Not JSON' }, { status: 400 }) }
  try {
    const saved = await saveEvents(createServiceClient() as unknown as SupabaseClient, messagesIn(payload))
    return NextResponse.json({ saved })
  } catch (e) {
    console.error('instagram webhook', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not save.' }, { status: 500 })
  }
}
