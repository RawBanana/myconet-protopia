import { notFound } from 'next/navigation'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { renderBookingsAdmin } from '@/modules/m20-stays/admin/StaysAdminPage'

/** Admin › Bookings › Camping: the campsites as one thing: how many, the price, what to check first, open or closed */
export default async function AdminCampingPage() {
  if (!STAYS_ON) notFound()
  return renderBookingsAdmin('camping')
}
