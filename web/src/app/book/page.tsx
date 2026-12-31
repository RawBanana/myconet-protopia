import { notFound } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/server'
import { BookFlow } from '@/modules/m20-stays/book/BookFlow'
import { loadBook } from '@/modules/m20-stays/book/book-server'
import { STAY_SETTINGS, STAYS_ON } from '@/modules/m20-stays/lib/config'
import { publicBookingOpen } from '@/modules/m20-stays/lib/guard'
import { VisitCount } from '@/modules/m20-stays/book/VisitCount'
import { BookingClosed } from '@/modules/m20-stays/book/BookingClosed'

export const metadata = { title: 'Stay with us' }

/**
 * Booking a stay (M20, "stays.requests"): the public booking link, no account needed (?via=instagram, ?via=member:sonia,
 * ?room=<id>&from=YYYY-MM-DD&to=YYYY-MM-DD, ?apprentice=1 for the apprentice program's application), and Plan a stay for someone signed in, which skips what's known. The public
 * link stays closed until Turnstile is set up (lib/guard.ts › publicBookingOpen).
 */
export default async function BookPage({ searchParams }: { searchParams: Promise<{ via?: string; room?: string; from?: string; to?: string; apprentice?: string; utm_content?: string }> }) {
  if (!STAYS_ON) notFound()
  const q = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user && !publicBookingOpen()) return <BookingClosed />
  const data = await loadBook(supabase, user?.id ?? null, user?.email ?? null, q)
  // ?apprentice=1 (the website's apply button, Sonia 6 Dec): the apprentice program's screen first, the booking a tap away
  return <>
    {!user && <VisitCount id={STAY_SETTINGS?.googleAnalyticsId ?? ''} />}
    <BookFlow data={data} siteKey={user ? '' : STAY_SETTINGS?.turnstileSiteKey ?? ''} apprentice={q.apprentice === '1'} />
  </>
}
