import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { clientIp, publicBookingOpen, turnstileOk } from '@/modules/m20-stays/lib/guard'

/**
 * "I'm interested" on /coming-up. Signed in: their own email. Otherwise an email and Turnstile, as on the booking link.
 * One answer per email and event; a second one answers the same, so it never says whether an email was there already.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { item?: unknown; email?: unknown; name?: unknown; turnstile?: unknown }
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user) {
    if (!publicBookingOpen()) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
    if (!(await turnstileOk(body.turnstile, clientIp(req)))) return NextResponse.json({ error: 'We couldn’t check you are not a robot. Reload the page and try again.' }, { status: 400 })
  }
  const email = (user?.email ?? (typeof body.email === 'string' ? body.email : '')).trim().toLowerCase()
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'That email doesn’t look right.' }, { status: 400 })
  if (typeof body.item !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.item)) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const db = createServiceClient() as unknown as SupabaseClient
  const { data: item } = await db.from('year_items').select('id').eq('id', body.item).eq('status', 'idea').eq('interest_open', true).maybeSingle()
  if (!item) return NextResponse.json({ error: 'This one is closed now.' }, { status: 404 })
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) || null : null
  const { error } = await db.from('year_interest').upsert({ item_id: item.id, email, name }, { onConflict: 'item_id,email', ignoreDuplicates: true })
  if (error) return NextResponse.json({ error: 'That didn’t save. Please try again.' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
