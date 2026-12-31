import Link from 'next/link'
import { ActiveInView } from '@/core/components/v4/ActiveInView'
import './people.css'

export type PeopleTab = 'team' | 'leads' | 'community' | 'requests' | 'checklist' | 'roles' | 'accounts'

const TABS: { key: PeopleTab; label: string; href: string; team?: boolean; own?: boolean }[] = [
  { key: 'team', label: 'Who’s who', href: '/people' },
  // `own`: the word stays in every language (Leads is also what a circle lead does). Everyone new, by themselves (modules/people/leads.ts), for admins: it shows their messages
  { key: 'leads', label: 'Leads', href: '/people/leads', team: true, own: true },
  { key: 'community', label: 'Community', href: '/members' },
  { key: 'requests', label: 'Requests and payments', href: '/admin/people', team: true },
  { key: 'checklist', label: 'Guest checklist', href: '/people/checklist', team: true },
  { key: 'roles', label: 'Roles', href: '/admin/people/roles', team: true },
  // Who holds which account elsewhere (modules/accounts): the page shows it to admins and the people they let in
  { key: 'accounts', label: 'Accounts', href: '/admin/accounts', team: true },
]

/**
 * The parts of People, for the team (Roux, 23 Dec 2026: People and Members as two menu items was confusing). Who's who is
 * the working view, one row per person; Community is what members see of each other; Requests and payments is the path from
 * asking to paid. `cook`: someone from the kitchen, who has the first two only. Everyone else sees Community with no tabs.
 */
export function PeopleTabs({ on, cook = false }: { on: PeopleTab; cook?: boolean }) {
  return (
    <nav className="v4-seg v4-seg--links ppl-tabs" aria-label="People">
      {TABS.filter(t => !cook || !t.team).map(t => (
        <Link key={t.key} href={t.href} translate={t.own ? 'no' : undefined} className={t.key === on ? 'on' : undefined} aria-current={t.key === on ? 'page' : undefined}>{t.label}</Link>
      ))}
      <ActiveInView key={on} />
    </nav>
  )
}
