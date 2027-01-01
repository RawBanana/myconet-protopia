import { whenWords } from '@/modules/people/words'
import type { Where } from '@/modules/people/lenses'

/** The People view of someone (inbox/people.ts), enough for one line */
export interface PersonFacts {
  where: Where; type: string | null; bed: string | null; from: string | null; to: string | null; ongoing: boolean; away: boolean; back: string | null; stayId: string | null
}

/** One short line, as People says it: "Volunteer · D1-3 · Leaves 28 Dec", "Team · No end date", "Guest · Arrives 4 Jan" */
export function peopleLine(p: PersonFacts | null, today: string): string {
  if (!p) return ''
  const when = whenWords(p, today).main
  const showBed = p.where === 'here' || p.where === 'away' || p.where === 'coming'
  return [p.type, showBed ? p.bed : null, when || (p.where === 'here' ? 'Here now' : '')].filter(Boolean).join(' · ')
}
