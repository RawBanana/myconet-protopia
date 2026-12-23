/**
 * Calendar invites, the server's side: reads what everyone holds, sends what's different, keeps what was sent. What to
 * send is lib/invite-plan.ts. Database: instance/migrations/20270224900000_protopia_calendar_invites.sql.
 *
 * Sent from the same Gmail as Stays' emails (STAYS_EMAIL_FROM, STAYS_SMTP_PASSWORD), one email per person: nobody sees
 * who else was invited. Only from the live portal: localhost shows the same screens and sends nothing.
 * Gmail lets an account write to 500 people a day, and bookings use it too, so invites stop at DAILY_CAP; the soonest
 * events go first and the rest follow the next day.
 */
import { createServiceClient } from '@/core/lib/supabase/service'
import { fmtDate } from '@/core/lib/format'
import { smtpSendAll, type SmtpMessage } from '@/modules/m18-meetings/lib/smtp'
import { renderEmail } from '@/modules/m20-stays/lib/email-layout'
import { appUrl, mailOn } from '@/modules/m20-stays/lib/mail'
import { PORTAL } from '@/modules/m20-stays/lib/messages'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { buildIcs, local, planInvites, type InviteAction, type InviteState, type Occ, type Snapshot } from './invite-plan'

export const INVITES_MIGRATION = 'instance/migrations/20270224900000_protopia_calendar_invites.sql'
const DAILY_CAP = 300
const CHUNK = 15
const RETRY_HOURS = [1, 3, 12, 24, 168]
export const INVITE_TZ = process.env.COMMUNITY_TIME_ZONE || 'UTC'

/** These tables aren't in the generated types until the migration is applied and `npm run db:types` is run */
type Rpc = { rpc: (fn: string, args?: object) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> }
const db = () => createServiceClient() as unknown as Rpc

/** The live portal, with an email sender: the only place that sends */
export const canSendInvites = () => mailOn() && typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers'

export class NotReady extends Error {}

export async function readInviteState(lock = false): Promise<InviteState | null> {
  const { data, error } = await db().rpc('calendar_invites_state', { p_lock: lock })
  if (error) throw error.code === 'PGRST202' ? new NotReady(`Calendar invites need a database change that hasn’t been applied yet (${INVITES_MIGRATION}).`) : new Error(error.message)
  return (data as { busy?: boolean }).busy ? null : (data as InviteState)
}

