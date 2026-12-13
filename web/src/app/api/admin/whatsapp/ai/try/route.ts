import { NextRequest, NextResponse } from 'next/server'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'
import { normaliseSettings } from '@/modules/whatsapp/ai/engine'
import { createClient } from '@/core/lib/supabase/server'

/**
 * POST /api/admin/whatsapp/ai/try { settings, messages: [{ from: 'guest' | 'us', text }] }: what the AI would answer
 * with these (unsaved) settings. The site that holds the Claude key does the dry run: nothing is sent, nothing is
 * saved. The admin's own sign-in goes with the request, and the site checks it's an admin's.
 */
/** The Lovable site that runs the assistant (www.protopia.community is still the Wix website) */
const ASSISTANT_SITE = (process.env.WHATSAPP_SITE_URL || 'https://protopia-community-hub.lovable.app').replace(/\/+$/, '')

export async function POST(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const b = await req.json().catch(() => ({})) as { settings?: Record<string, unknown>; messages?: { from?: string; text?: string }[] }
  const settings = normaliseSettings(b.settings ?? {})
  const messages = (Array.isArray(b.messages) ? b.messages : [])
    .map(m => ({ from: m.from === 'us' ? 'us' : 'guest', text: String(m.text ?? '').slice(0, 1000) }))
    .filter(m => m.text.trim()).slice(-12)
  if (!messages.length || messages[messages.length - 1].from !== 'guest') return NextResponse.json({ error: 'Write a guest message to try.' }, { status: 400 })
  const supabase = await createClient()
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 })
  try {
    const res = await fetch(`${ASSISTANT_SITE}/api/public/whatsapp-ai/try`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ settings, messages }),
      signal: AbortSignal.timeout(60_000),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return NextResponse.json({ error: body.error ?? `The website answered ${res.status}.` }, { status: 502, headers: noStore })
    return NextResponse.json(body, { headers: noStore })
  } catch {
    return NextResponse.json({ error: 'Could not reach the website that runs the AI.' }, { status: 502, headers: noStore })
  }
}
