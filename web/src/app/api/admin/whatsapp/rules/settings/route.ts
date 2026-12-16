import { NextRequest, NextResponse } from 'next/server'
import { normaliseTestSettings, type TestSettings } from '@/modules/whatsapp/rules'
import { readTestSettings, saveTestSettings } from '@/modules/whatsapp/test-mode'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'

/** GET /api/admin/whatsapp/rules/settings: test mode and its numbers. PUT: saves them (admins only). */
export async function GET() {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const { settings, error } = await readTestSettings(gate.db)
  return NextResponse.json({ settings, error }, { headers: noStore })
}

export async function PUT(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const body = await req.json().catch(() => ({})) as Partial<TestSettings>
  const err = await saveTestSettings(gate.db, normaliseTestSettings(body), gate.id)
  if (err) return NextResponse.json({ error: err }, { status: 503 })
  const { settings } = await readTestSettings(gate.db)
  return NextResponse.json({ settings }, { headers: noStore })
}
