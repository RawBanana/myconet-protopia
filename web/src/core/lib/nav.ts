import { moduleOn } from './modules'
import { isAdmin, isCircleAdmin, isJoiningOrAbove } from './roles'

/** The Stays module is on (modules/m20-stays/lib/config.ts reads the same setting) */
const STAYS_ON = !!process.env.NEXT_PUBLIC_STAY_REQUESTS

/** Where booking requests are answered: with Stays on, the rooms' requests are in Stays › Rooms */
export const BOOKING_REQUESTS = STAYS_ON ? { href: '/admin/bookings/rooms', where: 'Bookings › Rooms' } : { href: '/admin/bookings', where: 'Bookings' }

/* ─── The v4 menu (Sonia, 19 Nov; design/redesign-prototype/app.js › NAV) ───
 * The menu, the phone tab bar and search all read this one list.
 */

/** Names from the shared v4 icon set (core/components/v4/icons.ts) */
export type MenuIcon =
  | 'home' | 'book' | 'users' | 'calendar' | 'circles' | 'pin' | 'map'
  | 'board' | 'handshake' | 'chat' | 'scale' | 'inbox' | 'box' | 'shield' | 'bed' | 'drop' | 'list'
  | 'sprout' | 'clock' | 'brain' | 'mic' | 'help' | 'cart' | 'flag' | 'info'

export interface MenuItem {
  key: string
  name: string
  href: string
  icon: MenuIcon
  /** Below joining member the item shows a lock and isn't a link (orientation review O5). */
  joiningUp?: boolean
  /** Shown only to circle leads and admins. */
  admin?: boolean
}

export interface MenuGroup {
  label: string
  /** One quiet line under the label, for explorers and joining members (O7). */
  line?: string
  items: MenuItem[]
}

/**
 * Admin › Inbox (was Admin › WhatsApp, Roux 21 Dec 2026): WhatsApp, email and portal booking requests in one list, live
 * (module 'whatsapp'; email shows when the server has "inbox.email"; the page lets in admins only)
 */
const WHATSAPP_ITEM: MenuItem[] = moduleOn('whatsapp')
  ? [{ key: 'inbox', name: 'Inbox', href: '/admin/inbox', icon: 'inbox', admin: true }]
  : []

