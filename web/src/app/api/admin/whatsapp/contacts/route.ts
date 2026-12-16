import { NextRequest, NextResponse } from 'next/server'
import { noStore, whatsappAdmin } from '@/modules/whatsapp/gate'
import { deleteLabel, readContacts, saveContact } from '@/modules/whatsapp/contacts'

/**
 * GET  /api/admin/whatsapp/contacts: every WhatsApp contact with labels and matching portal applications, and the label list.
 * POST /api/admin/whatsapp/contacts: { phone, name?, labels?, note? } saves one contact; { delete_label } removes a label.
 */
export async function GET() {
  const a = await whatsappAdmin()
  if (a instanceof NextResponse) return a
  try {
    return NextResponse.json(await readContacts(a.db), { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read contacts.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const a = await whatsappAdmin()
  if (a instanceof NextResponse) return a
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 })
  try {
    if (typeof body.delete_label === 'string') await deleteLabel(a.db, body.delete_label)
    else if (typeof body.phone === 'string') await saveContact(a.db, a.id, body.phone, body)
    else return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 })
    return NextResponse.json(await readContacts(a.db), { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not save.' }, { status: 400 })
  }
}
