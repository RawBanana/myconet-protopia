import Link from 'next/link'
import { Icon, SectionHead } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { birthdayWhen, type Upcoming } from './birthdays'
import '@/modules/ties/ties.css'

/** "Birthday in 3 days: Ada", from a week before until the day itself. The team gets each name as a link to their page */
export default function BirthdayLines({ rows, today, team }: { rows: Upcoming[]; today: string; team?: boolean }) {
  return (
    <>
      {rows.map(b => (
        <li key={b.id}>
          <Icon name="heart" size={20} className="tie-icon" />
          <span className="tie-main">
            <b><span>{birthdayWhen(b.day, today)}</span>: {team ? <Link href={`/people/${b.id}`} prefetch={false} translate="no">{b.name}</Link> : <span translate="no">{b.name}</span>}</b>
            <small>{fmtDate(b.day, 'weekday')}{!b.here && b.until && <>{' · '}<span>Leaves before it, on {fmtDate(b.until, 'weekday')}</span></>}{team && !b.shown && <>{' · '}<span>Only the team sees this</span></>}</small>
          </span>
        </li>
      ))}
    </>
  )
}

/** On Today for everyone who isn't on the team: birthdays of people who chose to show them */
export function Birthdays({ rows, today }: { rows: Upcoming[]; today: string }) {
  if (!rows.length) return null
  return <section aria-label="Birthdays"><SectionHead title="Birthdays" /><ul className="tie-list"><BirthdayLines rows={rows} today={today} /></ul></section>
}
