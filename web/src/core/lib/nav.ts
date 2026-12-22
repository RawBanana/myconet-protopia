import { moduleOn } from './modules'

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
  | 'board' | 'handshake' | 'chat' | 'scale' | 'inbox' | 'box' | 'shield' | 'bed' | 'drop'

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
  ? [{ key: 'inbox', name: 'Inbox', href: '/admin/inbox', icon: 'chat', admin: true }]
  : []

export function menuGroups(communityName: string): MenuGroup[] {
  return [
    // Admin, organised around what the team does (Sonia, 28 Nov): the stays CRM first, then the places, the people, and
    // applications only while one waits (MenuV4 hides it with joining at once). The old addresses redirect
    // Admin is People and Bookings (Sonia, 28 Nov: "a people list with contacts as a regular CRM, and bookings with a
    // calendar as we have now"). People is the CRM (applications to review on top, contacts, roles); Bookings the
    // calendar, rooms, tools and spaces. Without Stays: Applications, Bookings and People (roles) as before
    // Roux (21 Dec 2026): Admin first in the menu, the Inbox at its top ("one of the most important things, especially if
    // you're an admin"). Members without admin items don't see the group at all (MenuV4 drops an empty group)
    { label: 'Admin', items: STAYS_ON ? [
      // The Inbox, then Bookings, then People (Sonia: "call it bookings and then people"), then Applications only while one is
      // pending (MenuV4). The pages let in admins and the hospitality lead, and circle leads for rooms, tools and spaces
      ...WHATSAPP_ITEM,
      { key: 'bookings', name: 'Bookings', href: '/admin/bookings', icon: 'bed' as const, admin: true },
      { key: 'people', name: 'People', href: '/admin/people', icon: 'users' as const, admin: true },
      { key: 'applications', name: 'Applications', href: '/admin/applications', icon: 'inbox' as const, admin: true },
    ] : [
      { key: 'applications', name: 'Applications', href: '/admin/applications', icon: 'inbox' as const, admin: true },
      { key: 'bookings', name: 'Bookings', href: '/admin/bookings', icon: 'box' as const, admin: true },
      // Circle leads may look; only admins change it (the page decides)
      { key: 'permissions', name: 'Permissions', href: '/admin/permissions', icon: 'shield' as const, admin: true },
      ...WHATSAPP_ITEM,
    ] },
    { label: 'You', items: [
      // Design review (decision #83): "Dashboard", without "My"
      { key: 'dashboard', name: 'Dashboard', href: '/dashboard', icon: 'home' },
      // Laundry (module 'laundry'): ask for laundry and see what you owe; admins see every room's ledger
      ...(moduleOn('laundry') ? [{ key: 'laundry', name: 'Laundry', href: '/laundry', icon: 'drop' as const }] : []),
      // Schedule (module 'schedule'): who cooks, cleans and holds which role each day, this week and the weeks ahead
      ...(moduleOn('schedule') ? [{ key: 'schedule', name: 'Schedule', href: '/schedule', icon: 'calendar' as const }] : []),
    ] },
    { label: 'Community', line: 'Who we are and what’s here', items: [
      { key: 'about', name: `About ${communityName}`, href: '/about', icon: 'book' },
      { key: 'members', name: 'Members', href: '/members', icon: 'users' },
      { key: 'calendar', name: 'Calendar', href: '/calendar', icon: 'calendar' },
      { key: 'circles', name: 'Circles', href: '/circles', icon: 'circles' },
      // The space (v4.102.0): Amenities & tools and the Map behind one item; both pages switch between the two.
      // Readable by explorers; only booking waits (O5)
      { key: 'space', name: 'The space', href: '/amenities', icon: 'pin' },
    ] },
    { label: 'Working together', line: 'How we plan, agree and decide', items: [
      { key: 'operations', name: 'Operations', href: '/operations', icon: 'board' },
      // Parked in the design review (Sonia, 2026-11-22): no agreements yet; /agreements still works
      ...([]),
      ...(moduleOn('meetings') ? [{ key: 'meetings', name: 'Meetings', href: '/meetings', icon: 'chat' as const, joiningUp: true }] : []),
      { key: 'governance', name: 'Governance', href: '/governance', icon: 'scale' },
    ] },
  ]
}

/** The phone tab bar: four pages and Menu. Explorers and joining members get About instead of Operations (O8). */
export function tabKeys(newcomer: boolean): string[] {
  return ['dashboard', newcomer ? 'about' : 'operations', 'calendar', 'members']
}

/** Older addresses that open the same page, so the menu item stays highlighted there. */
const ALSO: Record<string, string[]> = {
  '/members': ['/u/'],
  '/about': ['/blueprint'],
  '/amenities': ['/accommodation', '/resources', '/map'],
  ...(STAYS_ON
    ? { '/admin/people': ['/admin/permissions', '/admin/users', '/admin/questions', '/admin/reports', '/admin/stays'], '/admin/bookings': ['/admin/places'] }
    : { '/admin/permissions': ['/admin/users', '/admin/questions', '/admin/reports'] }),
}

export function isMenuActive(href: string, pathname: string): boolean {
  if (href === '/dashboard') return pathname === '/dashboard'
  return [href, ...(ALSO[href] ?? [])].some(p => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))
}
