import { NextResponse, type NextRequest } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'

const noStore = { 'Cache-Control': 'no-store' }
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore })
/** Raised by the database in words for people; anything else is a value it didn't accept */
const WORDS = new Set(['P0001', '42501'])

/**
 * POST /api/shopping { action, … } with the caller's own session: public.supply_act() checks who may and does it.
 * { action: 'send', id } sends a date's list to its buyer on WhatsApp now, once sending is on.
 * { action: 'sending', buyer_id? } what would go out next, { action: 'switch', on, buyer_id? } turns it on or off (admins).
 * { action: 'bulk_names' | 'bulk_save' | 'bulk_rename' | 'bulk_stop', … } the dry goods: public.supply_bulk_act().
 * { action: 'driver_ask' | 'driver_save' | 'driver_remove', … } what the driver charges: public.driver_prices_act().
 */
export async function POST(req: NextRequest) {
  if (!moduleOn('shopping')) return fail('Not found', 404)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('Sign in first.', 401)
  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  if (!body || typeof body.action !== 'string') return fail('Unknown action.', 400)
  const db = supabase as unknown as SupabaseClient
  const { data, error } = body.action === 'send' ? await db.rpc('supply_send_list', { p_trip: body.id })
    : body.action === 'sending' ? await db.rpc('supply_sending', { p_buyer: body.buyer_id || null })
    : body.action === 'switch' ? await db.rpc('supply_switch', { p_on: body.on === true, p_buyer: body.buyer_id || null })
    : body.action.startsWith('bulk_') ? await db.rpc('supply_bulk_act', { b: { ...body, action: body.action.slice(5) } })
    : body.action.startsWith('driver_') ? await db.rpc('driver_prices_act', { b: { ...body, action: body.action.slice(7) } })
    : await db.rpc('supply_act', { b: body })
  if (error) {
    if (!WORDS.has(error.code)) console.error('shopping', body.action, error.code, error.message)
    const known = error.code === '23505' ? 'That number is already someone else’s.' : 'Something in there isn’t right. Check it and try again.'
    return fail(WORDS.has(error.code) ? error.message : known, error.code === '42501' ? 403 : 400)
  }
  return NextResponse.json(data ?? { ok: true }, { headers: noStore })
}
