/**
 * Automatic WhatsApp replies: the rules and WhatsApp's 24-hour window, as plain functions (no database, no network), so
 * the page's Test button, the send route and the rules runner (POST /api/whatsapp/rules/run) decide the same way.
 * Tests: rules.test.ts.
 */

export type Trigger = 'first_message' | 'any_message' | 'keywords' | 'outside_hours'
export type ResponseKind = 'text' | 'template'

/** Opening hours: a time zone, the days (1 = Monday … 7 = Sunday), and "HH:MM" open and close times */
export interface Hours { tz: string; days: number[]; open: string; close: string }

export interface AutoRule {
  id: string
  name: string
  enabled: boolean
  position: number
  trigger: Trigger
  keywords: string[]
  hours: Hours
  response_kind: ResponseKind
  response_text: string
  template_name: string | null
  template_language: string | null
  template_params: string[]
  delay_seconds: number
  cooldown_hours: number
  stop_after: boolean
}

export const DEFAULT_HOURS: Hours = { tz: 'America/Costa_Rica', days: [1, 2, 3, 4, 5], open: '09:00', close: '17:00' }

export const TRIGGER_LABEL: Record<Trigger, string> = {
  first_message: 'Someone messages for the first time',
  any_message: 'Any message arrives',
  keywords: 'The message contains a keyword',
  outside_hours: 'A message arrives outside opening hours',
}

/** WhatsApp's customer service window: free-form messages only within 24 hours of the person's last message */
export const WINDOW_MS = 24 * 60 * 60 * 1000

export interface Window { open: boolean; closesAt: number | null; msLeft: number }

export function windowFrom(lastInboundAt: string | number | null | undefined, now = Date.now()): Window {
  const t = typeof lastInboundAt === 'number' ? lastInboundAt : lastInboundAt ? Date.parse(lastInboundAt) : NaN
  if (Number.isNaN(t)) return { open: false, closesAt: null, msLeft: 0 }
  const closesAt = t + WINDOW_MS
  return { open: closesAt > now, closesAt, msLeft: Math.max(0, closesAt - now) }
}

/** "17h 12m", "45m", "under a minute" */
export function fmtLeft(ms: number): string {
  const mins = Math.floor(ms / 60000)
  if (mins < 1) return 'under a minute'
  const h = Math.floor(mins / 60), m = mins % 60
  return h ? `${h}h ${m}m` : `${m}m`
}

/** "2 minutes", "30 seconds", "1 hour", "no delay" */
export function fmtDelay(seconds: number): string {
  if (!seconds) return 'no delay'
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  if (seconds % 3600 === 0) return unit(seconds / 3600, 'hour')
  if (seconds % 60 === 0) return unit(seconds / 60, 'minute')
  return unit(seconds, 'second')
}

/** The weekday (1 = Monday … 7 = Sunday) and minutes since midnight at `at` in time zone `tz` */
export function localTime(at: Date, tz: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(at)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1
  return { day, minutes: Number(get('hour')) * 60 + Number(get('minute')) }
}

const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return (h || 0) * 60 + (m || 0) }

/** Whether `at` is within the opening hours (a close time before the open time runs past midnight) */
export function inHours(h: Hours, at: Date): boolean {
  let local: { day: number; minutes: number }
  try { local = localTime(at, h.tz || DEFAULT_HOURS.tz) } catch { local = localTime(at, DEFAULT_HOURS.tz) }
  const open = toMinutes(h.open), close = toMinutes(h.close)
  if (open === close) return h.days.includes(local.day)
  if (open < close) return h.days.includes(local.day) && local.minutes >= open && local.minutes < close
  // Overnight: open tonight, or still open from yesterday
  const yesterday = local.day === 1 ? 7 : local.day - 1
  return (h.days.includes(local.day) && local.minutes >= open) || (h.days.includes(yesterday) && local.minutes < close)
}

/** The keywords a rule lists, one per comma or line, trimmed, lower case */
export const keywordList = (k: string[] | string): string[] =>
  (Array.isArray(k) ? k : k.split(/[,\n]/)).map(s => s.trim().toLowerCase()).filter(Boolean)

