// Run: cd web && npm test (node --test; Node reads TypeScript itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { windowFrom, fmtLeft, fmtDelay, inHours, triggerFits, pickRules, normaliseRule, linksIn, replyText, type AutoRule } from './rules.ts'

const H = 3600_000
const rule = (o: Partial<AutoRule>): AutoRule => normaliseRule({ id: o.id ?? 'r', enabled: true, response_text: 'Hi!', ...o })

test('the 24-hour window opens with the last inbound message and closes 24 hours later', () => {
  const now = Date.parse('2026-12-11T20:00:00Z')
  const w = windowFrom('2026-12-11T02:48:00Z', now)
  assert.equal(w.open, true)
  assert.equal(fmtLeft(w.msLeft), '6h 48m')
  assert.equal(windowFrom('2026-12-10T19:59:00Z', now).open, false)
  assert.equal(windowFrom(null, now).open, false)
})

test('delays read as words', () => {
  assert.equal(fmtDelay(0), 'no delay')
  assert.equal(fmtDelay(120), '2 minutes')
  assert.equal(fmtDelay(3600), '1 hour')
  assert.equal(fmtDelay(45), '45 seconds')
})

test('opening hours use the rule’s time zone, and overnight hours run past midnight', () => {
  const hours = { tz: 'America/Costa_Rica', days: [1, 2, 3, 4, 5], open: '09:00', close: '17:00' }
  // Friday 11 Dec 2026, 15:00 UTC = 09:00 in Costa Rica (UTC-6)
  assert.equal(inHours(hours, new Date('2026-12-11T15:00:00Z')), true)
  assert.equal(inHours(hours, new Date('2026-12-11T14:59:00Z')), false)
  // Saturday
  assert.equal(inHours(hours, new Date('2026-12-12T18:00:00Z')), false)
  const night = { tz: 'UTC', days: [5], open: '22:00', close: '02:00' }
  assert.equal(inHours(night, new Date('2026-12-11T23:00:00Z')), true) // Friday 23:00
  assert.equal(inHours(night, new Date('2026-12-12T01:00:00Z')), true) // Saturday 01:00, from Friday
  assert.equal(inHours(night, new Date('2026-12-12T03:00:00Z')), false)
})

test('keyword triggers ignore case and accept commas or lines', () => {
  const r = rule({ trigger: 'keywords', keywords: ['Price', ' stay '] })
  assert.equal(triggerFits(r, { body: 'What is the PRICE?', at: new Date(), isFirst: false }).fits, true)
  assert.equal(triggerFits(r, { body: 'hello', at: new Date(), isFirst: false }).fits, false)
  assert.deepEqual(normaliseRule({ keywords: 'a, B\nc' as unknown as string[] }).keywords, ['a', 'b', 'c'])
})

test('rules reply in order, respect cooldowns and stop after the first that stops', () => {
  const now = Date.parse('2026-12-11T20:00:00Z')
  const welcome = rule({ id: 'w', position: 0, trigger: 'first_message', stop_after: true })
  const price = rule({ id: 'p', position: 1, trigger: 'keywords', keywords: ['price'], stop_after: false })
  const off = rule({ id: 'o', position: 2, trigger: 'any_message', enabled: false })
  const any = rule({ id: 'a', position: 3, trigger: 'any_message', cooldown_hours: 24 })
  const first = { body: 'price?', at: new Date(now), isFirst: true }
  assert.deepEqual(pickRules([any, off, price, welcome], first, () => null, now).picks.map(p => p.rule.id), ['w'])
  const later = { body: 'price?', at: new Date(now), isFirst: false }
  assert.deepEqual(pickRules([any, off, price, welcome], later, () => null, now).picks.map(p => p.rule.id), ['p', 'a'])
  const recent = (id: string) => (id === 'a' ? now - 2 * H : null)
  const r = pickRules([any, price], later, recent, now)
  assert.deepEqual(r.picks.map(p => p.rule.id), ['p'])
  assert.match(r.skipped[0].why, /last 24h/)
})

test('a rule with nothing to send never replies', () => {
  const r = pickRules([rule({ response_text: '  ' })], { body: 'x', at: new Date(), isFirst: true }, () => null)
  assert.equal(r.picks.length, 0)
  assert.equal(r.skipped[0].why, 'the reply is empty')
})

test('links and template replies read back', () => {
  assert.deepEqual(linksIn('Book at https://protopia.cr/stay and https://protopia.cr/stay.'), ['https://protopia.cr/stay'])
  assert.equal(replyText(rule({ response_kind: 'template', template_name: 'welcome', template_language: 'en', template_params: ['Ana'] })),
    'Template “welcome” (en) with “Ana”')
})

test('test mode: only test numbers while it is on, everyone when it is off, nobody without settings', async () => {
  const { inTestScope, normaliseTestSettings, phoneDigits, SAFE_TEST_SETTINGS } = await import('./rules.ts')
  assert.equal(phoneDigits('+506 8888-7777'), '50688887777')
  assert.equal(phoneDigits('0044 7700 900123'), '447700900123')
  assert.equal(phoneDigits('12'), '')
  const s = normaliseTestSettings({ test_mode: true, test_numbers: [{ phone: '+506 8888 7777', label: ' Roux ' }, '50688887777', 'junk'] })
  assert.deepEqual(s.test_numbers, [{ phone: '50688887777', label: 'Roux' }])
  assert.equal(inTestScope(s, '50688887777'), true)
  assert.equal(inTestScope(s, '+506-8888-7777'), true)
  assert.equal(inTestScope(s, '50611112222'), false)
  assert.equal(inTestScope({ ...s, test_mode: false }, '50611112222'), true)
  assert.equal(inTestScope(SAFE_TEST_SETTINGS, '50688887777'), false)
  assert.equal(normaliseTestSettings(null).test_mode, true)
  assert.equal(normaliseTestSettings({ test_numbers: [] }).test_mode, true)
})
