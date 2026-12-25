'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { isMenuActive, menuGroups, tabKeys } from '@/core/lib/nav'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { Icon } from '@/core/components/v4'
import { useChatUnread } from '@/modules/chat/live'

/**
 * The v4 phone tab bar (design/redesign-prototype/app.js › tabsHTML): four pages and
 * Menu, each with its name under the icon (orientation review O9). Which four depends on what someone does here
 * (core/lib/nav.ts › tabKeys). Hidden on wider screens (globals.css).
 */
export default function TabBarV4({ role, menuOpen, onMenu, signedIn = true, waiting: toAnswer = 0 }: { role: string; menuOpen: boolean; onMenu: () => void; signedIn?: boolean; waiting?: number }) {
  const pathname = usePathname()
  const all = menuGroups(COMMUNITY_NAME).flatMap(g => g.items)
  // Design review: a visitor's home is About, so their bar has no Dashboard tab (it would only send them there)
  const tabs = tabKeys(role, signedIn).filter(k => !(!signedIn && k === 'dashboard')).map(k => all.find(i => i.key === k)!).filter(Boolean)
  // New chat messages show on the Chat tab, or on Menu for someone whose chat is under it
  const unread = useChatUnread()
  const waiting = toAnswer + (tabs.some(t => t.key === 'chat') ? 0 : unread)
  const current = tabs.find(t => isMenuActive(t.href, pathname))
  const here = current ? null : all.find(i => isMenuActive(i.href, pathname))
  const short = (name: string) => (name.startsWith('About ') ? 'About' : name)
  // Design review (decision #85): the look lives in menu-review.css; the page you're on gets a soft pill behind its icon
  const look = (on: boolean) => ({ className: `v4-tab${on ? ' v4-tab--on' : ''}` })
  const dot = <i aria-hidden="true" style={{ position: 'absolute', top: 2, right: 12, width: 8, height: 8, borderRadius: 999, background: 'var(--accent, #2f7d4f)' }} />
  const icon = (name: React.ComponentProps<typeof Icon>['name'], marked = false) => <span className="v4-tab__ic" style={{ position: 'relative' }}><Icon name={name} size={22} />{marked && dot}</span>

  return (
    <nav className="v4-tabbar" aria-label="Main pages">
      {tabs.map(t => {
        const on = !menuOpen && current?.key === t.key
        return (
          <Link key={t.key} href={t.href} aria-current={on ? 'page' : undefined} {...look(on)} aria-label={t.key === 'chat' && unread ? `Chat, ${unread} new` : undefined}>
            {icon(t.icon, t.key === 'chat' && unread > 0)}
            <span>{short(t.name)}</span>
          </Link>
        )
      })}
      <button type="button" onClick={onMenu} aria-expanded={menuOpen} aria-controls="app-menu" {...look(menuOpen || !!here)}
        aria-label={waiting ? `Menu, ${waiting} new or waiting for you` : undefined}>
        {/* Something waits under Menu (People, Bookings, Applications): a dot, as phones show no menu numbers otherwise
            (the review of 9 Dec) */}
        {icon('menu', waiting > 0)}
        {/* Design review: Menu keeps its name; the bold label shows you're in one of its pages */}
        <span>Menu</span>
      </button>
    </nav>
  )
}
