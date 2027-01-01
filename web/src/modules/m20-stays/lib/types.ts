import type { CampSpot } from './camping'
import type { Stage } from './stages'

/** public.stays, as the screens read it */
export interface StayRow {
  id: string
  ref: string
  booker_id: string | null
  created_by: string | null
  entered_via: 'link' | 'portal' | 'hand'
  check_in: string | null
  check_out: string | null
  item_id: string | null
  booking_id: string | null
  nothing_free: boolean
  wish: string | null
  hours_per_week: number | null
  skills: string[]
  answers: StayAnswers
  source_channel: string | null
  source_by: string | null
  source_note: string | null
  stage: Stage
  stage_changed_at: string
  closed_as: 'declined' | 'cancelled' | null
  closed_at: string | null
  total_amount: number | null
  deposit_amount: number | null
  currency: string
  deal_note: string | null
  /** Booked before the community used Stays: the money is in the team's sheet (stays.sheetName), left out of every money
   *  figure. Undefined until migration 20270119000000 is applied */
  booked_before?: boolean
  /** When the team confirmed the arrival (null: On site by the daily job, not confirmed yet; decision #157). Optional:
   *  undefined until migration 20270126000000 is applied, which counts as confirmed */
  arrived_at?: string | null
  arrived_by?: string | null
  /** Other dates the booker asked for on their private link (Change your dates), when, and their line to the team; null
   *  when nothing is asked. Optional: undefined until migration 20270127000000 is applied */
  asked_check_in?: string | null
  asked_check_out?: string | null
  asked_at?: string | null
  asked_note?: string | null
  /** Postponed (public.stay_postpone): waiting for new dates since then, the money paid staying with the stay; null
   *  when not. postponed_from keeps the dates and room it had. Optional: undefined until migration 20270323900000 */
  dates_pending_since?: string | null
  postponed_from?: { check_in: string | null; check_out: string | null; item_id: string | null; at?: string } | null
  /** The Wise payment links an admin made for this stay (deposit or whole stay; balance) */
  pay_link: string | null
  balance_link: string | null
  hold_until: string | null
  decided_by: string | null
  decided_at: string | null
  agreements_version: string | null
  agreed_at: string | null
  /** The full name typed when signing, and the drawn signature in the private stay-signatures bucket */
  signed_name: string | null
  signature_path: string | null
  purge_after: string | null
  created_at: string
  updated_at: string
}

/**
 * What the guest typed, kept as they typed it. Field names follow the profile's (step 2, user_intake): the booking
 * copies them to the profile once it has those fields.
 */
export interface StayAnswers {
  /** "Tell us about yourself" (the profile's "What are you up to in this world?") */
  about?: string
  what_brings_you?: string
  /** The two questions about daily life here (lib/living-questions.ts): for the team and the booker only */
  typical_week?: string
  living_together?: string
  daily_work?: 'no' | 'part_time' | 'full_time'
  exchange_experience?: string
  /** Camping: they choose the spot when they arrive, want one suggested, or want the forest */
  camp_spot?: CampSpot
  /** "How did you hear about us?", only when the link didn't say */
  heard_from?: string
  /** "Show my profile to other members?" */
  show_profile?: boolean
  /** The booking's "Your account" step: chose a password with the request, or continued as a guest (Sonia, 29 Nov) */
  account?: 'join' | 'guest'
  /** "I don't have WhatsApp. This is my phone number" (Sonia, 28 Nov): call or text them, never wa.me */
  no_whatsapp?: boolean
  /** "Keep me posted": news and events by email (also on the profile, step 2) */
  keep_posted?: boolean
  /** "Create your Protopia Portal account?", ticked on Finish booking's first screen */
  want_account?: boolean
  /** Finish booking: when each step was confirmed */
  finish?: { answers_at?: string; room_at?: string; hours_at?: string }
  /** An application to the apprentice program (the booking's own short flow, Sonia 6 Dec): a Lead with no dates or place
   *  until the team says yes. `start`: "2027-03" or "flexible"; `tracks`: from stays.apprentice.tracks. It never makes
   *  anyone an apprentice: only the team's Type does (lib/work-trade.ts) */
  apprentice?: { start: string; tracks: string[]; scholarship: boolean; scholarship_note?: string }
}

export interface StayPersonRow {
  id: string
  stay_id: string
  profile_id: string | null
  is_booker: boolean
  first_name: string
  last_name: string | null
  email: string | null
  is_child: boolean
  age: number | null
  link_sent_at: string | null
  link_opened_at: string | null
  sort_order: number
}

/** An extra charge on a stay (food, laundry, other): owed on top of the total, paid through stay_payments */
export interface StayChargeRow {
  id: string
  stay_id: string
  kind: 'food' | 'laundry' | 'other'
  amount: number
  currency: string
  note: string | null
  created_by: string | null
  created_at: string
}

/** How a payment was paid (stay_payments.method), in the order Record and check offers them */
export const PAY_METHODS = ['wise', 'cash', 'card', 'bank', 'other'] as const
export type PayMethod = (typeof PAY_METHODS)[number]
export const PAY_METHOD_LABEL: Record<PayMethod, string> = { wise: 'Wise', cash: 'Cash', card: 'Card', bank: 'Bank transfer', other: 'Other' }
export const isPayMethod = (v: unknown): v is PayMethod => typeof v === 'string' && (PAY_METHODS as readonly string[]).includes(v)

export interface StayPaymentRow {
  id: string
  stay_id: string
  kind: 'deposit' | 'balance' | 'full'
  /** The guest's "I paid", an admin recording money received, Wise itself, or only Wise's email */
  source: 'guest' | 'manual' | 'wise-email' | 'wise'
  /** How it was paid, when an admin recorded it by hand (Sonia, 8 Dec); null for older payments and "I paid" */
  method?: PayMethod | null
  amount: number | null
  currency: string
  claimed_at: string | null
  screenshot_path: string | null
  wise_seen: Record<string, unknown> | null
  wise_seen_at: string | null
  checked_by: string | null
  checked_at: string | null
  created_at: string
  /** The day the money came in, when it is known */
  paid_on?: string | null
}

export type StayEventKind =
  | 'created' | 'stage' | 'note' | 'whatsapp' | 'call' | 'next_step' | 'email' | 'email_not_sent'
  | 'link_sent' | 'link_opened' | 'changed' | 'confirmed' | 'declined' | 'cancelled' | 'deal'
  | 'agreed' | 'paid' | 'wise' | 'checked' | 'matched' | 'warning' | 'dates_asked' | 'dates_answered'

export interface StayEventRow {
  id: number
  stay_id: string
  at: string
  by: string | null
  kind: StayEventKind
  body: string | null
  data: Record<string, unknown>
}

/** Who someone is for stays (the database decides the same in private.stays_admin / stays_host) */
export interface StayAccess {
  admin: boolean
  host: boolean
  /** The signed-in team member's first name, to sign WhatsApp messages ("Alban from Protopia here") */
  me?: string | null
}
