import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'
import { readHub, undoHubChange } from '@/modules/whatsapp/team/hub-store'

/**
 * Admin › WhatsApp › Team, "Ask and change anything" (admins only).
 * GET: who may, what was changed lately, and the admin's own keys for AI apps.
 * POST { action }: 'allow' | 'members' (whoever lives or stays here can ask too) | 'undo' | 'key_make' (the answer holds the key, once) | 'key_stop'.
 */
const answer = async (db: SupabaseClient, extra: Record<string, unknown> = {}) => NextResponse.json({ ...await readHub(db, await createClient() as unknown as SupabaseClient), ...extra }, { headers: noStore })
const failed = (e: unknown, status: number) => {
  const msg = e instanceof Error ? e.message : ''
  const missing = /hub_/.test(msg) && /does not exist|schema cache|could not find/i.test(msg)
  return NextResponse.json({ error: missing ? 'Not set up in the database yet.' : msg || 'Not saved.' }, { status: missing ? 503 : status, headers: noStore })
}

export async function GET() {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  try { return await answer(gate.db) } catch (e) { return failed(e, 503) }
}

export async function POST(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  try {
    switch (body.action) {
      case 'allow': {
        const on = body.on === true, now = new Date().toISOString()
        const { error } = await gate.db.from('whatsapp_team_people').update({ anything: on, ...(on ? { anything_since: now } : {}), updated_at: now, updated_by: gate.id }).eq('user_id', String(body.user_id ?? ''))
        if (error) throw new Error(error.message)
        return await answer(gate.db)
      }
      case 'members': {
        const { error } = await gate.db.from('whatsapp_team_settings').update({ members_on: body.on === true }).eq('id', true)
        if (error) throw new Error(error.message)
        return await answer(gate.db)
      }
      case 'undo': await undoHubChange(gate.db, String(body.id ?? '')); return await answer(gate.db)
      // Keys belong to the signed-in admin: the database makes and stops them as that person
      case 'key_make': {
        const { data, error } = await (await createClient() as unknown as SupabaseClient).rpc('hub_key_make', { p_label: String(body.label ?? '') })
        if (error) throw new Error(error.message)
        return await answer(gate.db, { key: data })
      }
      case 'key_stop': {
        const { error } = await (await createClient() as unknown as SupabaseClient).rpc('hub_key_stop', { p_id: String(body.id ?? '') })
        if (error) throw new Error(error.message)
        return await answer(gate.db)
      }
      default: return NextResponse.json({ error: 'Unknown action' }, { status: 400, headers: noStore })
    }
  } catch (e) { return failed(e, 400) }
}
