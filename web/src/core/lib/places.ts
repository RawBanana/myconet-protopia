import type { OptionalModule } from './modules'

/**
 * Every page inside a page, and the things people do most, so search finds them by name or by the word someone would use
 * (Roux, 28 Dec 2026: "we need to be able to do everything. It just has to be clean and concise"). The menu stays short;
 * nothing is more than a few letters away. The menu's own pages come from core/lib/nav.ts, with extra words here (WORDS).
 */

/** Who the page opens for: everyone signed in, circle leads and admins, or admins only (the pages still decide themselves) */
export type PlaceWho = 'all' | 'team' | 'admin'

export interface Place {
  name: string
  href: string
  /** Where it lives, shown beside it */
  under: string
  /** Other words someone may type */
  words?: string
  who: PlaceWho
  /** Needs this module (core/lib/modules.ts) */
  module?: OptionalModule
  /** Something to do, not a page to read: offered as soon as the search is opened */
  act?: boolean
}

export const PLACES: Place[] = [
  { name: 'New task', href: '/operations/new', under: 'Operations', words: 'add todo project', who: 'all', act: true },
  { name: 'Add someone who is coming', href: '/admin/stays/new', under: 'Bookings', words: 'new stay lead guest booking arrival', who: 'admin', act: true },
  { name: 'Add a meeting', href: '/meetings/upload', under: 'Meetings', words: 'recording transcript upload notes', who: 'team', module: 'meetings', act: true },
  { name: 'Decide together', href: '/order/session', under: 'Order of events', words: 'priorities vote session core team', who: 'team', act: true },
  { name: 'Try out a scenario', href: '/order/scenarios', under: 'Order of events', words: 'what if plan simulate who does what', who: 'team' },
  { name: 'Edit your profile', href: '/profile/edit', under: 'You', words: 'photo diet allergies food skills name', who: 'all', act: true },

  { name: 'Arriving and leaving', href: '/admin/bookings?view=arrivals', under: 'Bookings', words: 'arrivals departures check in check out', who: 'admin' },
  { name: 'Work-trade', href: '/admin/bookings?view=work-trade', under: 'Bookings', words: 'volunteer hours contributions', who: 'admin' },
  { name: 'Rooms and beds', href: '/admin/bookings/rooms', under: 'Bookings', words: 'dorm cabin price accommodation', who: 'admin' },
  { name: 'Tools and spaces', href: '/admin/bookings/tools', under: 'Bookings', words: 'amenities items', who: 'team' },
  { name: 'Camping', href: '/admin/bookings/camping', under: 'Bookings', words: 'tent campsite', who: 'admin' },
  { name: 'Leads', href: '/people/leads', under: 'People', words: 'new contacts prospects enquiries crm timeline newsletter website forms', who: 'admin' },
  { name: 'Requests and payments', href: '/admin/people', under: 'People', words: 'stay requests money deposit paid leads', who: 'admin' },
  { name: 'Guest checklist', href: '/people/checklist', under: 'People', words: 'steps welcome arrival hosting onboarding tour', who: 'admin' },
  { name: 'Roles and permissions', href: '/admin/people/roles', under: 'People', words: 'admin access rights', who: 'admin' },
  { name: 'Community', href: '/members', under: 'People', words: 'members directory profiles', who: 'all' },
  { name: 'Hand things over', href: '/handover', under: 'People', words: 'handover left leaving tasks welcome', who: 'team' },
  { name: 'Accounts and logins', href: '/admin/accounts', under: 'People', words: 'password credentials login mfa 2fa bitwarden handover website domain social', who: 'admin' },
  { name: 'Core team', href: '/circles/core-team', under: 'Circles', words: 'roles lead backup', who: 'team' },
  { name: 'The regular week', href: '/calendar/regular', under: 'Calendar', words: 'every week routine rhythm meals', who: 'all' },
  { name: 'The year', href: '/calendar/year', under: 'Calendar', words: '2027 plan dates residency retreat', who: 'team' },
  { name: 'Coming up', href: '/coming-up', under: 'Calendar', words: 'events next', who: 'all' },
  { name: 'Ask the assistant', href: '/chat?ask', under: 'Chat', words: 'ai question answers help private chat', who: 'all', module: 'chat', act: true },
  { name: 'Bulk list', href: '/shopping?view=bulk', under: 'Shopping', words: 'dry goods stock count pantry storage', who: 'all', module: 'shopping' },
  { name: 'Driver prices', href: '/shopping?view=driver', under: 'Shopping', words: 'taxi trips rides airport bus pick up errands fetch cost how much transport car', who: 'all', module: 'shopping' },
  { name: 'Tracked links', href: '/growth#grw-links', under: 'Growth', words: 'utm campaign marketing tracking clicks source statistics', who: 'team' },
  { name: 'Posting plan', href: '/marketing/plan', under: 'Marketing assets', words: 'social media instagram tiktok schedule posts calendar content postiz', who: 'all' },
  { name: 'Projects', href: '/operations?tab=projects', under: 'Operations', words: 'initiatives', who: 'all' },
  { name: 'Updates', href: '/operations?tab=updates', under: 'Operations', words: 'news activity', who: 'all' },
  { name: 'AI assistant', href: '/admin/whatsapp/ai', under: 'Inbox', words: 'whatsapp questions answers automatic replies bot', who: 'admin', module: 'whatsapp' },
  { name: 'Team check-ins', href: '/admin/whatsapp/team', under: 'Inbox', words: 'whatsapp daily messages', who: 'admin', module: 'whatsapp' },
  { name: 'Map', href: '/map', under: 'The space', words: 'land trails finds where gps', who: 'all' },
  { name: 'Achievements', href: '/achievements', under: 'You', words: 'badges', who: 'all' },
  { name: 'Join', href: '/join', under: 'You', words: 'sign up member', who: 'all' },
]

