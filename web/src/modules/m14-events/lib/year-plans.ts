/** Dates held or confirmed in the year (/calendar/year), shown on the calendar for the team and changed there */
import type { CalendarEvent } from '../types'

export interface YearPlan { id: string; title: string; status: string; starts_on: string; ends_on: string | null }

export const isYearPlanId = (id: string) => id.startsWith('year:')

/** All day, both ends included. Noon UTC is the same day on the community's clock, as for every all-day event */
export function yearPlanEvent(p: YearPlan): CalendarEvent {
  return {
    id: `year:${p.id}`, title: p.status === 'held' ? `${p.title} (dates held)` : p.title, description: null, location: null, online_url: null,
    starts_at: `${p.starts_on}T12:00:00Z`, ends_at: p.ends_on ? `${p.ends_on}T12:00:00Z` : null, all_day: true,
    kind: 'core', is_public: false, circle: null, category: 'The year', project_id: null, proposal_id: null, created_by: '',
    feed_id: null, notes: null, notes_at: null, notes_author: null, times_set_at: null, times_author: null, creator: null, project: null, proposal: null,
  }
}
