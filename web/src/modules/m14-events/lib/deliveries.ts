/** Deliveries and shopping runs on the calendar (public.supply_calendar), shown here and changed on Shopping */
import type { CalendarEvent } from '../types'

export interface DeliveryDate { id: string; name: string; kind: 'delivery' | 'run' | 'bulk'; starts_at: string; ends_at: string; buyer: string | null; things: number }

export const isDeliveryId = (id: string) => id.startsWith('supply:')

export function deliveryEvent(d: DeliveryDate): CalendarEvent {
  return {
    id: `supply:${d.id}`, title: d.name, description: null, location: null, online_url: null,
    starts_at: d.starts_at, ends_at: d.ends_at, all_day: false,
    kind: 'daily', is_public: false, circle: null, category: 'Deliveries', project_id: null, proposal_id: null, created_by: '',
    feed_id: null, notes: null, notes_at: null, notes_author: null, times_set_at: null, times_author: null, creator: null, project: null, proposal: null,
  }
}
