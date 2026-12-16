import { NextRequest, NextResponse } from 'next/server'
import { normaliseRule, type AutoRule } from '@/modules/whatsapp/rules'
import { readRules, readRuns, ruleFields, storeError, RULE_COLUMNS } from '@/modules/whatsapp/store'
import { whatsappAdmin, noStore } from '@/modules/whatsapp/gate'

/** GET /api/admin/whatsapp/rules: the automatic-reply rules and the latest runs. POST: a new rule, always off. */
export async function GET() {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  try {
    const [rules, runs] = await Promise.all([readRules(gate.db), readRuns(gate.db)])
    return NextResponse.json({ rules, runs }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the rules.' }, { status: 503 })
  }
}

export async function POST(req: NextRequest) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const body = await req.json().catch(() => ({})) as Partial<AutoRule>
  const rule = normaliseRule({ ...body, enabled: false })
  const { data, error } = await gate.db.from('whatsapp_auto_rules').insert(ruleFields(rule, gate.id)).select(RULE_COLUMNS).single()
  if (error) return NextResponse.json({ error: storeError(error) }, { status: 503 })
  return NextResponse.json({ rule: normaliseRule(data as Partial<AutoRule>) }, { headers: noStore })
}
