import { NextResponse } from 'next/server'
import { listTemplates, WhatsAppError } from '@/modules/whatsapp/api'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'

/** GET /api/admin/whatsapp/templates: the approved message templates, from whatsapp_templates (admins only) */
export async function GET() {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  try {
    return NextResponse.json({ templates: await listTemplates(gate.db) }, { headers: noStore })
  } catch (e) {
    const status = e instanceof WhatsAppError ? e.status : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not list the templates.' }, { status })
  }
}
