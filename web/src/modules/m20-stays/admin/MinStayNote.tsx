import { Icon } from '@/core/components/v4'
import { MIN_STAY } from '../lib/config'
import { minStayTeam } from '../lib/min-stay'
import '../panel.css'

/** On a request for fewer nights than the shortest stay (lib/min-stay.ts › shortRequest): the team decides */
export const MinStayNote = () => <p className="pp-clash" role="note"><Icon name="alert" size={14} /><span>{minStayTeam(MIN_STAY)}</span></p>
