'use client'
import { EmptyState } from '@/core/components/v4'

/** Someone's page couldn't be read: they're still there, so say so (a 404 would say they aren't) */
export default function PersonError() {
  return <div className="v4-page"><EmptyState icon="user" title="This page couldn’t be read just now" text="Reload to try again." /></div>
}
