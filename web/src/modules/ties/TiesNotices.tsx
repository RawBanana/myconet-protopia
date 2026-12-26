import Link from 'next/link'
import { Icon, type IconName } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { heldLine, type Ties } from './ties'
import './ties.css'

/** On Today. `now`: what stopped and what you hold before you leave, above the day's work. `team`: what others left behind and what the brain asks, beside it */
export default function TiesNotices({ ties, part, timeZone }: { ties: Ties; part: 'now' | 'team'; timeZone: string }) {
  const me = ties.leaving.find(l => l.me)
  const held = heldLine(ties.leaving)
  if (part === 'now') return (
    <>
      {ties.broken.map(b => <Notice key={b.key} icon="alert" bad title={b.means} line={`Last worked ${fmtDate(b.since, 'weekdayTime', { timeZone })}`} />)}
      {me && <Notice icon="handshake" href="/handover" title={me.gone ? 'You left something open' : `You leave ${fmtDate(me.leaves_on, 'weekday')}`}
        line={`Pass on what’s in your name (${me.n}), or say you’ll keep it from afar`} />}
    </>
  )
  return (
    <>
      {held && <Notice icon="handshake" href="/handover" title={held.title} line={held.line} />}
      {ties.asks > 0 && <Notice icon="flag" href="/brain" title={ties.asks === 1 ? '1 suggestion waits for an answer' : `${ties.asks} suggestions wait for an answer`} line="From the living brain. A yes or a no is enough" />}
    </>
  )
}

function Notice({ icon, title, line, href, bad }: { icon: IconName; title: string; line: string; href?: string; bad?: boolean }) {
  const cls = bad ? 'tie-notice tie-notice--bad' : 'tie-notice'
  const body = <><Icon name={icon} size={20} /><span><b>{title}</b><small>{line}</small></span>{href && <Icon name="right" size={16} />}</>
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>
}
