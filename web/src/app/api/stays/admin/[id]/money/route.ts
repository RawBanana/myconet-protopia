import { NextRequest, NextResponse } from 'next/server'
import { staysTeamApi } from '@/modules/m20-stays/admin/api-auth'
import { logStay } from '@/modules/m20-stays/lib/server'
import { money } from '@/modules/m20-stays/lib/show'
import type { TablesUpdate } from '@/core/types/database'

/**
 * An admin sets or corrects a stay's money without approving it again (Sonia's QA pass, 29 Nov: the stay page said
 * "Set when an admin approves" even for people on site, and for stays booked before Stays). Total and deposit, and
 * the note on the deal; payments are recorded on their own (Record and check). Doesn't move the stage, the room or
 * the hold, and sends no email. Recording the money here ends Booked before (the portal now knows the money). Logged,
 * only when something changed (Sonia, 8 Dec: "Money set: total $600 (was $600)" said nothing).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await staysTeamApi({ admin: true })
  if (gate instanceof NextResponse) return gate
  const { id } = await params
  const b = await req.json().catch(() => ({})) as { total?: unknown; deposit?: unknown; note?: unknown }
  const num = (v: unknown) => (v === null || v === '' || v === undefined ? null : Number(v))
  const total = num(b.total), deposit = num(b.deposit)
  if (total === null || !(total >= 0) || total > 1_000_000) return NextResponse.json({ error: 'Set the total (0 or more).' }, { status: 400 })
  if (deposit !== null && !(deposit >= 0 && deposit <= total)) return NextResponse.json({ error: 'The deposit is between 0 and the total.' }, { status: 400 })
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) || null : undefined

  // '*': booked_before exists only once migration 20270119000000 is applied
  const { data: before } = await gate.mine.from('stays').select('*').eq('id', id).maybeSingle()
  if (!before) return NextResponse.json({ error: 'No such stay.' }, { status: 404 })
  const num0 = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  const sameTotal = num0(before.total_amount) === total, sameDeposit = num0(before.deposit_amount) === deposit
  const sameNote = note === undefined || note === (before.deal_note ?? null)
  if (sameTotal && sameDeposit && sameNote && !before.booked_before) return NextResponse.json({ ok: true, unchanged: true })
  const change: TablesUpdate<'stays'> = { total_amount: total, deposit_amount: deposit }
  if (note !== undefined) change.deal_note = note
  if (before.booked_before) change.booked_before = false
  const { error } = await gate.mine.from('stays').update(change).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })

  const cur = before.currency as string
  const was = (v: unknown) => (v === null || v === undefined ? 'none' : money(Number(v), cur))
  // Only what changed, each with what it was
  const parts = [
    !sameTotal && `total ${money(total, cur)} (was ${before.total_amount === null ? 'no total' : was(before.total_amount)})`,
    !sameDeposit && (deposit !== null ? `deposit ${money(deposit, cur)} (was ${was(before.deposit_amount)})` : 'no deposit'),
    !sameNote && (note ? 'the deal note changed' : 'the deal note removed'),
  ].filter(Boolean)
  await logStay(gate.mine, id, 'deal', {
    by: gate.userId,
    body: `${parts.length ? `Money set: ${parts.join(', ')}` : 'Money kept as it was'}${before.booked_before ? '. No longer Booked before the portal: the money is kept here now' : ''}`,
    data: { total, deposit, was: before.total_amount, booked_before_ended: !!before.booked_before },
  })
  return NextResponse.json({ ok: true })
}
