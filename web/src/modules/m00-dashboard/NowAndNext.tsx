import Link from 'next/link'
import { Icon } from '@/core/components/v4'
import type { Focus } from './YourTasks'
import '../brain/brain.css'

/** One line of the order of events: what we do now and what it opens. `open`: the page itself is for the team only */
export default function NowAndNext({ focus, open }: { focus: Focus[]; open: boolean }) {
  const now = focus.find(s => s.state === 'now'), next = focus.find(s => s.state === 'next')
  if (!now) return null
  const words = (
    <>
      <span><small>What we do now</small><b>{now.title}</b></span>
      {next && <span className="brn-now__next"><small>Then</small><b>{next.title}</b></span>}
      {open && <i>Order of events <Icon name="right" size={16} /></i>}
    </>
  )
  return open ? <Link className="v4-card brn-now" href="/order">{words}</Link> : <div className="v4-card brn-now">{words}</div>
}
