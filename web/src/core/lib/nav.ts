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
  | 'sprout' | 'clock' | 'brain' | 'mic' | 'help' | 'cart' | 'flag' | 'info' | 'moon' | 'image' | 'lights' | 'coins'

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
 * The Inbox (was Admin › WhatsApp, Roux 21 Dec 2026): WhatsApp, email and portal booking requests in one list, live
 * (module 'whatsapp'; email shows when the server has "inbox.email"; the page lets in admins only)
 */
const WHATSAPP_ITEM: MenuItem[] = moduleOn('whatsapp')
  ? [{ key: 'inbox', name: 'Inbox', href: '/admin/inbox', icon: 'inbox', admin: true }]
  : []

/**
 * The menu in four parts, named by what you came to do (Roux, 28 Dec 2026: "it's very complex right now. We need to
 * streamline it whilst keeping all of that complexity active … and at the forefront"). It replaces Admin / You / Community /
 * Working together, which said who a page was for: 20 pages in one column, Operations below the edge of a laptop screen.
 * The pages someone opens every day stand above the parts (dailyKeys); each part opens and folds (MenuV4).
 * Each item has its own icon: in the slim menu the icon is all you see.
 */
export function menuGroups(communityName: string): MenuGroup[] {
  return [
    { label: 'Daily life', line: 'What happens here each day', items: [
      // Each person's own day: their turns, tasks and circles' tasks (Roux, 25 Dec 2026; "Dashboard" until then, decision #83)
      { key: 'dashboard', name: 'Today', href: '/dashboard', icon: 'home' },
      // The community chat (module 'chat', Roux and Alban 22 Dec); the page says how to get in when someone isn't yet
      ...(moduleOn('chat') ? [{ key: 'chat', name: 'Chat', href: '/chat', icon: 'chat' as const }] : []),
      // Schedule (module 'schedule'): who cooks, cleans and holds which role each day, this week and the weeks ahead
      ...(moduleOn('schedule') ? [{ key: 'schedule', name: 'Schedule', href: '/schedule', icon: 'clock' as const }] : []),
      { key: 'calendar', name: 'Calendar', href: '/calendar', icon: 'calendar' },
      // Laundry (module 'laundry'): ask for laundry and see what you owe; admins see every room's ledger
      ...(moduleOn('laundry') ? [{ key: 'laundry', name: 'Laundry', href: '/laundry', icon: 'drop' as const }] : []),
      // Shopping (module 'shopping'): anyone adds what's needed; the team sees delivery days and costs too
      ...(moduleOn('shopping') ? [{ key: 'shopping', name: 'Shopping', href: '/shopping', icon: 'cart' as const }] : []),
    ] },
    { label: 'Work', line: 'How we plan, agree and decide', items: [
      // The order of events (Roux, 24 Dec 2026: "make it a primary page on the platform"): what we do now, next, and what it unlocks. Team only
      { key: 'order', name: 'Order of events', href: '/order', icon: 'flag', admin: true },
      // The main numbers as green, amber and red, by part and by circle (Roux, 29 Dec 2026). Team only
      { key: 'lights', name: 'Traffic lights', href: '/lights', icon: 'lights', admin: true },
      // Who comes and leaves, where they came from and which link brought them (modules/growth; Roux, 31 Dec 2026). Team only
      { key: 'growth', name: 'Growth', href: '/growth', icon: 'sprout', admin: true },
      // What comes in and goes out each month, and the months ahead (modules/money; Roux, 1 Jan 2027). Admins only (MenuV4)
      { key: 'money', name: 'Money', href: '/money', icon: 'coins', admin: true },
      { key: 'operations', name: 'Operations', href: '/operations', icon: 'board' },
      ...(moduleOn('meetings') ? [{ key: 'meetings', name: 'Meetings', href: '/meetings', icon: 'mic' as const, joiningUp: true }] : []),
      // Posters, photos, clips and logos in folders (modules/marketing; Roux, 29 Dec 2026)
      { key: 'marketing', name: 'Marketing assets', href: '/marketing', icon: 'image', joiningUp: true },
      { key: 'governance', name: 'Governance', href: '/governance', icon: 'scale' },
      // The living brain (Roux, 22 Dec 2026): what the portal noticed, what it learned and the numbers behind the order of events. Team only
      { key: 'brain', name: 'Living brain', href: '/brain', icon: 'brain', admin: true },
    ] },
    { label: 'People and stays', line: 'Who is here and who is coming', items: [
      // The Inbox (Roux, 21 Dec 2026: "one of the most important things, especially if you're an admin"): above the parts for admins
      ...WHATSAPP_ITEM,
      // Bookings: the calendar, rooms, tools and spaces. With Stays the page lets in admins and the hospitality lead
      { key: 'bookings', name: 'Bookings', href: '/admin/bookings', icon: STAYS_ON ? 'bed' : 'box', admin: true },
      // One place for people: the community for everyone, and for the team the working view, requests and roles as tabs
      { key: 'people', name: 'People', href: '/people', icon: 'users' },
      { key: 'circles', name: 'Circles', href: '/circles', icon: 'circles' },
      // What the portal doesn't know yet (modules/gaps; Roux, 23 Dec 2026), for admins and the hospitality lead
      ...(STAYS_ON ? [{ key: 'gaps', name: 'Data gaps', href: '/data-gaps', icon: 'help' as const, admin: true }] : []),
      // Only while one waits, with joining at once or Stays (MenuV4)
      { key: 'applications', name: 'Applications', href: '/admin/applications', icon: 'sprout', admin: true },
      // Circle leads may look; only admins change it (the page decides). With Stays it's People › Roles
      ...(STAYS_ON ? [] : [{ key: 'permissions', name: 'Permissions', href: '/admin/permissions', icon: 'shield' as const, admin: true }]),
    ] },
    { label: 'The place', line: 'Who we are and what’s here', items: [
      // The info sheet (Roux, 28 Dec 2026: "one of the bottom menu items needs to literally be like an info sheet"): emergencies, role
      // cards, what to do when, and the most used links. Its words are Playbook pages, so it needs the module
      ...(moduleOn('playbook') ? [{ key: 'info', name: 'Info', href: '/info', icon: 'info' as const }] : []),
      // The Playbook (module 'playbook'): each person sees the pages meant for them, visitors the public ones
      ...(moduleOn('playbook') ? [{ key: 'playbook', name: 'Playbook', href: '/playbook', icon: 'list' as const }] : []),
      { key: 'about', name: `About ${communityName}`, href: '/about', icon: 'book' },
      // The space (v4.102.0): Amenities & tools and the Map behind one item; both pages switch between the two.
      // Readable by explorers; only booking waits (O5)
      { key: 'space', name: 'The space', href: '/amenities', icon: 'pin' },
      // Someone who has joined and has no stay: a line here instead of the green button on every page (MenuV4)
      ...(STAYS_ON ? [{ key: 'stay', name: 'Stay with us', href: '/book', icon: 'moon' as const }] : []),
    ] },
  ]
}

