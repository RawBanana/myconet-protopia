'use client'

import { useLinkStatus } from 'next/link'
import { Icon } from './index'

/**
 * The arrow at the end of a link that opens another page. It turns into a spinner from the tap until that page starts to
 * show, so a slow page never looks like a tap that didn't work. Only inside a `<Link>`.
 */
export default function LinkArrow({ size = 16 }: { size?: number }) {
  const { pending } = useLinkStatus()
  return pending
    ? <><Icon name="loader" size={size} className="v4-spin" /><span className="sr-only" role="status">Loading…</span></>
    : <Icon name="right" size={size} />
}
