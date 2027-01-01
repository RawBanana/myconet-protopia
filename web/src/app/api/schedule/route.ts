import { NextRequest, NextResponse } from 'next/server'
import { scheduleApi } from '@/modules/schedule/gate'
import { readVoice } from '@/modules/schedule/voice'
import {
  buildWeek, asHours, saveHoursBasis, savePersonHours, cleanCrewWeek, setCrewWeek, readWeekPlan, cleanDuty, addMyAway, cancelMyAway, cleanPerson, cleanTypeRule, savePerson, saveTypeRule, setOngoing, deleteDayOff, deleteDuty, mondaysBetween, saveDayOff, deleteRegular, isDay, mondayOf, profileForName, publishWeek, readDuties,
  readOnSite, readRegulars, readSettings, readWeek, saveDuty, saveRegular, saveSettings, setCell, signUp, splitNames, weekDays,
} from '@/modules/schedule/store'

const noStore = { 'Cache-Control': 'no-store' }
const fail = (e: unknown, status = 500) =>
  NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status, headers: noStore })

/**
 * GET /api/schedule?week=YYYY-MM-DD: one week (its Monday), its slots and who is on site each day. Anyone signed in.
 * POST /api/schedule { action: 'my_away', from, to, note } or { action: 'my_away_cancel', id }: anyone signed in says
 * they'll be away (not on site: off the schedule, not counted for meals), or takes it back.
 * POST /api/schedule { action: 'sign_up', week, duty_id, on }: anyone here takes a job for the week, or gives it back.
 * POST /api/schedule { action, … }: the team (admins, the hospitality lead) changes it:
 *   build { week }                 fill the week again from who is on site (a published week only from today on)
 *   publish { week, published }    publish it (or take it back to draft)
 *   cell { day, duty_id, names }   who does that duty that day, by hand ("Lewis, Marius, Sebas"; empty clears it)
 *   job_week { duty_id, cells: [{ day, names }] }   a job for the week changes hands on several days at once
 *   duty { duty }                  add or change a duty (a row of the board)
 *   duty_delete { id }
 *   regular { duty_id, name, days }   a standing assignment
 *   regular_delete { id }
 *   settings { settings }
 *   off { name, kind, starts_on, ends_on, note }   someone's days off (kind off) or time away (kind away: not on site) (both days included); the weeks it touches are filled
 *                                            again (a published week from today on), so their duties get covered
 *   off_delete { id }
 *   type_rule { rule }             a stay type's rota rule (on the rota, most slots a week, which parts of the board)
 *   person { person }              one person's own word: stay type, on the rota, most slots a week, board name
 *   ongoing { profile_id, ongoing }  their stay has no fixed end (its check-out is the latest they'd leave)
 *   crew_week { week, duty_id, size, step_id, note }   a crew's size that week (0–6; null = its usual number) and the
 *                                  step in the order of events it works for; a draft week is filled again
 *   hours_basis { basis, week }   plan people at the fuller hours ('fuller') or what they signed up for ('signed_up')
 *   person_hours { profile_id, hours, week }   someone's own hours a week for the plan (null: from the stay or type)
 *   voice { week, text }           spoken feedback on the board: the changes the assistant proposes (nothing is saved;
 *                                  the team applies them with cell, off and person_hours)
 * After type_rule and person the drafts ahead are filled again tonight (or with Fill again).
 */
