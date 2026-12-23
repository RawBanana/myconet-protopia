/**
 * Optional modules and features a community turns on in instance/config.jsonc
 * ("modules": ["meetings", "points"]). The build passes the list as NEXT_PUBLIC_MODULES.
 * - meetings: a module that's off has no sidebar entry, and its pages and API routes answer 404.
 * - points: points are always recorded in `points_log`; with this off, no screen mentions them.
 * - whatsapp: Admin › WhatsApp, the messages the community's WhatsApp Business number receives
 *   (`whatsapp_messages`, filled by the main website's webhook). Off: no menu item, the page and its API answer 404.
 * - laundry: the Laundry tab (/laundry): ask for laundry, and the ledger of what each room owes and paid
 *   (`laundry_requests`). With whatsapp on too, the number reads laundry requests and the laundry person's weights.
 * - schedule: the Schedule tab (/schedule): the weekly schedule of meals, crews and roles, filled from who is on site
 *   (`schedule_duties`, `schedule_slots`; instance/migrations/20270210900000_protopia_weekly_schedule.sql).
 * - playbook: the Playbook (/playbook), how the place works for visitors, residents and the team (`playbook_pages`).
 * - chat: the community chat (/chat): topics, live messages, notifications (`chat_topics`, `chat_messages`).
 * - shopping: the Shopping tab (/shopping): the shared list, delivery days, and what everything costs (`supply_items`…).
 */
export type OptionalModule = 'meetings' | 'points' | 'whatsapp' | 'laundry' | 'schedule' | 'playbook' | 'chat' | 'shopping'

const ON = new Set((process.env.NEXT_PUBLIC_MODULES ?? '').split(',').map(s => s.trim()).filter(Boolean))

export const moduleOn = (m: OptionalModule): boolean => ON.has(m)
