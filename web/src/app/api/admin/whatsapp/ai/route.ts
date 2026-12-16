import { NextRequest, NextResponse } from 'next/server'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'
import { normaliseSettings } from '@/modules/whatsapp/ai/engine'
import { readAiSettings, readRecentRuns, readRooms, saveAiSettings } from '@/modules/whatsapp/ai/store'

/** GET /api/admin/whatsapp/ai: the AI assistant's settings, the rooms and the latest log. PUT: saves the settings (admins only). */
export async function GET() {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  try {
    const [settings, rooms, runs] = await Promise.all([readAiSettings(gate.db), readRooms(gate.db), readRecentRuns(gate.db)])
    return NextResponse.json({ settings, rooms, runs }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the AI settings.' }, { status: 503, headers: noStore })
  }
}

export async function PUT(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  try {
    await saveAiSettings(gate.db, normaliseSettings(body), gate.id)
    return NextResponse.json({ settings: await readAiSettings(gate.db) }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Not saved.' }, { status: 503, headers: noStore })
  }
}