export interface Incoming { body: string | null; at: string | Date; isFirst: boolean }

/** Whether a rule's trigger fits a message (on or off doesn't matter here: Test uses it for rules that are off) */
export function triggerFits(rule: Pick<AutoRule, 'trigger' | 'keywords' | 'hours'>, msg: Incoming): { fits: boolean; why: string } {
  switch (rule.trigger) {
    case 'first_message':
      return msg.isFirst ? { fits: true, why: 'first message from this number' } : { fits: false, why: 'this number has messaged before' }
    case 'any_message':
      return { fits: true, why: 'any message' }
    case 'keywords': {
      const text = (msg.body ?? '').toLowerCase()
      const hit = keywordList(rule.keywords).find(k => text.includes(k))
      return hit ? { fits: true, why: `contains “${hit}”` } : { fits: false, why: 'none of the keywords are in the message' }
    }
    case 'outside_hours': {
      const open = inHours(rule.hours, new Date(msg.at))
      return open ? { fits: false, why: 'sent during opening hours' } : { fits: true, why: 'sent outside opening hours' }
    }
  }
}

export interface RulePick { rule: AutoRule; why: string }

/**
 * The rules that reply to a message, in order: on, trigger fits, not within the rule's cooldown for this number
 * (`lastReplyAt` = when that rule last replied to that number), stopping after the first rule with "stop_after".
 * `skipped` says why each other rule that's on didn't reply.
 */
export function pickRules(rules: AutoRule[], msg: Incoming, lastReplyAt: (ruleId: string) => number | null, now = Date.now()):
  { picks: RulePick[]; skipped: { rule: AutoRule; why: string }[] } {
  const picks: RulePick[] = []
  const skipped: { rule: AutoRule; why: string }[] = []
  let stopped = false
  for (const rule of [...rules].sort((a, b) => a.position - b.position)) {
    if (!rule.enabled) continue
    if (stopped) { skipped.push({ rule, why: 'an earlier rule already replied' }); continue }
    const t = triggerFits(rule, msg)
    if (!t.fits) { skipped.push({ rule, why: t.why }); continue }
    const last = lastReplyAt(rule.id)
    if (last !== null && rule.cooldown_hours > 0 && now - last < rule.cooldown_hours * 3600_000) {
      skipped.push({ rule, why: `already replied to this number in the last ${rule.cooldown_hours}h` }); continue
    }
    const problem = ruleProblem(rule)
    if (problem) { skipped.push({ rule, why: problem }); continue }
    picks.push({ rule, why: t.why })
    if (rule.stop_after) stopped = true
  }
  return { picks, skipped }
}

/** What's missing for a rule to be able to send, or '' */
export function ruleProblem(rule: AutoRule): string {
  if (rule.response_kind === 'text' && !rule.response_text.trim()) return 'the reply is empty'
  if (rule.response_kind === 'template' && !rule.template_name) return 'no template chosen'
  if (rule.trigger === 'keywords' && !keywordList(rule.keywords).length) return 'no keywords'
  if (rule.trigger === 'outside_hours' && !rule.hours.days.length) return 'no opening days'
  return ''
}

/** What a rule sends, in words */
export function replyText(rule: AutoRule): string {
  if (rule.response_kind === 'text') return rule.response_text
  const values = rule.template_params.filter(Boolean)
  return `Template “${rule.template_name ?? '?'}”${rule.template_language ? ` (${rule.template_language})` : ''}${values.length ? ` with ${values.map(v => `“${v}”`).join(', ')}` : ''}`
}

