import { EmptyState } from '@/core/components/v4'
import type { Db } from '@/core/types/database'
import { STAY_RULES, toStayPrices } from '@/modules/m15-bookings/lib/pricing'
import { appUrl } from '../lib/mail'
import { isCampsite } from '../lib/room-group'
import { Camping, type CampingState } from './Camping'
import { CampingListings, CampingResults, type CampListing, type CampResults } from './CampingListings'

/** The Camping tab of Manage places: what it brings, the settings, and the websites it's listed on */
export async function renderCamping(supabase: Db, admin: boolean, today: string) {
  const [settings, items, listed, results] = await Promise.all([
    supabase.from('camping_settings').select('is_open, small, medium, large, max_people, notice_days, rain_ok, rain_note, path_ok, path_note, updated_at').maybeSingle(),
    supabase.from('booking_items').select('id, name, description, tags, capacity, stay_prices, bookings(status, ends_at)').eq('category', 'accommodation').contains('tags', ['campsite']),
    supabase.from('camping_listings').select('via, name, site_url, status, needs, words, links_ok, listing_url, live_on').order('sort'),
    supabase.rpc('camping_results'),
  ])
  // Not there until 20270225900000_protopia_camping_range.sql is applied
  if (settings.error || !settings.data) return <EmptyState icon="tree" title="Camping isn’t set up yet" text="Its part of the database hasn’t been added." />
  const sites = (items.data ?? []).filter(isCampsite)
  const words = (size: string) => sites.find(s => s.name === `${size} campsite 1`)?.description ?? ''
  const prices = toStayPrices(sites[0]?.stay_prices)
  const holding = (b: { status: string; ends_at: string }) => (b.status === 'pending' || b.status === 'confirmed') && b.ends_at.slice(0, 10) > today
  const state: CampingState = {
    ...settings.data,
    words: { small: words('Small'), medium: words('Medium'), large: words('Large') },
    prices,
    booked: sites.filter(s => ((s.bookings ?? []) as { status: string; ends_at: string }[]).some(holding)).length,
  }
  const listings = (listed.data ?? []) as CampListing[]
  const brought = results.data as unknown as CampResults | null
  return (
    <div className="cmp">
      {brought && <CampingResults results={brought} live={listings.filter(l => l.status === 'live').length} />}
      <Camping key={settings.data.updated_at} state={state} admin={admin} />
      {brought && listings.length > 0 && prices?.night !== undefined && (
        <CampingListings listings={listings} results={brought} linkBase={`${appUrl()}/book?via=`}
          facts={{ price: `${STAY_RULES.currency} ${prices.night}`, vat: STAY_RULES.vatPercent, largest: Math.max(...sites.map(s => s.capacity ?? 0)), noticeDays: settings.data.notice_days }} />
      )}
    </div>
  )
}
