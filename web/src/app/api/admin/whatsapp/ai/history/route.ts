import { NextResponse } from 'next/server'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'
import { readSettingsHistory } from '@/modules/whatsapp/ai/store'

/** GET /api/admin/whatsapp/ai/history: the last saves of the AI settings, who made them, and the settings each saved (admins only) */
export async function GET() {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  try {
    return NextResponse.json({ history: await readSettingsHistory(gate.db) }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the history.' }, { status: 503, headers: noStore })
  }
}
