/**
 * Where a stay is: one list of statuses, from the Miro board's CRM sketch (Sonia, 28 Nov), in this order:
 * Lead · Applied · In review · Call booked · Approved · Waitlist · Declined · Deposit paid · Fully paid · Cancelled ·
 * Ready to arrive · On site · Departed. (On site was Staying until 28 Nov: one word for being here, as the member
 * tiers and presence say.)
 * The database keeps its keys (public.stays.stage); Declined is "not coming" when an admin declined (closed_as).
 * Screens, emails to the team and the second brain say the labels; guests get their own words (StayStatus).
 */

export const STAGES = [
  'lead', 'new', 'talking', 'call_booked', 'confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left',
  'not_coming', 'waiting_list',
] as const
export type Stage = (typeof STAGES)[number]

export const STAGE_LABEL: Record<Stage, string> = {
  lead: 'Lead',
  new: 'Applied',
  talking: 'In review',
  call_booked: 'Call booked',
  confirmed: 'Approved',
  waiting_list: 'Waitlist',
  deposit_paid: 'Deposit paid',
  fully_paid: 'Fully paid',
  not_coming: 'Cancelled',
  arriving: 'Ready to arrive',
  on_site: 'On site',
  left: 'Departed',
}

/**
 * A stay's status: its stage, with Not coming split into Declined (an admin said no) and Cancelled, and Fully paid
 * shown as Booked before for a stay booked before Stays (stays.booked_before: its money is in the team's sheet, so the
 * portal doesn't know it's paid; Sonia, 29 Nov). Booked before holds its bed like Fully paid and moves on the same way
 * (Ready to arrive, On site), still without money figures.
 * **Arrived?** is On site that nobody has confirmed (stays.arrived_at is null): the daily job moves a booked stay to On
 * site on its arrival day, and the team taps Confirm arrival (Sonia, 8 Dec: "move to on-site with an approved button -
 * when it is not approved it should show a different color"). `arrivedAt` undefined (not read) counts as confirmed.
 */
export type Status = Stage | 'declined' | 'booked_before' | 'arrived_unconfirmed'
export const STATUSES: Status[] = [
  'lead', 'new', 'talking', 'call_booked', 'confirmed', 'waiting_list', 'declined', 'deposit_paid', 'fully_paid',
  'booked_before', 'not_coming', 'arriving', 'arrived_unconfirmed', 'on_site', 'left',
]
export const STATUS_LABEL: Record<Status, string> = { ...STAGE_LABEL, declined: 'Declined', booked_before: 'Booked before the portal', arrived_unconfirmed: 'Arrived?' }
export const statusOf = (stage: Stage, closedAs?: string | null, bookedBefore?: boolean | null, arrivedAt?: string | null): Status =>
  stage === 'not_coming' && closedAs === 'declined' ? 'declined'
    : stage === 'fully_paid' && bookedBefore ? 'booked_before'
      : stage === 'on_site' && arrivedAt === null ? 'arrived_unconfirmed'
        : stage

/** On site, and the team hasn't confirmed the arrival yet (the daily job moved it) */
export const arrivalToConfirm = (s: { stage: string; arrived_at?: string | null }) => s.stage === 'on_site' && s.arrived_at === null

/** The pipeline's columns, in order; Waitlist and Cancelled / Declined are folded away */
export const PIPELINE: Stage[] = ['lead', 'new', 'talking', 'call_booked', 'confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left']
export const FOLDED: Stage[] = ['waiting_list', 'not_coming']

/** Before an admin says yes. The hospitality lead may move a stay between these (private.stays_guard) */
export const EARLY: Stage[] = ['lead', 'new', 'talking', 'call_booked']
/** Still open: needs someone, or is coming */
export const OPEN: Stage[] = ['lead', 'new', 'talking', 'call_booked', 'waiting_list', 'confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site']
/** The room is the guest's (an admin said yes) */
export const BOOKED: Stage[] = ['confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site']

export const isStage = (s: unknown): s is Stage => typeof s === 'string' && (STAGES as readonly string[]).includes(s)
export const stageLabel = (s: string) => (isStage(s) ? STAGE_LABEL[s] : s)

/** What a hospitality lead may do with the stage (the database checks the same: private.stays_guard) */
export function canMoveStage(from: Stage, to: Stage, who: { admin: boolean; host: boolean }): boolean {
  if (from === to) return false
  if (who.admin) return true
  return who.host && EARLY.includes(from) && EARLY.includes(to)
}

/**
 * The status changes the team is offered from each status (Sonia's QA pass: someone on site was offered all 12).
 * Approve, Deposit paid and Fully paid aren't here: Approve books the room, and checking a payment moves the money
 * statuses. Cancelled asks first. The database still decides who may (stays_guard).
 */
export const NEXT_STAGES: Partial<Record<Stage, Stage[]>> = {
  lead: ['new', 'talking', 'call_booked', 'waiting_list', 'not_coming'],
  new: ['talking', 'call_booked', 'waiting_list', 'not_coming'],
  talking: ['call_booked', 'waiting_list', 'not_coming'],
  call_booked: ['talking', 'waiting_list', 'not_coming'],
  waiting_list: ['talking', 'call_booked', 'not_coming'],
  confirmed: ['talking', 'not_coming'],
  deposit_paid: ['arriving', 'on_site', 'not_coming'],
  fully_paid: ['arriving', 'on_site', 'not_coming'],
  arriving: ['on_site', 'not_coming'],
  on_site: ['left'],
  not_coming: ['talking'],
}
