import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { moduleOn } from '@/core/lib/modules'
import { adminUser, readMessages } from '@/modules/whatsapp/messages'

/**
 * GET /api/admin/whatsapp?since=<ISO time>: WhatsApp messages added or changed since then (admins only).
 * Admin › WhatsApp asks every few seconds while it's open.
 */
export async function GET(req: NextRequest) {
  if (!moduleOn('whatsapp')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const who = await adminUser()
  if (who === 'signed-out') return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  if (!who) return NextResponse.json({ error: 'Only admins read WhatsApp messages.' }, { status: 403 })

  const raw = req.nextUrl.searchParams.get('since')
  const since = raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw).toISOString() : undefined
  try {
    const messages = await readMessages(createServiceClient(), since)
    return NextResponse.json({ messages }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the messages.' }, { status: 500 })
  }
}
