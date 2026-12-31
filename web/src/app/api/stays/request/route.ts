import { CODE } from '@/modules/growth/lib'
import { stayCame } from '@/modules/growth/server'
import { NextRequest, NextResponse } from 'next/server'
import { chosenLabel } from '@/modules/m20-stays/book/kinds'
import { createClient } from '@/core/lib/supabase/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { MIN_STAY, STAYS_ON } from '@/modules/m20-stays/lib/config'
import { createStay } from '@/modules/m20-stays/lib/create'
import { clientIp, publicBookingOpen, turnstileOk, withinLimits } from '@/modules/m20-stays/lib/guard'
import { campProblem } from '@/modules/m20-stays/lib/camping'
import { livingMissing } from '@/modules/m20-stays/lib/living-questions'
import { minStayProblem } from '@/modules/m20-stays/lib/min-stay'
import { campRules } from '@/modules/m20-stays/lib/camping-rules-server'
import { closedHit, closedSay } from '@/modules/m20-stays/lib/closed-days'
import { closedDays } from '@/modules/m20-stays/lib/closed-days-server'
import { isCampsite } from '@/modules/m20-stays/lib/room-group'
import { parseStayInput, parseVia } from '@/modules/m20-stays/lib/input'
import { appUrl, sendStayMessage } from '@/modules/m20-stays/lib/mail'
import { toGuest, toTeam } from '@/modules/m20-stays/lib/messages'
import { sourceLabel, todayKey } from '@/modules/m20-stays/lib/show'
import { stayLink } from '@/modules/m20-stays/lib/tokens'
import { keepStayPhoto, readPhoto, setAvatar } from '@/modules/m20-stays/lib/photo'
import { goodPassword, startAccount } from '@/modules/m20-stays/lib/account'
import { logStay } from '@/modules/m20-stays/lib/server'
import { apprenticeProgram } from '@/modules/m20-stays/lib/work-trade'

/**
 * A stay request: from the public booking link (no account: Turnstile and limits per email and per address; nothing
 * joins a profile until the private link is opened) or Plan a stay (signed in: the booker is the person). Sends
 * "We got your request" with the private link, and tells admins and the hospitality lead.
 *
 * With `apprentice: true` it's an application to the apprentice program (Sonia, 6 Dec: its own short flow in the
 * booking): a Lead with no dates, place or hours, the answers in `answers.apprentice`, and its own emails. It never
 * makes anyone an apprentice: the team does, with Type: Apprentice.
 */
