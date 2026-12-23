/**
 * One colour per status, used the same way everywhere (Sonia, 28 Nov: "the organization of the legend / filtering with
 * color coding should be more clear"): the pills, the filter chips (which are the legend), the Pipeline's columns and
 * the Calendar's bars. Colours live in status.css as `--st-bg` / `--st-ink` on `.stc--<status>`.
 * The chips are grouped by phase: Asking · Booked · On site · Done (Waitlist is Asking: nothing is booked yet).
 */
import { BOOKED, type Status } from '../lib/stages'
import type { ContactRow } from './contacts-server'

export const PHASES: { key: string; label: string; statuses: Status[] }[] = [
  { key: 'asking', label: 'Asking', statuses: ['lead', 'new', 'talking', 'call_booked', 'waiting_list'] },
  { key: 'booked', label: 'Booked', statuses: ['confirmed', 'deposit_paid', 'fully_paid', 'booked_before', 'arriving'] },
  { key: 'here', label: 'On site', statuses: ['arrived_unconfirmed', 'on_site'] },
  { key: 'done', label: 'Done', statuses: ['left', 'not_coming', 'declined'] },
]

/** The class that gives an element its status's colours (as --st-bg and --st-ink) */
export const stc = (s: Status) => `stc stc--${s}`

/**
 * The order rows come in when nothing else is asked for (Sonia, 28 Nov: "from top Applied, then Fully paid, then
 * Staying, in order from which ones require action"): requests to answer, then stays waiting on money, then ready to
 * arrive, then who is here, then the closed ones. Group by status uses it too.
 */
export const ACTION_ORDER: Status[] = [
  'new', 'talking', 'call_booked', 'lead', 'arrived_unconfirmed', 'confirmed', 'deposit_paid', 'waiting_list', 'fully_paid', 'booked_before', 'arriving',
  'on_site', 'left', 'not_coming', 'declined',
]
/** Where a row's status sits in ACTION_ORDER (no stay goes last) */
export const actionRank = (s: Status | null | undefined) => (s ? ACTION_ORDER.indexOf(s) : ACTION_ORDER.length)

/** A row's status for the chips, the order and Group by: On site for someone the team marked On site (who lives here,
 *  like the team), whatever their stay says, until someone clicks Away or From bookings (Sonia, 9 Dec: Alban, holding
 *  the place, showed as Approved from an old test stay); else their stay's (Arrived? keeps its own pill); null = no stay */
export const rowStatus = (r: Pick<ContactRow, 'stay' | 'presence'>): Status | null =>
  r.presence?.kind === 'on_site' && r.stay?.status !== 'arrived_unconfirmed' ? 'on_site' : r.stay?.status ?? null

/** Whether a status chip takes this status in: On site also takes Arrived? (not confirmed yet, but here: Sonia, 9 Dec,
 *  "they should be on site even if not approved"), so its number is everyone here and Arrived? is the part to confirm */
export const chipHas = (chip: Status, s: Status | null) => s === chip || (chip === 'on_site' && s === 'arrived_unconfirmed')


/**
 * The dashboard's "On site now" (private.on_site_now) counts by dates: everyone on a booked stay whose nights cover
 * today, companions too, and the team's word (presence) adds or takes away. People's On site chip counts stays by their
 * status. Where they differ, People says who and why (Sonia's test pass, 29 Nov: "On site now 11" against On site 9),
 * so the team can press Arrived or Departed, or leave it.
 */
export function onSiteByDates(rows: ContactRow[], today: string) {
  const covers = (r: ContactRow) => !!r.stay?.checkIn && !!r.stay.checkOut && r.stay.checkIn <= today && r.stay.checkOut > today
  const counted = (r: ContactRow) => r.presence?.kind === 'on_site'
    || (r.presence?.kind !== 'away' && r.presence?.kind !== 'test' && !!r.stay && BOOKED.includes(r.stay.stage) && covers(r))
  const here = rows.filter(counted)
  // A stay's companions have rows of their own, so its party counts once, not once per row
  const parties = new Set<string>()
  const total = here.reduce((n, r) => {
    if (!r.stay || !covers(r)) return n + 1
    if (parties.has(r.stay.id)) return n
    parties.add(r.stay.id)
    return n + Math.max(1, r.stay.people ?? 1)
  }, 0)
  // Arrived? (moved by the daily job, not confirmed) is On site here too: its own pill says it isn't confirmed
  const onSiteStatus = (r: ContactRow) => rowStatus(r) === 'on_site' || rowStatus(r) === 'arrived_unconfirmed'
  const extra = here.filter(r => !onSiteStatus(r)).map(r => ({
    row: r,
    why: r.presence?.kind === 'on_site' && !covers(r) ? 'marked On site by the team' : 'not marked arrived yet',
  }))
  const missing = rows.filter(r => onSiteStatus(r) && !counted(r)).map(r => ({
    row: r,
    why: r.presence?.kind === 'away' ? 'marked Away by the team' : r.stay?.checkOut && r.stay.checkOut <= today ? 'their last night has passed' : 'outside their dates',
  }))
  return { total, extra, missing }
}

/** Hours a week for someone who chose "Not this time" in the booking (re-test 29 Nov: it said "not recorded") */
export const NO_WORK_TRADE = 'None, not volunteering'
