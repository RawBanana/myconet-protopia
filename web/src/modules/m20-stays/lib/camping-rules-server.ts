import type { createServiceClient } from '@/core/lib/supabase/service'
import { firstCampDay, type CampRules } from './camping'

/** Camping's notice and room on the nights ahead; null when camping isn't set up here. Service role: visitors can't read either */
export async function campRules(service: ReturnType<typeof createServiceClient>, today: string, from = today, to = firstCampDay(today, 540)): Promise<CampRules | null> {
  const [settings, room] = await Promise.all([
    service.from('camping_settings').select('notice_days, max_people').maybeSingle(),
    service.rpc('camping_room', { p_from: from, p_to: to }),
  ])
  if (settings.error || !settings.data) return null
  const { notice_days: noticeDays, max_people: max } = settings.data
  return { noticeDays, first: firstCampDay(today, noticeDays), room: (room.data ?? []).filter(r => r.room < max) }
}
