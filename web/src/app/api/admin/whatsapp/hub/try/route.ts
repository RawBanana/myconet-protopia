import { NextRequest, NextResponse } from 'next/server'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'
import { createClient } from '@/core/lib/supabase/server'

/**
 * POST /api/admin/whatsapp/hub/try { user_id, text }: what this person would be answered on WhatsApp. The site that holds the
 * Claude key works it out on the database's surface 'try', which never changes anything; nothing is sent. The admin's own
 * sign-in goes with the request, and the site checks it's an admin's.
 */
const ASSISTANT_SITE = (process.env.WHATSAPP_SITE_URL || 'https://protopiacommunity.com').replace(/\/+$/, '')

export async function POST(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const b = await req.json().catch(() => ({})) as { user_id?: string; text?: string }
  const text = String(b.text ?? '').trim().slice(0, 2000)
  if (!b.user_id || !text) return NextResponse.json({ error: 'Choose a person and write a question.' }, { status: 400 })
  const { data: { session } } = await (await createClient()).auth.getSession()
  if (!session) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 })
  try {
    const res = await fetch(`${ASSISTANT_SITE}/api/public/whatsapp-hub/try`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ user_id: b.user_id, text }),
      signal: AbortSignal.timeout(90_000),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return NextResponse.json({ error: body.error ?? `The website answered ${res.status}.` }, { status: 502, headers: noStore })
    return NextResponse.json(body, { headers: noStore })
  } catch {
    return NextResponse.json({ error: 'Could not reach the website that runs the assistant.' }, { status: 502, headers: noStore })
  }
}
