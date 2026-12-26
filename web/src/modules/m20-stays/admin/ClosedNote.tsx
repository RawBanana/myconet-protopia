import { Icon } from '@/core/components/v4'
import { closedWarning, type ClosedDays } from '../lib/closed-days'
import '../panel.css'

/** Before Approve: this stay has nights an event closed to other guests. A sentence that wraps on a phone, so not the one-line Result */
export function ClosedNote({ on }: { on: ClosedDays }) {
  return <p className="pp-clash" role="note"><Icon name="alert" size={14} /><span>{closedWarning(on)}</span></p>
}
