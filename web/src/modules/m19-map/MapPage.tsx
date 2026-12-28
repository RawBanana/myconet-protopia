import { createClient } from '@/core/lib/supabase/server'
import Link from 'next/link'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { PageHeader } from '@/core/components/v4'
import MapV4, { type MapBookable } from './MapV4'
import { FIND_SELECT, SETUP_SELECT, TRAIL_SELECT, type Find, type MapSetup, type Trail } from './lib/finds'
import { canEditPlace, isKind, PLACE_SELECT, type Place } from './lib/places'

/**
 * M19 Map (v4.70.0): the picture of the land with every place on it. Signed-in people only (the
 * `places` table is readable by authenticated users). Reads places, the bookable things that have a pin
 * (booking_items.map_x/map_y, the Amenities map) and the picture (community_settings.site_map_url), plus the
 * community's finds and trails, the pictures from the air and how they line up with GPS (map_setup): empty for someone who isn't accepted yet, or before their migration.
 */
export default async function MapPage({ searchParams }: { searchParams: Promise<{ place?: string; kind?: string }> }) {
  const sp = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  // The map is for signed-in people; a visitor reads why instead of landing on Sign in (decision #76)
  if (!user) {
    return (
      <div className="v4-page">
        <PageHeader eyebrow="Community" title="Map" />
        <p className="v4-hint"><Link href={`/auth/login?next=${encodeURIComponent('/map')}`}>Sign in</Link> to see the map · <Link href="/auth/signup">Create account</Link></p>
      </div>
    )
  }

  const [profileRes, placesRes, itemsRes, mapRes, morePhotosRes, findsRes, trailsRes, mayAddRes, websiteRes, setupRes] = await Promise.all([
    supabase.from('user_profiles').select('role, lead_circles').eq('id', user.id).maybeSingle(),
    supabase.from('places').select(PLACE_SELECT).order('sort_order').order('name'),
    supabase.from('booking_items').select('id, name, category, map_x, map_y').eq('is_active', true).not('map_x', 'is', null),
    supabase.from('community_settings').select('site_map_url').maybeSingle(),
    supabase.from('places').select('id, photos'),
    supabase.from('finds').select(FIND_SELECT).order('name').limit(500),
    supabase.from('trails').select(TRAIL_SELECT).order('name').order('position', { referencedTable: 'trail_stops' }),
    supabase.rpc('can_add_finds'),
    supabase.from('places').select('id').eq('on_website', true),
    supabase.from('map_setup').select(SETUP_SELECT).maybeSingle(),
  ])
  const role = (profileRes.data?.role) ?? 'explorer'
  const leadCircles = (profileRes.data?.lead_circles as string[] | null) ?? []
  // A community that hasn't applied the places migration yet still gets the map of its bookable things
  const morePhotos = new Map(((morePhotosRes.error ? [] : morePhotosRes.data) ?? []).map(p => [p.id as string, (p.photos as string[] | null) ?? []]))
  const places = ((placesRes.error ? [] : placesRes.data) ?? []).map(p => ({ ...p, photos: morePhotos.get(p.id as string) ?? [], kind: isKind(p.kind) ? p.kind : 'other' }) as Place)
  const bookables = ((itemsRes.error ? [] : itemsRes.data) ?? []) as MapBookable[]
  const mapUrl = mapRes.error ? null : ((mapRes.data)?.site_map_url ?? null)

  // Task titles for the places that link one (a place's "Task" button)
  const projectIds = [...new Set(places.map(p => p.project_id).filter((id): id is string => !!id))]
  const tasks = projectIds.length
    ? ((await supabase.from('projects').select('id, title').in('id', projectIds)).data ?? [])
    : []

  // The task a place links to is picked from the board (only people who can change places need the list)
  const taskOptions = canEditPlace(null, role, leadCircles)
    ? ((await supabase.from('projects').select('id, title').order('updated_at', { ascending: false }).limit(300)).data ?? [])
    : []

  return (
    <MapV4
      communityName={COMMUNITY_NAME}
      mapUrl={mapUrl}
      initialPlaces={places}
      bookables={bookables}
      tasks={tasks}
      taskOptions={taskOptions}
      role={role}
      leadCircles={leadCircles}
      initialPlace={sp.place ?? null}
      initialKind={isKind(sp.kind) ? sp.kind : null}
      placesReady={!placesRes.error}
      userId={user.id}
      initialFinds={(findsRes.data ?? []) as Find[]}
      initialTrails={(trailsRes.data ?? []) as unknown as Trail[]}
      initialSetup={(setupRes.data ?? null) as unknown as MapSetup | null}
      canAddFinds={mayAddRes.data === true}
      placesOnWebsite={(websiteRes.data ?? []).map(p => p.id)}
    />
  )
}