/** Links in a reply, so the editor can list them */
export const linksIn = (text: string): string[] =>
  [...new Set((text.match(/https?:\/\/[^\s<>"]+/g) ?? []).map(l => l.replace(/[.,;:!?)\]]+$/, '')))]

/** A rule from a database row or a form, with every field the right type */
export function normaliseRule(r: Partial<AutoRule> & { id?: string }): AutoRule {
  const hours = (r.hours ?? DEFAULT_HOURS) as Hours
  return {
    id: r.id ?? '',
    name: (r.name ?? '').trim() || 'New rule',
    enabled: !!r.enabled,
    position: Number.isFinite(r.position) ? Number(r.position) : 0,
    trigger: (['first_message', 'any_message', 'keywords', 'outside_hours'] as const).includes(r.trigger as Trigger) ? r.trigger as Trigger : 'first_message',
    keywords: keywordList(r.keywords ?? []),
    hours: {
      tz: typeof hours.tz === 'string' && hours.tz ? hours.tz : DEFAULT_HOURS.tz,
      days: Array.isArray(hours.days) ? hours.days.map(Number).filter(d => d >= 1 && d <= 7) : DEFAULT_HOURS.days,
      open: /^\d{2}:\d{2}$/.test(hours.open ?? '') ? hours.open : DEFAULT_HOURS.open,
      close: /^\d{2}:\d{2}$/.test(hours.close ?? '') ? hours.close : DEFAULT_HOURS.close,
    },
    response_kind: r.response_kind === 'template' ? 'template' : 'text',
    response_text: String(r.response_text ?? ''),
    template_name: r.template_name || null,
    template_language: r.template_language || null,
    template_params: Array.isArray(r.template_params) ? r.template_params.map(String) : [],
    delay_seconds: Math.min(86400, Math.max(0, Math.round(Number(r.delay_seconds) || 0))),
    cooldown_hours: Math.min(8760, Math.max(0, Math.round(Number(r.cooldown_hours ?? 24) || 0))),
    stop_after: r.stop_after !== false,
  }
}

/** A template's body with {{1}}, {{2}}… (or named {{x}}) filled in, in order; missing values stay as they are */
export function fillTemplate(body: string, params: string[]): string {
  const names = [...new Set(body.match(/\{\{\s*\w+\s*\}\}/g) ?? [])]
  return names.reduce((text, name, i) => (params[i] ? text.split(name).join(params[i]) : text), body)
}

/* ── Test mode ─────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface TestNumber { phone: string; label: string }
export interface TestSettings { test_mode: boolean; test_numbers: TestNumber[] }

/** Until the settings exist: test mode on, nobody in it, so no automation sends anything */
export const SAFE_TEST_SETTINGS: TestSettings = { test_mode: true, test_numbers: [] }

/** A phone number as digits with country code ("+506 8888-7777" → "50688887777"); '' if it can't be one */
export function phoneDigits(phone: string): string {
  const d = String(phone ?? '').replace(/^\s*00/, '').replace(/\D/g, '')
  return d.length >= 7 && d.length <= 15 ? d : ''
}

/** "+50688887777" */
export const fmtPhone = (phone: string) => `+${phoneDigits(phone) || phone}`

/** Whether automations may act for this number: always when test mode is off, else only for a test number */
export function inTestScope(s: TestSettings, phone: string): boolean {
  if (!s.test_mode) return true
  const d = phoneDigits(phone)
  return !!d && s.test_numbers.some(n => phoneDigits(n.phone) === d)
}

/** Settings as stored, cleaned: numbers as digits, no duplicates, labels trimmed */
export function normaliseTestSettings(raw: Partial<{ test_mode: unknown; test_numbers: unknown }> | null | undefined): TestSettings {
  if (!raw) return SAFE_TEST_SETTINGS
  const seen = new Set<string>()
  const numbers: TestNumber[] = []
  for (const n of Array.isArray(raw.test_numbers) ? raw.test_numbers : []) {
    const phone = phoneDigits(typeof n === 'string' ? n : (n as TestNumber)?.phone ?? '')
    if (!phone || seen.has(phone)) continue
    seen.add(phone)
    numbers.push({ phone, label: typeof n === 'string' ? '' : String((n as TestNumber)?.label ?? '').trim().slice(0, 60) })
  }
  return { test_mode: raw.test_mode !== false, test_numbers: numbers.slice(0, 100) }
}
