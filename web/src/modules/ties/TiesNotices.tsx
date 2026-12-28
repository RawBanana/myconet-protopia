import Link from 'next/link'
import { Icon, type IconName } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import type { Ties } from './ties'
import './ties.css'

/** On Today, above the day's work: what stopped, and what you hold before you leave. What waits for the team is in NeedsTeam */
export default function TiesNotices({ ties, timeZone }: { ties: Ties; timeZone: string }) {
  const me = ties.leaving.find(l => l.me)
  return (
    <>
      {ties.broken.map(b => <Notice key={b.key} icon="alert" bad title={b.means} line={`Last worked ${fmtDate(b.since, 'weekdayTime', { timeZone })}`} />)}
      {me && <Notice icon="handshake" href="/handover" title={me.gone ? 'You left something open' : `You leave ${fmtDate(me.leaves_on, 'weekday')}`}
        line={`Pass on what’s in your name (${me.n}), or say you’ll keep it from afar`} />}
    </>
  )
}

function Notice({ icon, title, line, href, bad }: { icon: IconName; title: string; line: string; href?: string; bad?: boolean }) {
  const cls = bad ? 'tie-notice tie-notice--bad' : 'tie-notice'
  const body = <><Icon name={icon} size={20} /><span><b>{title}</b><small>{line}</small></span>{href && <Icon name="right" size={16} />}</>
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>
}
