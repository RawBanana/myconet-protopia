import { NextRequest, NextResponse } from 'next/server'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'
import { decideChange, readTeam, removePerson, savePerson, saveSettings, sendQuestion } from '@/modules/whatsapp/team/store'

/**
 * Admin › WhatsApp › Team (admins only).
 * GET: settings, people, recent lists and questions, and the changes replies made.
 * POST { action }: 'settings' | 'person' | 'remove_person' | 'ask' | 'undo' | 'apply' | 'dismiss'.
 */
export async function GET() {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  try {
    return NextResponse.json(await readTeam(gate.db), { headers: noStore })
  } catch (e) {
    const msg = e instanceof Error ? e.message : ''
    const missing = /whatsapp_team_/.test(msg) && /does not exist|schema cache/i.test(msg)
    return NextResponse.json({ error: missing ? 'Team check-ins aren’t set up in the database yet.' : msg || 'Could not read the team settings.' }, { status: 503, headers: noStore })
  }
}

export async function POST(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  try {
    switch (body.action) {
      case 'settings': await saveSettings(gate.db, body, gate.id); break
      case 'person': await savePerson(gate.db, body, gate.id); break
      case 'remove_person': await removePerson(gate.db, String(body.user_id ?? '')); break
      case 'ask': await sendQuestion(gate.db, String(body.user_id ?? ''), String(body.text ?? ''), gate.id); break
      case 'undo': case 'apply': case 'dismiss': await decideChange(gate.db, String(body.id ?? ''), body.action, gate.id); break
      default: return NextResponse.json({ error: 'Unknown action' }, { status: 400, headers: noStore })
    }
    return NextResponse.json(await readTeam(gate.db), { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Not saved.' }, { status: 400, headers: noStore })
  }
}