export async function POST(req: NextRequest) {
  if (!STAYS_ON) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const mine = await createClient()
  const { data: { user } } = await mine.auth.getUser()
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const ip = clientIp(req)
  const service = createServiceClient()

  // Signed in, the booker is the account: their name and email come from it, not the form
  if (user) {
    const { data: me } = await mine.from('user_profiles').select('first_name, last_name').eq('id', user.id).maybeSingle()
    const people = Array.isArray(body.people) ? [...body.people] : []
    people[0] = { ...(people[0] as object ?? {}), firstName: (people[0] as { firstName?: string })?.firstName || me?.first_name || 'Me', lastName: me?.last_name ?? '', email: user.email, isChild: false }
    body.people = people
  } else if (!publicBookingOpen()) {
    return NextResponse.json({ error: 'Booking online opens soon. Write to us on WhatsApp, or sign in to plan a stay.' }, { status: 403 })
  } else if (!(await turnstileOk(body.turnstile, ip))) {
    return NextResponse.json({ error: 'We could not check that you are not a robot. Please try again.' }, { status: 400 })
  }

  const program = body.apprentice === true ? apprenticeProgram() : null
  if (body.apprentice === true && !program) return NextResponse.json({ error: 'Applications to the apprentice program are not open here.' }, { status: 400 })
  // An application asks for no place, dates or hours: whatever else came with it is dropped
  if (program) Object.assign(body, { checkIn: null, checkOut: null, itemId: null, nothingFree: false, wish: '', contribute: false, hoursPerWeek: null, skills: [], people: Array.isArray(body.people) ? body.people.slice(0, 1) : [] })
  const parsed = parseStayInput(body, { needEmail: true, needPhone: true, needAbout: true, today: todayKey(), ...(program ? { lead: true, apprentice: program.tracks } : {}) })
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  if (program && !parsed.value.answers.apprentice) return NextResponse.json({ error: 'Tell us when you could start.' }, { status: 400 })
  // The photo (optional), checked before anything is saved
  const photo = readPhoto(body.photo)
  if (photo && !photo.ok) return NextResponse.json({ error: photo.error }, { status: 400 })
  const input = parsed.value
  // Your account: a new booker who chose Create account sends a password with the request (lib/account.ts)
  const joining = !user && input.answers.account === 'join'
  if (joining && !goodPassword(body.password)) return NextResponse.json({ error: 'Choose a password of 8 characters or more, or continue as a guest.' }, { status: 400 })
  if (!user) {
    const over = await withinLimits(service, 'request', ip, input.people[0].email)
    if (over) return NextResponse.json({ error: over }, { status: 429 })
  }

  // Nights closed for a private event: the form says so before this, and it holds without a place too (the waiting list)
  const closed = closedHit(await closedDays(service), input)
  if (closed) return NextResponse.json({ error: closedSay(closed, todayKey()) }, { status: 409 })

  // The room must be a place to stay that's open for booking
  // For the team's email: the place as they chose it. A shared kind ("Female dorm") with several beds or rooms: the
  // system picked one, so it says "Female dorm, any bed" rather than naming that bed. A whole place (a glass house, the
  // bamboo house: the "cabin" tag) is chosen as itself, so it's named: "Glass house 2"
  let roomName: string | null = null
  let camping = false
  if (input.itemId) {
    const { data: item } = await service.from('booking_items').select('name, category, is_active, tags, capacity').eq('id', input.itemId).maybeSingle()
    if (!item || item.category !== 'accommodation' || !item.is_active) return NextResponse.json({ error: 'That room can no longer be booked. Pick another.' }, { status: 400 })
    camping = isCampsite({ tags: item.tags as string[] | null })
    if (camping) {
      const rules = await campRules(service, todayKey(), input.checkIn ?? undefined, input.checkOut ?? undefined)
      const problem = rules && campProblem(rules, input.people.length, item.capacity as number | null, input.checkIn, input.checkOut)
      if (problem) return NextResponse.json({ error: problem }, { status: 400 })
    }
    const { data: all } = await service.from('booking_items').select('name, tags').eq('category', 'accommodation').eq('is_active', true)
    roomName = chosenLabel({ name: item.name, tags: (item.tags as string[] | null) ?? [], capacity: item.capacity as number | null },
      (all ?? []).map(x => ({ name: x.name as string, tags: (x.tags as string[] | null) ?? [] })))
  }

  // Everyone but campers answers the two questions about daily life here too
  const unsaid = camping ? null : livingMissing(input.answers)
  if (unsaid) return NextResponse.json({ error: unsaid.missing }, { status: 400 })

  const short = minStayProblem(MIN_STAY, input, camping)
  if (short) return NextResponse.json({ error: short }, { status: 400 })

  // Where it came from: the link says (a channel, or the member who shared it); a signed-in person needs no link
  const via = parseVia(body.via)
  let sourceBy: string | null = null
  if (via.username) {
    const { data: p } = await service.from('user_profiles').select('id').eq('username', via.username).maybeSingle()
    sourceBy = p?.id ?? null
  }
  const source = user && !via.channel ? { channel: 'portal', by: null, note: null } : { channel: via.channel ?? (input.answers.heard_from ? 'asked' : null), by: sourceBy, note: via.note }

  let stay: { id: string; ref: string; token: string }
  try {
    stay = await createStay(service, input, {
      enteredVia: user ? 'portal' : 'link', createdBy: user?.id ?? null, vouched: !!user, bookerProfileId: user?.id ?? null, source,
    })
  } catch (e) {
    console.error('stay request', e)
    return NextResponse.json({ error: 'We could not save your request. Please try again in a minute.' }, { status: 500 })
  }

  // The tracked link they came by (modules/growth): kept beside the stay, never in its way
  if (typeof body.link === 'string' && CODE.test(body.link)) await stayCame(stay.id, body.link)

  // Signed in: their profile photo (when they chose one here); otherwise kept privately with the stay, for the team
  if (photo?.ok) {
    if (user) await setAvatar(service, user.id, photo)
    else {
      const { data: booker } = await service.from('stay_people').select('id').eq('stay_id', stay.id).eq('is_booker', true).maybeSingle()
      if (booker) await keepStayPhoto(service, stay.id, booker.id, photo)
    }
  }

  // The account waits, unconfirmed, until they open their link; an email with an account already is left alone
  if (joining) {
    try {
      await startAccount(service, { email: input.people[0].email!, firstName: input.people[0].firstName, lastName: input.people[0].lastName, password: body.password as string, stayId: stay.id })
    } catch (e) {
      await logStay(service, stay.id, 'warning', { body: `Their account wasn't made with the request (they can choose a password on their link): ${e instanceof Error ? e.message : e}` })
    }
  }

  const link = stayLink(appUrl(), stay.token)
  const s = { check_in: input.checkIn, check_out: input.checkOut }
  const waiting = input.nothingFree && !input.itemId
  const account = user ? 'mine' as const : input.answers.account
  // Waited for (one email), so the screen says whether the link went out; the team's goes after the response
  const application = input.answers.apprentice
  const sent = await sendStayMessage(service, stay.id, [input.people[0].email!],
    application ? toGuest.applicationSent(application, link, account) : waiting ? toGuest.waitingList(s, link, account) : toGuest.requestSent(s, link, account), 'guest', { wait: true })
  const name = [input.people[0].firstName, input.people.length > 1 ? `+ ${input.people.length - 1}` : ''].filter(Boolean).join(' ')
  const fullName = [input.people[0].firstName, input.people[0].lastName].filter(Boolean).join(' ')
  const found = sourceLabel(source.channel, source.note, null, input.answers.heard_from)
  await sendStayMessage(service, stay.id, 'team', application
    ? toTeam.newApplication(input.people[0].firstName, fullName, application, found, `${appUrl()}/admin/stays/${stay.id}`)
    : toTeam.newRequest(name, [input.people[0].firstName, input.people[0].lastName].filter(Boolean).join(' '), s, roomName, input.hoursPerWeek,
      sourceLabel(source.channel, source.note, null, input.answers.heard_from), `${appUrl()}/admin/stays/${stay.id}`), 'team')

  // Signed in, the request is theirs already: they go straight to it. Otherwise only the email holds the link
  return NextResponse.json({ ok: true, email: input.people[0].email, waiting, application: !!application, ref: stay.ref, emailed: sent === 'sent', link: user ? `/stay/${stay.token}` : null })
}
