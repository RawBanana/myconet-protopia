import { fmtDate } from '@/core/lib/format'
import { withUnit, type Lit } from './lib'

/** Why there is no colour, or what the number was before */
export function sideLine(l: Lit): string {
  const day = l.day ? fmtDate(l.day) : ''
  switch (l.state.off) {
    case 'early': return `The light starts on ${fmtDate(l.starts_on!)}`
    case 'unmeasured': return 'Not measured yet'
    case 'unticked': return 'Not ticked yet'
    case 'old': return l.how === 'counted' ? `Not counted since ${day}` : `Last said ${day}, so it needs a new number`
    case 'nolimits': return 'No limits yet'
  }
  if (l.how === 'tick') return `Last done ${day}`
  if (l.how === 'number') return `Said on ${day}`
  if (l.before == null) return 'First counted this week'
  return l.before_day && l.before !== l.value ? `${l.value! > l.before ? 'Up' : 'Down'} from ${withUnit(l.before, l.unit)} on ${fmtDate(l.before_day)}` : 'No change this week'
}