/** Each item has its own icon: in the slim menu the icon is all you see */
export function menuGroups(communityName: string): MenuGroup[] {
  return [
    // Admin, organised around what the team does (Sonia, 28 Nov): the stays CRM first, then the places, the people, and
    // applications only while one waits (MenuV4 hides it with joining at once). The old addresses redirect
    // Admin was People and Bookings until 23 Dec 2026 (Sonia, 28 Nov: "a people list with contacts as a regular CRM, and bookings with a
    // calendar as we have now"). People is the CRM (applications to review on top, contacts, roles); Bookings the
    // calendar, rooms, tools and spaces. Without Stays: Applications, Bookings and People (roles) as before
    // Roux (21 Dec 2026): Admin first in the menu, the Inbox at its top ("one of the most important things, especially if
    // you're an admin"). Members without admin items don't see the group at all (MenuV4 drops an empty group)
    { label: 'Admin', items: STAYS_ON ? [
      // The Inbox, then Bookings, then Applications only while one is pending (MenuV4). People moved to Community: one item
      // for everyone, with the team's views inside it (Roux, 23 Dec 2026: People and Members as two tabs was confusing). The pages let in admins and the hospitality lead, and circle leads for rooms, tools and spaces
      ...WHATSAPP_ITEM,
      { key: 'bookings', name: 'Bookings', href: '/admin/bookings', icon: 'bed' as const, admin: true },
      // What the portal doesn't know yet (modules/gaps; Roux, 23 Dec 2026), for admins and the hospitality lead
      { key: 'gaps', name: 'Data gaps', href: '/data-gaps', icon: 'help' as const, admin: true },
      { key: 'applications', name: 'Applications', href: '/admin/applications', icon: 'sprout' as const, admin: true },
    ] : [
      { key: 'applications', name: 'Applications', href: '/admin/applications', icon: 'sprout' as const, admin: true },
      { key: 'bookings', name: 'Bookings', href: '/admin/bookings', icon: 'box' as const, admin: true },
      // Circle leads may look; only admins change it (the page decides)
      { key: 'permissions', name: 'Permissions', href: '/admin/permissions', icon: 'shield' as const, admin: true },
      ...WHATSAPP_ITEM,
    ] },
    { label: 'You', items: [
      // Each person's own day: their turns, tasks and circles' tasks (Roux, 25 Dec 2026; "Dashboard" until then, decision #83)
      { key: 'dashboard', name: 'Today', href: '/dashboard', icon: 'home' },
      // The info sheet (Roux, 28 Dec 2026: "one of the bottom menu items needs to literally be like an info sheet"): emergencies, role
      // cards, what to do when, and the most used links. Its words are Playbook pages, so it needs the module
      ...(moduleOn('playbook') ? [{ key: 'info', name: 'Info', href: '/info', icon: 'info' as const }] : []),
      // The order of events (Roux, 24 Dec 2026: "make it a primary page on the platform"): what we do now, next, and what it unlocks. Team only
      { key: 'order', name: 'Order of events', href: '/order', icon: 'flag', admin: true },
      // The community chat (module 'chat', Roux and Alban 22 Dec); the page says how to get in when someone isn't yet
      ...(moduleOn('chat') ? [{ key: 'chat', name: 'Chat', href: '/chat', icon: 'chat' as const }] : []),
      // Laundry (module 'laundry'): ask for laundry and see what you owe; admins see every room's ledger
      ...(moduleOn('laundry') ? [{ key: 'laundry', name: 'Laundry', href: '/laundry', icon: 'drop' as const }] : []),
      // Shopping (module 'shopping'): anyone adds what's needed; the team sees delivery days and costs too
      ...(moduleOn('shopping') ? [{ key: 'shopping', name: 'Shopping', href: '/shopping', icon: 'cart' as const }] : []),
      // Schedule (module 'schedule'): who cooks, cleans and holds which role each day, this week and the weeks ahead
      ...(moduleOn('schedule') ? [{ key: 'schedule', name: 'Schedule', href: '/schedule', icon: 'clock' as const }] : []),
    ] },
    { label: 'Community', line: 'Who we are and what’s here', items: [
      { key: 'about', name: `About ${communityName}`, href: '/about', icon: 'book' },
      // The Playbook (module 'playbook'): each person sees the pages meant for them, visitors the public ones
      ...(moduleOn('playbook') ? [{ key: 'playbook', name: 'Playbook', href: '/playbook', icon: 'list' as const }] : []),
      // One place for people: the community for everyone, and for the team the working view, requests and roles as tabs
      { key: 'people', name: 'People', href: '/people', icon: 'users' },
      { key: 'calendar', name: 'Calendar', href: '/calendar', icon: 'calendar' },
      { key: 'circles', name: 'Circles', href: '/circles', icon: 'circles' },
      // The space (v4.102.0): Amenities & tools and the Map behind one item; both pages switch between the two.
      // Readable by explorers; only booking waits (O5)
      { key: 'space', name: 'The space', href: '/amenities', icon: 'pin' },
    ] },
    { label: 'Working together', line: 'How we plan, agree and decide', items: [
      // The living brain (Roux, 22 Dec 2026): what the portal noticed, what it learned and the numbers behind the order of events. Team only
      { key: 'brain', name: 'Living brain', href: '/brain', icon: 'brain', admin: true },
      { key: 'operations', name: 'Operations', href: '/operations', icon: 'board' },
      // Parked in the design review (Sonia, 2026-11-22): no agreements yet; /agreements still works
      ...([]),
      ...(moduleOn('meetings') ? [{ key: 'meetings', name: 'Meetings', href: '/meetings', icon: 'mic' as const, joiningUp: true }] : []),
      { key: 'governance', name: 'Governance', href: '/governance', icon: 'scale' },
    ] },
  ]
}

/**
 * The phone tab bar: four pages and Menu, by what someone does here (Roux, 25 Dec 2026), with Info always one of them
 * (Roux, 28 Dec 2026). People living at the place get their day, the schedule, the chat and Info; leads the board instead of
 * the schedule; admins the Inbox and the board (new chat messages then show on Menu). Before joining: About first, as before
 * (O8). A module that's off leaves its place to the next page.
 */
export function tabKeys(role: string, signedIn = true): string[] {
  const order = !signedIn ? ['about', 'calendar', 'people', 'info']
    : !isJoiningOrAbove(role) ? ['dashboard', 'about', 'calendar', 'info']
    : isAdmin(role) ? ['dashboard', 'inbox', 'operations', 'info']
    : isCircleAdmin(role) || role === 'project_lead' ? ['dashboard', 'operations', 'chat', 'info']
    : ['dashboard', 'schedule', 'chat', 'info']
  const on: Record<string, boolean> = { inbox: moduleOn('whatsapp'), chat: moduleOn('chat'), schedule: moduleOn('schedule'), info: moduleOn('playbook') }
  return [...new Set([...order, 'operations', 'calendar', 'people'])].filter(k => on[k] !== false).slice(0, 4)
}

/** Older addresses that open the same page, so the menu item stays highlighted there. */
const ALSO: Record<string, string[]> = {
  '/about': ['/blueprint'],
  '/amenities': ['/accommodation', '/resources', '/map'],
  ...(STAYS_ON
    ? { '/people': ['/handover', '/members', '/u/', '/admin/people', '/admin/permissions', '/admin/users', '/admin/questions', '/admin/reports', '/admin/stays'], '/admin/bookings': ['/admin/places'] }
    : { '/people': ['/handover', '/members', '/u/'], '/admin/permissions': ['/admin/users', '/admin/questions', '/admin/reports'] }),
}

export function isMenuActive(href: string, pathname: string): boolean {
  if (href === '/dashboard') return pathname === '/dashboard'
  // A role card is a Playbook page people open from Info
  if (pathname.startsWith('/playbook/role-')) return href === '/info'
  return [href, ...(ALSO[href] ?? [])].some(p => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))
}