async function uidFor(key: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  const hex = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 40)}@${appUrl().replace(/^https?:\/\//, '') || 'portal'}`
}

const clock = (t: string) => local(t, INVITE_TZ).time
const dayName = (t: string) => fmtDate(local(t, INVITE_TZ).day, 'weekday')
/** "Sun 27 Dec, 19:00–20:00", "Fri 1 Jan", or for a repeat "from Mon 28 Dec, 08:45–09:15" */
export function whenLine(s: Pick<Snapshot, 'occ' | 'allDay'>, now: string): string {
  const next = s.occ.find(x => x.s > now) ?? s.occ[s.occ.length - 1]
  const last = local(next.e, INVITE_TZ).day
  const span = s.allDay
    ? `${dayName(next.s)}${last > local(next.s, INVITE_TZ).day ? ` to ${dayName(next.e)}` : ''}`
    : `${dayName(next.s)}, ${clock(next.s)}–${clock(next.e)}`
  return s.occ.length > 1 ? `Repeats, next ${span}` : span
}

function compose(a: InviteAction, o: { id: string; uid: string; sequence: number; name: string; now: string }): SmtpMessage {
  const { snapshot: s } = a
  const next: Occ = s.occ.find(x => x.s > o.now) ?? s.occ[0]
  const when = whenLine(s, o.now)
  const link = `${appUrl()}/calendar?event=${s.eventId}`
  const word = { new: 'Invitation', changed: 'Updated', cancelled: 'Cancelled' }[a.what]
  const mail = renderEmail({
    subject: `${word}: ${s.title} (${when})`,
    headline: a.what === 'cancelled' ? `${s.title} is off your calendar` : s.title,
    lines: [a.what === 'new' ? `This is happening at ${COMMUNITY_NAME} while you're here. Come if you feel like it: no need to answer.`
      : a.what === 'changed' ? 'Something about it changed. Your calendar follows by itself.'
      : 'It was cancelled, or it falls outside your stay.'],
    card: { rows: [{ label: 'When', value: when, strong: true }, { label: 'Where', value: next.location ?? '' }] },
    button: a.what === 'cancelled' ? { label: 'See the calendar', url: `${appUrl()}/calendar` } : { label: 'See it in the portal', url: link },
    links: [{ label: 'Stop calendar invites', url: `${appUrl()}/api/calendar/invites/stop?i=${o.id}` }],
    reach: `Reply to this email to reach the ${COMMUNITY_NAME} team.`,
    why: `You get this because you're staying at ${COMMUNITY_NAME}.`,
  }, PORTAL, appUrl())
  return {
    to: a.email, ...mail,
    calendar: {
      method: a.method,
      ics: buildIcs({
        method: a.method, uid: o.uid, sequence: o.sequence, snapshot: s, now: o.now, tz: INVITE_TZ, link,
        organizer: { name: COMMUNITY_NAME, email: process.env.STAYS_EMAIL_FROM! }, attendee: { name: o.name, email: a.email },
      }),
    },
  }
}

const send = (messages: SmtpMessage[]) => {
  const from = process.env.STAYS_EMAIL_FROM!
  return smtpSendAll({
    host: process.env.STAYS_SMTP_HOST!, port: Number(process.env.STAYS_SMTP_PORT || 465),
    username: from, password: process.env.STAYS_SMTP_PASSWORD!, from, fromName: COMMUNITY_NAME,
  }, messages)
}

/** Sends what's due. One run at a time (the database holds the lock). Never throws */
export async function runInvites(opts: { max?: number } = {}): Promise<{ sent: number; failed: number; left: number; note?: string }> {
  const none = (note: string) => ({ sent: 0, failed: 0, left: 0, note })
  if (!canSendInvites()) return none('not the live portal, or no email sender')
  let locked = false
  try {
    const state = await readInviteState(true)
    if (!state) return none('off, or already running')
    locked = true
    const finish = (error: string | null) => db().rpc('calendar_invites_save', { p_rows: [], p_done: true, p_error: error })
    // Nobody at all is a reading gone wrong, never a reason to cancel everything
    if (!state.people.some(p => p.email)) { await finish('Nobody on site has an email address.'); return none('nobody to write to') }

    const plan = planInvites(state, INVITE_TZ)
    const room = Math.max(0, Math.min(opts.max ?? DAILY_CAP, DAILY_CAP - state.sent_24h))
    const todo = plan.slice(0, room)
    const names = new Map(state.people.filter(p => p.email).map(p => [p.email!.toLowerCase(), p.name]))
    let sent = 0, failed = 0, trouble: string | null = null
    for (let i = 0; i < todo.length; i += CHUNK) {
      const batch = await Promise.all(todo.slice(i, i + CHUNK).map(async a => {
        const id = a.prev?.id ?? crypto.randomUUID()
        const uid = a.prev?.uid ?? await uidFor(a.key)
        // A first try that failed never reached anyone; everything after it counts up, so calendars take the newer one
        const sequence = !a.prev ? 0 : a.prev.state === 'failed' ? a.prev.sequence : a.prev.sequence + 1
        return { a, id, uid, sequence, message: compose(a, { id, uid, sequence, name: names.get(a.email) ?? a.email, now: state.now }) }
      }))
      const errors = await send(batch.map(b => b.message))
      // The sender itself is down (password, connection): nobody's fault, so nobody's try is used up
      if (errors.every(Boolean) && new Set(errors).size === 1 && errors.length > 1) { trouble = errors[0]; failed += errors.length; break }
      const at = new Date().toISOString()
      const rows = batch.map(({ a, id, uid, sequence }, n) => {
        const base = { id, invite_key: a.key, email: a.email, profile_id: a.profileId, uid }
        if (!errors[n]) { sent++; return { ...base, sequence, state: a.method === 'CANCEL' ? 'cancelled' : 'sent', snapshot: a.snapshot, last_sent_at: at, tries: 0, next_try_at: null, error: null } }
        failed++
        const tries = (a.prev?.tries ?? 0) + 1
        const again = new Date(Date.now() + RETRY_HOURS[Math.min(tries, RETRY_HOURS.length) - 1] * 3600000).toISOString()
        return { ...base, sequence: a.prev?.sequence ?? 0, state: a.prev?.state ?? 'failed', snapshot: a.prev?.snapshot ?? null, last_sent_at: null, tries, next_try_at: again, error: errors[n] }
      })
      const { error } = await db().rpc('calendar_invites_save', { p_rows: rows })
      if (error) { trouble = error.message; break }
    }
    await finish(trouble)
    return { sent, failed, left: plan.length - sent, ...(trouble ? { note: trouble } : {}) }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    console.warn(`[calendar invites] ${message}`)
    if (locked) { try { await db().rpc('calendar_invites_save', { p_rows: [], p_done: true, p_error: message }) } catch { /* the lock lets go by itself */ } }
    return none(message)
  }
}

/** One example, to the admin who asks for it: the next event, as everyone would get it. Changes nothing */
export async function sendTestInvite(to: string, name: string): Promise<string | null> {
  if (!canSendInvites()) return 'Test invites go out from the live portal only, not from this copy.'
  const state = await readInviteState()
  const a = state && planInvites({ ...state, invites: [], optouts: [], people: [{ profile_id: null, person_id: null, name, email: to, until: null, joined: true }] }, INVITE_TZ)[0]
  if (!a) return 'There’s no event coming up to send as a test.'
  const id = crypto.randomUUID()
  const [error] = await send([compose(a, { id, uid: `test-${id}@portal`, sequence: 0, name, now: state.now })])
  return error
}
