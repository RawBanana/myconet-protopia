import { NextRequest, NextResponse } from 'next/server'
import { normaliseRule, type AutoRule } from '@/modules/whatsapp/rules'
import { ruleFields, storeError, RULE_COLUMNS } from '@/modules/whatsapp/store'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'

/** PUT /api/admin/whatsapp/rules/<id>: saves a rule (turning it on too). DELETE: removes it; its log stays. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'No such rule.' }, { status: 404 })
  const rule = normaliseRule({ ...(await req.json().catch(() => ({})) as Partial<AutoRule>), id })
  const { data, error } = await gate.db.from('whatsapp_auto_rules').update(ruleFields(rule, gate.id)).eq('id', id).select(RULE_COLUMNS).maybeSingle()
  if (error) return NextResponse.json({ error: storeError(error) }, { status: 503 })
  if (!data) return NextResponse.json({ error: 'No such rule.' }, { status: 404 })
  return NextResponse.json({ rule: normaliseRule(data as Partial<AutoRule>) }, { headers: noStore })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'No such rule.' }, { status: 404 })
  const { error } = await gate.db.from('whatsapp_auto_rules').delete().eq('id', id)
  if (error) return NextResponse.json({ error: storeError(error) }, { status: 503 })
  return NextResponse.json({ ok: true }, { headers: noStore })
}
