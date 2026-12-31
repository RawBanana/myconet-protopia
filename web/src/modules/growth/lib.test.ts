// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, groupLeads, isRobot, leadsPerWeek, linkRows, mondayOf, originLabel, pageIn, perMinute, project, readGrowth, startOf, taggedUrl, withLink, type Arrival, type Growth, type LeadRow } from './lib.ts'

// A Thursday
const today = '2027-03-11', now = '2027-03-08'
const weeks = (here: number) => Array.from({ length: 13 }, (_, i) => ({ week: addDays(now, 7 * i), came: 0, went: 0, here }))
const each = (ahead: (number | null)[]): Arrival[] => Array.from({ length: 8 }, (_, i) => addDays(now, -7 * (i + 1))).flatMap(week => ahead.map(a => ({ week, ahead: a })))
const G = { today, since: '2026-12-01', weeks: weeks(10), arrivals: each([3, 40]), nights: 21 }

test('weeks start on Monday', () => {
  assert.deepEqual(['2027-03-08', '2027-03-11', '2027-03-14'].map(mondayOf), [now, now, now])
  assert.equal(startOf(today, 4), '2027-02-15')
})

test('a projection is what is booked plus those who usually book at shorter notice, for as long as they stay', () => {
  const p = project(G)
  assert.ok('ok' in p)
  // This week: 4 days left and nobody books on the day. From next week one a week (3 days ahead), staying 3 weeks; from about 6 weeks ahead the second one too
  assert.deepEqual(p.ok.weeks.map(w => w.here), [10, 11, 12, 13, 13, 13, 14, 15, 16, 16, 16, 16, 16])
  assert.deepEqual(p.ok.basis, { weeks: 8, arrivals: 16, unknown: 0, perWeek: 2, nights: 21 })
})

test('with too little to go on there is no projection, and it says why', () => {
  assert.deepEqual(project({ ...G, since: '2027-02-20' }), { why: 'weeks' })
  assert.deepEqual(project({ ...G, since: null }), { why: 'weeks' })
  assert.deepEqual(project({ ...G, nights: null }), { why: 'arrivals' })
  // Written down after they came, or no date at all: that says nothing about notice
  assert.deepEqual(project({ ...G, arrivals: each([-2, null]) }), { why: 'arrivals' })
  const p = project({ ...G, arrivals: each([3, null]) })
  assert.equal('ok' in p && p.ok.basis.unknown, 8)
})

const row = (p: Partial<LeadRow>): LeadRow => ({ week: now, origin: 'unknown', way: 'whatsapp', code: '', n: 1, asked: 0, booked: 0, came: 0, ...p })
const link = (code: string) => ({ code, name: code, target: 'https://x.test/', source: 'instagram', medium: 'social', campaign: null, is_off: false, created_at: today, post_at: null, post_state: null, channel_name: null })

test('contacts add up by where they came from, and not known comes last', () => {
  const g = groupLeads([row({ n: 9 }), row({ origin: 'google', n: 2 }), row({ origin: 'instagram', n: 3, asked: 2, booked: 1 }), row({ origin: 'google', way: 'email' })], 'origin')
  assert.deepEqual(g.map(x => [x.key, x.n]), [['google', 3], ['instagram', 3], ['unknown', 9]])
  assert.deepEqual(['partner', 'unknown', 'tripadvisor'].map(originLabel), ['A partner', 'Not known', 'Tripadvisor'])
})

test('each link has what came of it in the time chosen, and empty weeks stay on the chart', () => {
  const g = { today, leads: [row({ code: 'aaaaa2', n: 2, booked: 1 }), row({ code: 'aaaaa2', week: '2027-01-04', n: 5 }), row({ code: 'bbbbb2', n: 4 })], links: [link('bbbbb2'), link('aaaaa2'), { ...link('ccccc2'), post_state: 'cancelled' }],
    hits: [{ week: now, kind: 'open', code: 'aaaaa2', source: 'instagram', n: 7 }, { week: now, kind: 'visit', code: '', source: 'google', n: 3 }] } as unknown as Growth
  assert.deepEqual(linkRows(g, startOf(today, 4)).map(l => [l.code, l.n, l.booked, l.opened, l.visits]), [['aaaaa2', 2, 1, 7, 0], ['bbbbb2', 4, 0, 0, 0]])
  assert.deepEqual(leadsPerWeek(g, 4).map(w => w.n), [0, 0, 0, 6])
})

test('a link carries its tags, and on WhatsApp its code in the message', () => {
  const t = { code: 'k7m2pq', target: 'https://x.test/camping?lang=es#price', source: 'instagram', medium: 'social', campaign: 'launch' }
  assert.equal(taggedUrl(t), 'https://x.test/camping?lang=es&utm_source=instagram&utm_medium=social&utm_campaign=launch&utm_content=k7m2pq#price')
  assert.equal(taggedUrl({ ...t, target: 'https://wa.me/1234567?text=Hola' }), 'https://wa.me/1234567?text=Hola%20%28via%20k7m2pq%29')
  assert.match(taggedUrl({ ...t, target: 'https://wa.me/1234567' }), /text=Hi%21%20%28via%20k7m2pq%29$/)
})

test('programs that only look aren’t people, and people in an app are', () => {
  for (const a of [null, 'WhatsApp/2.23.20.0 A', 'facebookexternalhit/1.1', 'TelegramBot (like TwitterBot)', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'Slackbot-LinkExpanding 1.0', 'curl/8.1']) assert.equal(isRobot(a), true, String(a))
  for (const a of ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/22B83 Instagram 350.0', 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36 Telegram-Android/11.2', 'Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/480]']) assert.equal(isRobot(a), false, a)
})

test('a post’s words get its link where it can be pressed', () => {
  const hosts = ['x.test', 'portal.x.test'], to = 'https://portal.x.test/go/k7m2pq'
  assert.equal(pageIn('Come: x.test/incubator.', hosts), 'https://x.test/incubator')
  assert.equal(pageIn('See https://www.x.test/a?b=1!', hosts), 'https://www.x.test/a?b=1')
  assert.equal(pageIn('Write to info@x.test', hosts), null)
  assert.equal(pageIn('notx.test/a', hosts), null)
  assert.equal(withLink('linkedin-page', 'Come: x.test/incubator.', to, hosts, 3000), `Come: ${to}.`)
  assert.equal(withLink('facebook', 'Come', to, hosts, 3000), `Come\n\n${to}`)
  assert.equal(withLink('facebook', 'Write to info@x.test', to, hosts, 3000), `Write to info@x.test\n\n${to}`)
  assert.equal(withLink('instagram', 'Come: x.test/incubator', to, hosts, 2200), 'Come: x.test/incubator')
  assert.equal(withLink('threads', 'x'.repeat(490), to, hosts, 500), 'x'.repeat(490))
})

test('a flood stops at the limit and the next minute starts again', () => {
  const may = perMinute(2)
  assert.deepEqual([may(60_000), may(60_001), may(60_002), may(120_000)], [true, true, false, true])
})

test('a stay the team typed in says nothing about where someone came from', () => {
  const g = readGrowth({ weeks: [], links: [], hits: [], arrivals: [], nights: null, leads: [row({ origin: 'hand', n: 2 }), row({ n: 3 }), row({ origin: 'google' })] })
  assert.deepEqual(groupLeads(g!.leads, 'origin').map(x => [x.key, x.n]).sort(), [['google', 1], ['unknown', 5]])
})
