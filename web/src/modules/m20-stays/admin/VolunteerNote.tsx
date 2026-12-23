'use client'

import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Result } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDateRange } from '@/core/lib/format'

interface Volunteers { max_people: number | null; volunteer_limit: number | null; most: number | null; over_from: string | null; over_to: string | null }

/** "This makes 5 volunteers on 3–9 Jan. The limit is 4." A warning only: Approve still works, because the limit is for a full house */
export function volunteerWarning(v: Volunteers | null | undefined): string | null {
  if (!v || v.volunteer_limit === null || !v.most || !v.over_from || !v.over_to) return null
  const when = v.over_from === v.over_to ? 'the night of' : 'nights between'
  return `Approving makes up to ${v.most} volunteers, ${when} ${fmtDateRange(v.over_from, v.over_to, { year: false })}. The limit is ${v.volunteer_limit} when the house is full.`
}

/** On Approve or decline: says when a volunteer would go over the community's volunteer limit (public.stay_volunteers) */
export function VolunteerNote({ stayId }: { stayId: string }) {
  const [v, setV] = useState<Volunteers | null>(null)
  useEffect(() => {
    let gone = false
    // Nothing shows for a stay that isn't a volunteer's, under the limit, or before the database file is run
    ;(createClient() as unknown as SupabaseClient).rpc('stay_volunteers', { p_stay: stayId })
      .then(({ data }) => { if (!gone) setV((data as Volunteers[] | null)?.[0] ?? null) })
    return () => { gone = true }
  }, [stayId])
  const words = volunteerWarning(v)
  return words ? <p className="sty-taken sty-volunteers"><Result tone="attention">{words}</Result></p> : null
}
