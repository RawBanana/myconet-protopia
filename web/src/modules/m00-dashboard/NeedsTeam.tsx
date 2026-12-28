import Link from 'next/link'
import { Icon, SectionHead, type IconName } from '@/core/components/v4'
import { gapsLine, type GapRow } from '@/modules/gaps/GapsNotice'
import StillComing from '@/modules/ties/StillComing'
import { asksLine, heldLine, type StillComing as Arrival, type Ties } from '@/modules/ties/ties'
import '@/modules/ties/ties.css'

/**
 * On Today, for whoever runs the place: everything that waits for the team in one box, most urgent first (Roux, 28 Dec
 * 2026). An arrival is answered right here; the rest opens where it's settled. Who gets which line: the database decides
 * for arrivals and what's left behind, `gaps` is empty for anyone who doesn't look after people's details.
 * Something new that needs the team is a line here, never a box of its own.
 */
export default function NeedsTeam({ gaps, ties, arrivals, today }: { gaps: GapRow[]; ties: Ties; arrivals: Arrival[]; today: string }) {
  const held = heldLine(ties.leaving)
  if (!arrivals.length && !held && !ties.asks && !gaps.length) return null
  return (
    <section aria-label="Needs the team">
      <SectionHead title="Needs the team" />
      <ul className="tie-list">
        <StillComing rows={arrivals} today={today} />
        {held && <Line icon="handshake" href="/handover" {...held} />}
        {ties.asks > 0 && <Line icon="flag" href="/order#answers" {...asksLine(ties.asks)} />}
        {gaps.length > 0 && <Line icon="alert" href="/data-gaps" {...gapsLine(gaps)} />}
      </ul>
    </section>
  )
}

function Line({ icon, title, line, href }: { icon: IconName; title: string; line: string; href: string }) {
  return (
    <li>
      <Link href={href} className="tie-line">
        <Icon name={icon} size={20} className="tie-icon" />
        <span className="tie-main"><b>{title}</b><small>{line}</small></span>
        <Icon name="right" size={16} />
      </Link>
    </li>
  )
}