/** Other words for the menu's own pages, by their key in core/lib/nav.ts */
export const WORDS: Record<string, string> = {
  dashboard: 'home dashboard my tasks', inbox: 'whatsapp email instagram messages', bookings: 'stays rooms beds guests calendar', gaps: 'missing questions unknown',
  money: 'finance finances income expenses costs revenue profit budget cash flow payments target month colones dollars',
  lights: 'kpi kpis dashboard numbers targets red amber green status measures', order: 'priorities next now plan steps', chat: 'community messages gif ai assistant', laundry: 'wash clothes bags', shopping: 'food groceries deliveries costs buy', schedule: 'rota cooking cleaning kitchen duties who cooks',
  info: 'emergency wifi rules role cards help', playbook: 'guide how to handbook docs', people: 'members who guests volunteers contacts', calendar: 'events what is on', circles: 'teams groups leads',
  marketing: 'posters photos videos logos brand social media instagram captions flyers images files', space: 'amenities tools rooms places map', brain: 'suggestions numbers ideas learned', operations: 'tasks board kanban projects', meetings: 'notes recordings', governance: 'votes proposals decisions', about: 'values story blueprint', stay: 'book room bed accommodation',
}

export function mayOpen(who: PlaceWho, role: { team: boolean; admin: boolean }): boolean {
  return who === 'all' || (who === 'team' ? role.team || role.admin : role.admin)
}

/** Small letters without accents, so "lavanderia" finds "Lavandería" */
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

/**
 * How well a page fits what was typed: 3 its name starts with it, 2 a word in its name does, 1 one of its other words does,
 * 0 not at all. Every word typed has to fit somewhere, so "kitchen rota" doesn't find every kitchen.
 */
export function fits(name: string, words: string, typed: string): number {
  const t = plain(typed.trim())
  if (!t) return 0
  const n = plain(name)
  if (n.startsWith(t)) return 3
  const own = n.split(/[\s-]+/), more = plain(words).split(/\s+/)
  let score = 2
  for (const w of t.split(/\s+/)) {
    if (own.some(x => x.startsWith(w))) continue
    if (more.some(x => x.startsWith(w))) score = 1
    else return 0
  }
  return score
}