/**
 * The pages that stand above the parts on a computer, by what someone does here: the phone's tabs (tabKeys), and what a
 * wider screen has room for. Data gaps is one of them for whoever fills them in (29 Dec 2026).
 * An item the person can't see is left out by the menu.
 */
export function dailyKeys(role: string, signedIn = true): string[] {
  if (!signedIn || !isJoiningOrAbove(role)) return tabKeys(role, signedIn)
  return isAdmin(role) ? ['dashboard', 'order', 'lights', 'gaps', 'inbox', 'chat', 'operations', 'info']
    : isCircleAdmin(role) ? ['dashboard', 'order', 'lights', 'gaps', 'operations', 'schedule', 'chat', 'info']
    : role === 'project_lead' ? ['dashboard', 'operations', 'schedule', 'chat', 'info']
    : ['dashboard', 'schedule', 'chat', 'calendar', 'info']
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
    ? { '/people': ['/handover', '/members', '/u/', '/admin/accounts', '/admin/people', '/admin/permissions', '/admin/users', '/admin/questions', '/admin/reports', '/admin/stays'], '/admin/bookings': ['/admin/places'] }
    : { '/people': ['/handover', '/members', '/u/'], '/admin/permissions': ['/admin/users', '/admin/questions', '/admin/reports'] }),
}

export function isMenuActive(href: string, pathname: string): boolean {
  if (href === '/dashboard') return pathname === '/dashboard'
  // A role card is a Playbook page people open from Info
  if (pathname.startsWith('/playbook/role-')) return href === '/info'
  return [href, ...(ALSO[href] ?? [])].some(p => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))
}
