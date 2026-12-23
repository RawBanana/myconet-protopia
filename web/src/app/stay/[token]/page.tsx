import { notFound } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { loadBook } from '@/modules/m20-stays/book/book-server'
import { finishExtras, openPrivate } from '@/modules/m20-stays/book/private-server'
import { PrivateStay } from '@/modules/m20-stays/book/PrivateStay'
import { LostLink } from '@/modules/m20-stays/book/LostLink'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'

export const metadata = { title: 'Your stay', robots: { index: false, follow: false }, referrer: 'no-referrer' as const }
export const dynamic = 'force-dynamic'

/** A stay's private link: no account needed. Anyone holding the link can open it, so it shows only what they entered */
export default async function PrivateStayPage({ params }: { params: Promise<{ token: string }> }) {
  if (!STAYS_ON) notFound()
  const { token } = await params
  const service = createServiceClient()
  const v = await openPrivate(service, token)
  if (!v) return <LostLink gone />
  const supabase = await createClient()
  // Finish booking prices the place from the places' rates (the room price and VAT in the stay agreement)
  const bookP = loadBook(supabase, null, null, {}, false)
  const [book, x, { data: { user } }] = await Promise.all([bookP, bookP.then(b => finishExtras(service, v, b.rooms)), supabase.auth.getUser()])
  // Who's looking, for the page's next step: a visitor, someone signed in who is on this stay (their Dashboard leads
  // back here), or someone else signed in
  const viewer = !user ? 'visitor' : user.id === v.me.profile_id || user.id === v.stay.booker_id ? 'mine' : 'signed-in'
  const page = <PrivateStay v={v} token={token} book={book} x={x} viewer={viewer} />
  // Signed in, the page sits inside the portal's shell (AppShell), which scrolls: the same column as on its own
  return viewer === 'visitor' ? page : <div className="sx-main sx-main--shell">{page}</div>
}
