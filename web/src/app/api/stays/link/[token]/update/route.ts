import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { inviteCompanions } from '@/modules/m20-stays/book/private-server'
import { MIN_STAY, STAYS_ON } from '@/modules/m20-stays/lib/config'
import { campProblem } from '@/modules/m20-stays/lib/camping'
import { minStayProblem } from '@/modules/m20-stays/lib/min-stay'
import { campRules } from '@/modules/m20-stays/lib/camping-rules-server'
import { closedHit, closedSay } from '@/modules/m20-stays/lib/closed-days'
import { closedDays } from '@/modules/m20-stays/lib/closed-days-server'
import { isCampsite } from '@/modules/m20-stays/lib/room-group'
import { parseStayInput } from '@/modules/m20-stays/lib/input'
import { appUrl, sendStayMessage } from '@/modules/m20-stays/lib/mail'
import { toTeam } from '@/modules/m20-stays/lib/messages'
import { ensurePlaceholder, logStay, openByToken } from '@/modules/m20-stays/lib/server'
import { EARLY } from '@/modules/m20-stays/lib/stages'
import { todayKey } from '@/modules/m20-stays/lib/show'
import type { StayPersonRow } from '@/modules/m20-stays/lib/types'

/**
 * The booker changes their request on the private link, until an admin answers (New, Talking, Call booked, Waiting
 * list). Their email stays as it is (the link is tied to it). The team is told what changed.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!STAYS_ON) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { token } = await params
  const service = createServiceClient()
  const opened = await openByToken(service, token)
  if (!opened || !opened.person.is_booker) return NextResponse.json({ error: 'Only the person who booked can change it.' }, { status: 403 })
  const { stay, person } = opened
  if (!(EARLY.includes(stay.stage) || stay.stage === 'waiting_list')) return NextResponse.json({ error: 'An admin has answered: write to us on WhatsApp to change it.' }, { status: 409 })

  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const people = Array.isArray(body.people) ? [...body.people] : []
  people[0] = { ...(people[0] as object ?? {}), email: person.email, isChild: false }
  const parsed = parseStayInput({ ...body, people }, { needEmail: true, needPhone: true, today: todayKey() })
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const v = parsed.value
  // Closed for a private event: the nights they asked for before stay theirs to keep, new ones can't be added
  const closed = closedHit(await closedDays(service), v, { checkIn: stay.check_in, checkOut: stay.check_out })
  if (closed) return NextResponse.json({ error: closedSay(closed, todayKey()) }, { status: 409 })
  let camping = false
  if (v.itemId) {
    const { data: item } = await service.from('booking_items').select('category, is_active, tags, capacity').eq('id', v.itemId).maybeSingle()
    if (!item || item.category !== 'accommodation' || !item.is_active) return NextResponse.json({ error: 'That room can no longer be booked. Pick another.' }, { status: 400 })
    camping = isCampsite({ tags: item.tags as string[] | null })
    if (camping) {
      const rules = await campRules(service, todayKey(), v.checkIn ?? undefined, v.checkOut ?? undefined)
      // Someone already coming that day has given their notice
      const sameDay = v.itemId === stay.item_id && v.checkIn === stay.check_in
      const problem = rules && campProblem(sameDay ? { ...rules, first: '' } : rules, v.people.length, item.capacity as number | null, v.checkIn, v.checkOut)
      if (problem) return NextResponse.json({ error: problem }, { status: 400 })
    }
  }

  const short = minStayProblem(MIN_STAY, v, camping, { checkIn: stay.check_in, checkOut: stay.check_out })
  if (short) return NextResponse.json({ error: short }, { status: 400 })

  const what: string[] = []
  if (v.checkIn !== stay.check_in || v.checkOut !== stay.check_out) what.push('other dates')
  if (v.itemId !== stay.item_id || v.nothingFree !== stay.nothing_free) what.push('a different room')
  const { error } = await service.from('stays').update({
    check_in: v.checkIn, check_out: v.checkOut, item_id: v.itemId, nothing_free: v.nothingFree, wish: v.wish,
    hours_per_week: v.hoursPerWeek, skills: v.skills, answers: { ...stay.answers, ...v.answers },
    ...(v.nothingFree && !v.itemId && stay.stage === 'new' ? { stage: 'waiting_list' } : !v.nothingFree && stay.stage === 'waiting_list' ? { stage: 'new' } : {}),
  }).eq('id', stay.id)
  if (error) return NextResponse.json({ error: 'Could not save it. Please try again.' }, { status: 500 })

  // Everyone else coming: keep those still listed (by email, or name for a child), add the new ones, drop the rest
  const { data: current } = await service.from('stay_people').select('*').eq('stay_id', stay.id).eq('is_booker', false)
  const keep = new Set<string>()
  for (const [i, p] of v.people.slice(1).entries()) {
    const match = ((current ?? []) as StayPersonRow[]).find(c => !keep.has(c.id) && (p.email ? c.email === p.email : c.is_child && c.first_name === p.firstName))
    if (match) {
      keep.add(match.id)
      await service.from('stay_people').update({ first_name: p.firstName, last_name: p.lastName || null, age: p.age, sort_order: i + 1 }).eq('id', match.id)
    } else {
      const profile = p.email ? (await ensurePlaceholder(service, { email: p.email, firstName: p.firstName, lastName: p.lastName }).catch(() => null))?.id ?? null : null
      const { data: added } = await service.from('stay_people').insert({ stay_id: stay.id, first_name: p.firstName, last_name: p.lastName || null, email: p.isChild ? null : p.email,
        is_child: p.isChild, age: p.age, sort_order: i + 1, profile_id: profile }).select('id').single()
      if (added) keep.add(added.id)
      what.push('to bring someone else')
    }
  }
  const gone = ((current ?? []) as StayPersonRow[]).filter(c => !keep.has(c.id))
  if (gone.length) { await service.from('stay_people').delete().in('id', gone.map(g => g.id)); what.push('fewer people') }
  await service.from('stay_people').update({ first_name: v.people[0].firstName, last_name: v.people[0].lastName || null }).eq('id', person.id)
  if (v.phone) await service.from('stay_contacts').upsert({ person_id: person.id, phone: v.phone })
  await inviteCompanions(service, { ...stay, check_in: v.checkIn, check_out: v.checkOut }, person)

  const summary = what.length ? [...new Set(what)].join(' and ') : 'changes'
  await logStay(service, stay.id, 'changed', { body: `They changed their request: ${summary}` })
  await sendStayMessage(service, stay.id, 'team', toTeam.wantsChanges(person.first_name, summary, `${appUrl()}/admin/stays/${stay.id}`), 'team')
  return NextResponse.json({ ok: true })
}
