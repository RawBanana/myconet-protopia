/**
 * Changing a stay's status by hand, the same from the stay page's More menu and the side panel's Status: which moves make
 * sense from here, and what to ask before one that can't simply be put back.
 */
import { BOOKED, canMoveStage, NEXT_STAGES, type Stage } from '../lib/stages'
import type { StayAccess, StayEventRow, StayRow } from '../lib/types'

/** The moves offered (the stay's own status first), and the one that undoes On site when there is one */
export function stageChoices(stay: StayRow, events: StayEventRow[], access: StayAccess, today: string): { stages: Stage[]; backTo: Stage | null } {
  // Only the moves that make sense from here (Sonia's QA pass: someone on site was offered all 12). Approved, Deposit
  // paid and Fully paid come from Approve and from checking payments, never from this list
  const stages = [stay.stage, ...(NEXT_STAGES[stay.stage] ?? []).filter(s => canMoveStage(stay.stage, s, access) && (s !== 'on_site' || !stay.check_in || stay.check_in <= today))]
  // Departed by mistake (Left is one tap on Today): back On site while it's fresh. An earlier last day stays as it was cut
  if (stay.stage === 'left' && access.admin && stay.check_out && stay.check_out >= today) stages.push('on_site')
  // On site by mistake (Arrived is one tap on a phone): "Not arrived yet" puts back the status it had before, from the
  // stay's log (Ready to arrive if the log doesn't say)
  const backTo: Stage | null = stay.stage === 'on_site' && canMoveStage('on_site', 'arriving', access)
    ? ((events.find(e => e.kind === 'stage' && e.data?.to === 'on_site')?.data?.from as Stage | undefined) ?? 'arriving')
    : null
  if (backTo && backTo !== 'on_site' && BOOKED.includes(backTo) && !stages.includes(backTo)) stages.push(backTo)
  return { stages, backTo }
}

/** Asks before Cancelled and an early Departed. null: leave it as it is; else whether to email the guest */
export function askBeforeMove(stay: StayRow, to: Stage, booker: { first_name: string; email: string | null } | undefined, today: string): { tell: boolean } | null {
  if (to === 'left' && stay.check_out && stay.check_out > today) {
    return window.confirm('Departed already? The stay and its bed end today.') ? { tell: false } : null
  }
  if (to !== 'not_coming') return { tell: false }
  // Cancelling asks next whether to email the guest (Sonia, 11 Dec: "all of them"); before, no email was ever sent
  if (!window.confirm(`Cancel this stay? ${stay.booking_id && BOOKED.includes(stay.stage) ? 'Its bed goes back on the calendar.' : ''}`.trim())) return null
  return { tell: !!booker?.email && window.confirm(`Email ${booker.first_name || 'the guest'} that the stay is cancelled? Cancel = no email.`) }
}