export async function GET(req: NextRequest) {
  const who = await scheduleApi()
  if (who instanceof NextResponse) return who
  const week = mondayOf(isDay(req.nextUrl.searchParams.get('week')) ? req.nextUrl.searchParams.get('week')! : who.today)
  try {
    const [{ week: w, slots }, onSite] = await Promise.all([readWeek(who.db, week), readOnSite(who.db, week, weekDays(week)[6])])
    return NextResponse.json({ week, status: w?.status ?? null, slots, onSite }, { headers: noStore })
  } catch (e) { return fail(e) }
}

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  const own = b.action === 'my_away' || b.action === 'my_away_cancel' || b.action === 'sign_up'
  const who = await scheduleApi({ team: !own })
  if (who instanceof NextResponse) return who
  try {
    if (b.action === 'my_away') {
      if (!isDay(b.from)) return fail('From which day?', 400)
      const to = isDay(b.to) ? b.to : b.from
      const id = await addMyAway(who.db, b.from, to, String(b.note ?? '').trim().slice(0, 200) || null)
      return NextResponse.json({ id }, { headers: noStore })
    }
    if (b.action === 'my_away_cancel') {
      if (typeof b.id !== 'string') return fail('Which one?', 400)
      await cancelMyAway(who.db, b.id)
      return NextResponse.json({ ok: true }, { headers: noStore })
    }
    if (b.action === 'sign_up') {
      if (!isDay(b.week) || typeof b.duty_id !== 'string') return fail('Which job, and which week?', 400)
      const monday = mondayOf(b.week)
      await signUp(who.db, monday, b.duty_id, b.on !== false)
      const [{ slots }, regulars] = await Promise.all([readWeek(who.db, monday), readRegulars(who.db, mondayOf(who.today))])
      return NextResponse.json({ slots, regulars }, { headers: noStore })
    }
    switch (b.action) {
      case 'voice': {
        const text = String(b.text ?? '').trim()
        if (!text) return fail('Say what to change.', 400)
        if (!isDay(b.week)) return fail('Which week?', 400)
        const monday = mondayOf(b.week), days = weekDays(monday)
        const [duties, { slots }, here, plan] = await Promise.all([readDuties(who.db), readWeek(who.db, monday), readOnSite(who.db, monday, days[6]), readWeekPlan(who.db, monday)])
        const out = await readVoice({ text, days, duties, slots, here, today: who.today,
          people: (plan?.people ?? []).map(p => ({ profile_id: p.profile_id, name: p.name, hours: Number(p.hours) })) })
        return NextResponse.json(out, { headers: noStore })
      }
      case 'hours_basis': {
        if (b.basis !== 'fuller' && b.basis !== 'signed_up') return fail('Fuller or signed up?', 400)
        await saveHoursBasis(who.db, b.basis, who.id)
        return NextResponse.json({ plan: isDay(b.week) ? await readWeekPlan(who.db, mondayOf(b.week)) : null }, { headers: noStore })
      }
      case 'person_hours': {
        if (typeof b.profile_id !== 'string' || !b.profile_id) return fail('Who?', 400)
        await savePersonHours(who.db, b.profile_id, asHours(b.hours), who.id)
        return NextResponse.json({ plan: isDay(b.week) ? await readWeekPlan(who.db, mondayOf(b.week)) : null }, { headers: noStore })
      }
      case 'crew_week': {
        const c = cleanCrewWeek(b)
        if (typeof c === 'string') return fail(c, 400)
        await setCrewWeek(who.db, c.week, c.duty_id, c.size, c.step_id, c.note)
        const [{ slots, week }, plan] = await Promise.all([readWeek(who.db, c.week), readWeekPlan(who.db, c.week)])
        return NextResponse.json({ slots, status: week?.status ?? 'draft', plan }, { headers: noStore })
      }
      case 'build': {
        if (!isDay(b.week)) return fail('Which week?', 400)
        const made = await buildWeek(who.db, mondayOf(b.week))
        const { slots, week } = await readWeek(who.db, mondayOf(b.week))
        return NextResponse.json({ made, slots, status: week?.status ?? 'draft' }, { headers: noStore })
      }
      case 'publish': {
        if (!isDay(b.week)) return fail('Which week?', 400)
        await publishWeek(who.db, mondayOf(b.week), b.published !== false)
        const { slots, week } = await readWeek(who.db, mondayOf(b.week))
        return NextResponse.json({ slots, status: week?.status ?? 'draft' }, { headers: noStore })
      }
      case 'cell': {
        if (!isDay(b.day) || typeof b.duty_id !== 'string') return fail('Which day and duty?', 400)
        const names = Array.isArray(b.names) ? b.names.map(String) : splitNames(String(b.names ?? ''))
        await setCell(who.db, b.day, b.duty_id, names)
        const { slots } = await readWeek(who.db, mondayOf(b.day))
        return NextResponse.json({ slots }, { headers: noStore })
      }
      case 'job_week': {
        const cells = (Array.isArray(b.cells) ? b.cells : []).slice(0, 7) as { day?: unknown; names?: unknown }[]
        if (typeof b.duty_id !== 'string' || !cells.length || cells.some(c => !isDay(c.day) || !Array.isArray(c.names))) return fail('Which job, and who?', 400)
        for (const c of cells) await setCell(who.db, c.day as string, b.duty_id, (c.names as unknown[]).map(String))
        const { slots } = await readWeek(who.db, mondayOf(cells[0].day as string))
        return NextResponse.json({ slots }, { headers: noStore })
      }
      case 'duty': {
        const d = cleanDuty((b.duty ?? {}) as Record<string, unknown>)
        if (typeof d === 'string') return fail(d, 400)
        return NextResponse.json({ duty: await saveDuty(who.db, d, who.id) }, { headers: noStore })
      }
      case 'duty_delete': {
        if (typeof b.id !== 'string') return fail('Which duty?', 400)
        await deleteDuty(who.db, b.id)
        return NextResponse.json({ ok: true, duties: await readDuties(who.db) }, { headers: noStore })
      }
      case 'regular': {
        const name = String(b.name ?? '').trim()
        if (typeof b.duty_id !== 'string' || !name || name.length > 60) return fail('Which duty, and who?', 400)
        const days = Array.isArray(b.days) ? [...new Set(b.days.map(Number).filter(d => d >= 1 && d <= 7))].sort() : []
        const profile_id = await profileForName(who.db, name, who.today)
        return NextResponse.json({ regular: await saveRegular(who.db, { duty_id: b.duty_id, name, days, profile_id }, who.id) }, { headers: noStore })
      }
      case 'regular_delete': {
        if (typeof b.id !== 'string') return fail('Which one?', 400)
        await deleteRegular(who.db, b.id)
        return NextResponse.json({ ok: true, regulars: await readRegulars(who.db, mondayOf(who.today)) }, { headers: noStore })
      }
      case 'settings': {
        const s = (b.settings ?? {}) as Record<string, unknown>
        const cur = await readSettings(who.db)
        const next = {
          is_on: s.is_on === undefined ? cur.is_on : !!s.is_on,
          publish_dow: Math.min(7, Math.max(1, Math.round(Number(s.publish_dow ?? cur.publish_dow)))),
          weeks_ahead: Math.min(12, Math.max(1, Math.round(Number(s.weeks_ahead ?? cur.weeks_ahead)))),
        }
        await saveSettings(who.db, next, who.id)
        return NextResponse.json({ settings: next }, { headers: noStore })
      }
      case 'off': {
        const name = String(b.name ?? '').trim()
        if (!name || name.length > 60) return fail('Who is off?', 400)
        if (!isDay(b.starts_on)) return fail('From which day?', 400)
        const ends = isDay(b.ends_on) ? b.ends_on : b.starts_on
        if (ends < b.starts_on) return fail('The last day is before the first.', 400)
        const note = String(b.note ?? '').trim().slice(0, 200) || null
        const off = await saveDayOff(who.db, { name, profile_id: await profileForName(who.db, name, b.starts_on), kind: b.kind === 'away' ? 'away' : 'off', starts_on: b.starts_on, ends_on: ends, note }, who.id)
        await refill(who.db, off.starts_on, off.ends_on, who.today)
        return NextResponse.json({ off }, { headers: noStore })
      }
      case 'off_delete': {
        if (typeof b.id !== 'string') return fail('Which one?', 400)
        const gone = await deleteDayOff(who.db, b.id)
        if (gone) await refill(who.db, gone.starts_on, gone.ends_on, who.today)
        return NextResponse.json({ ok: true }, { headers: noStore })
      }
      case 'type_rule': {
        const r = cleanTypeRule((b.rule ?? {}) as Record<string, unknown>)
        if (typeof r === 'string') return fail(r, 400)
        await saveTypeRule(who.db, r, who.id)
        return NextResponse.json({ rule: r }, { headers: noStore })
      }
      case 'person': {
        const p = cleanPerson((b.person ?? {}) as Record<string, unknown>)
        if (typeof p === 'string') return fail(p, 400)
        await savePerson(who.db, p, who.id)
        return NextResponse.json({ person: p }, { headers: noStore })
      }
      case 'ongoing': {
        if (typeof b.profile_id !== 'string') return fail('Who?', 400)
        await setOngoing(who.db, b.profile_id, !!b.ongoing)
        return NextResponse.json({ ok: true }, { headers: noStore })
      }
      default:
        return fail('Unknown action.', 400)
    }
  } catch (e) { return fail(e) }
}

/** Fill again the weeks a day off touches, from this week on (the database keeps a published week's past days) */
async function refill(db: Parameters<typeof buildWeek>[0], from: string, to: string, today: string) {
  for (const m of mondaysBetween(from < today ? today : from, to, 8)) await buildWeek(db, m)
}
