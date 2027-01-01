// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Asset, Folder } from '../assets.ts'
import type { Post } from '../postiz.ts'
import { closed, dayProgram, fit, goesTo, helps, learned, markOf, mondayOf, plan, special, stand, sums, topics, weekday, weekOf, yesTo, type Ctx, type PlanEvent, type PlanRow, type PlanSession, type PlanYear, type Program, type Result, type Slot } from './lib.ts'

// Monday 4 January 2027
const MON = '2027-01-04', NOW = '2027-01-04T06:00'
const slots: Slot[] = [
  { id: 'people', sort: 3, name: 'From someone here', at: '18:00:00', platforms: ['instagram', 'facebook'], maker_id: null, is_on: true },
  { id: 'auto', sort: 1, name: 'From our assets', at: '08:00:00', platforms: ['instagram', 'youtube'], maker_id: null, is_on: true },
  { id: 'film', sort: 2, name: 'A film', at: '12:30:00', platforms: ['tiktok'], maker_id: 'm', is_on: true },
]
const folders: Folder[] = [{ id: 'f', name: 'Weekly', parent_id: null, created_by: null }, { id: 'g', name: 'Maker month', parent_id: null, created_by: null }]
const asset = (id: string, name: string, over: Partial<Asset> = {}): Asset => ({ id, folder_id: 'f', name, path: `u/${id}.png`, small_path: null, bytes: 1000, width: 1, height: 1, caption: 'Words', status: 'approved', posted_where: null, posted_on: null, public_link: false, reason: null, uses: ['post'], created_by: null, created_at: '2026-12-29T00:00:00Z', by: null, ...over })
const session = (id: string, name: string, days: number[], from: string, over: Partial<PlanSession> = {}): PlanSession => ({ id, name, kind: 'work', days, starts_at: `${from}:00`, ends_at: null, starts_on: null, ends_on: null, every_weeks: 1, calendar_names: [], ...over })
const event = (id: string, title: string, day: string, at = '15:00'): PlanEvent => ({ id, title, day, at, to: null })
const year = (id: string, title: string, a: string, b: string, over: Partial<PlanYear> = {}): PlanYear => ({ id, title, status: 'confirmed', starts_on: a, ends_on: b, ours: true, whole: false, ...over })
const program = (over: Partial<Program> = {}): Program => ({ events: [], sessions: [session('b', 'Natural building', [1, 4], '09:00'), session('c', 'Co-work', [1, 2, 3, 4, 5, 6, 7], '09:00'), session('d', 'Dinner', [1, 2, 3, 4, 5, 6, 7], '18:00', { kind: 'food' })], years: [], steps: [], ...over })
const ctx = (over: Partial<Ctx> = {}): Ctx => ({ slots, rows: [], assets: [asset('a1', 'thu build'), asset('a2', 'fri cowork'), asset('a3', '1 half an idea', { folder_id: 'g', status: 'draft', caption: null })], folders, posts: [], program: program(), results: [], ...over })
const row = (over: Partial<PlanRow> = {}): PlanRow => ({ id: 'r', day: MON, slot: 'auto', at: null, platforms: null, topic_kind: 'session', topic_id: 'b', topic: 'Natural building', topic_mark: markOf.session(program().sessions[0]), asset_id: 'a1', note: null, people_ok: false, state: 'yes', yes_at: null, ...over })
const of = (c: Ctx, day = MON) => Object.fromEntries(plan([day], c).map(i => [i.slot.id, i]))

test('weeks run Monday to Sunday', () => {
  assert.equal(weekday('2027-01-10'), 7)
  assert.equal(mondayOf('2027-01-10'), MON)
  assert.equal(weekOf(MON)[6], '2027-01-10')
})
test('three posts a day in the order of the day, filled from what goes on', () => {
  const items = plan([MON], ctx())
  assert.deepEqual(items.map(i => [i.slot.id, i.at]), [['auto', '08:00'], ['film', '12:30'], ['people', '18:00']])
  assert.equal(items[0].topic?.title, 'Natural building'); assert.equal(items[0].asset?.id, 'a1')
  // The film shows what the poster was about; two films aren't about the same, and a meal is never the subject
  assert.equal(items[1].topic?.title, 'Natural building'); assert.equal(items[1].asset, null)
  assert.equal(items[2].topic?.title, 'Co-work')
  assert.equal(stand(items[0], NOW), 'ask'); assert.equal(stand(items[1], NOW), 'file')
})
test('the two made by people are never about the same that day, when there is something else', () => {
  for (const d of weekOf(MON)) { const i = of(ctx(), d); assert.ok(i.film.topic?.id !== i.people.topic?.id || topics(program(), d).length < 2, d) }
})
test('silence isn’t filmed', () => {
  assert.equal(of(ctx({ program: program({ sessions: [session('m', 'Silent meditation', [1], '06:00')] }) })).film.topic, null)
})
test('no file goes out twice, nor one that was posted', () => {
  const items = plan(weekOf(MON), ctx()).filter(i => i.asset)
  assert.equal(new Set(items.map(i => i.asset!.id)).size, items.length)
  const again = of(ctx({ posts: [{ id: 'p', asset_id: 'a1', channel_id: 'x', channel_name: 'x', platform: 'instagram', post_at: '2026-12-20T14:00:00Z', state: 'published', error: null, url: null, checked_at: '', plan_id: null }] }))
  assert.notEqual(again.auto.asset?.id, 'a1')
})
test('a program coming up goes first, and moves with its dates', () => {
  const soon = of(ctx({ program: program({ years: [year('y', 'Maker month', '2027-01-11', '2027-02-10')] }) }))
  assert.equal(soon.auto.topic?.title, 'Maker month'); assert.deepEqual(soon.auto.topic?.why, { k: 'starts', n: 7 }); assert.equal(soon.auto.asset?.id, 'a3')
  assert.equal(stand(soon.auto, NOW), 'words')
  const later = of(ctx({ program: program({ years: [year('y', 'Maker month', '2027-05-01', '2027-05-30')] }) }))
  assert.equal(later.auto.topic?.title, 'Natural building')
  // Someone else's retreat is never named
  assert.ok(!topics(program({ years: [year('z', 'Quiet retreat', '2027-01-06', '2027-01-09', { ours: false })] }), MON).some(t => t.kind === 'year'))
})
test('while the whole place is taken nobody is asked to come by', () => {
  const p = program({ events: [event('e', 'Open fire', MON)], years: [year('z', 'Retreat', MON, '2027-01-10', { ours: false, whole: true })] })
  assert.ok(closed(p, MON)); assert.deepEqual(topics(p, MON), [])
  assert.equal(of(ctx({ program: p })).auto.topic, null)
})
test('days a calendar event keeps for itself are closed too, and its name isn’t used the days before', () => {
  const p = program({ events: [event('e', 'Quiet group', '2027-01-06')], shut: [{ from: '2027-01-06', to: '2027-01-08' }] })
  assert.deepEqual(['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'].map(d => closed(p, d)), [false, true, true, false])
  assert.ok(!topics(p, MON).some(t => t.kind === 'event'))
  const beside = program({ events: [event('e', 'Quiet group', '2027-01-06')], years: [year('z', 'Quiet group', '2027-01-06', '2027-01-07', { ours: false })] })
  assert.ok(!topics(beside, MON).some(t => t.title === 'Quiet group'))
})
test('our own meetings aren’t for everyone', () => {
  const p = program({ sessions: [session('m', 'Daily meeting', [1], '08:45'), session('s', 'Morning sync', [1], '08:45')], events: [event('e', 'Lunch w. Circle Leads', MON)] })
  assert.deepEqual(topics(p, MON), [])
})
test('an event is special when it isn’t every week’s', () => {
  const p = program({ events: [event('1', 'NATURAL BUILDING', MON), event('2', 'Cacao walk', '2027-01-06'), ...[4, 5, 6].map(n => event(`s${n}`, 'Sync', `2027-01-0${n}`))] })
  assert.deepEqual(special(p).map(e => e.id), ['2'])
  assert.deepEqual(dayProgram(p, '2027-01-06').map(x => x.title), ['Cacao walk'])
  // A program that is on the calendar too is there once
  assert.deepEqual(dayProgram({ ...p, years: [year('y', 'Cacao walk', '2027-01-06', '2027-01-08')] }, '2027-01-06').map(x => x.kind), ['year'])
  assert.deepEqual(topics(p, MON)[0].why, { k: 'soon', n: 2 })
})
test('the steps of the order of events bring their posts, and hand over to the next', () => {
  const step = (state: string) => program({ sessions: [], steps: [{ id: 's', title: 'Fill the beds', state, post_reason: 'Invite people' }] })
  const assets = [asset('i', 'free beds', { reason: 'Invite people' })]
  const now = of(ctx({ program: step('now'), assets }))
  assert.equal(now.auto.asset?.id, 'i'); assert.equal(helps(now.auto, step('now').steps)?.title, 'Fill the beds')
  assert.equal(of(ctx({ program: step('done'), assets })).auto.topic, null)
  assert.equal(helps(now.auto, step('done').steps), null)
})
test('a file fits by its name, its folder and its words', () => {
  assert.ok(fit(asset('x', 'thu build'), { title: 'Natural building' }, folders) > 0)
  assert.ok(fit(asset('x', 'fri cowork'), { title: 'Co-work' }, folders) > 0)
  assert.ok(fit(asset('x', '1 idea', { folder_id: 'g' }), { title: 'Maker month' }, folders) > 0)
  assert.equal(fit(asset('x', 'sunday kitchen', { caption: 'Bananas' }), { title: 'Natural building' }, folders), 0)
})
test('what was chosen stays, and says when the program changed under it', () => {
  const ok = of(ctx({ rows: [row()] })).auto
  assert.equal(ok.changed, null); assert.equal(stand(ok, NOW), 'yes'); assert.equal(ok.suggested, false)
  const moved = of(ctx({ rows: [row()], program: program({ sessions: [session('b', 'Natural building', [2, 5], '09:00')] }) })).auto
  assert.equal(moved.changed, 'moved'); assert.equal(stand(moved, NOW), 'changed')
  const gone = of(ctx({ rows: [row()], program: program({ sessions: [] }) })).auto
  assert.equal(gone.changed, 'gone')
  // Who can't read the year isn't told that a program is gone
  const hidden = (noYears: boolean) => of(ctx({ rows: [row({ topic_kind: 'year', topic_id: 'y', topic_mark: 'x' })], program: program({ noYears }) })).auto.changed
  assert.equal(hidden(true), null); assert.equal(hidden(false), 'gone')
  const over = of(ctx({ rows: [row()], program: program({ sessions: [session('b', 'Natural building', [1, 4], '09:00', { ends_on: '2027-01-03' })] }) })).auto
  assert.equal(over.changed, 'gone')
  assert.equal(stand(of(ctx({ rows: [row({ state: 'skipped', asset_id: null })] })).auto, NOW), 'skipped')
  assert.equal(stand(ok, '2027-01-04T08:01'), 'missed')
})
test('a film or a photo of people waits until they said yes', () => {
  const r = row({ slot: 'people', asset_id: 'a2', state: 'open' })
  assert.equal(stand(of(ctx({ rows: [r] })).people, NOW), 'people')
  assert.equal(stand(of(ctx({ rows: [{ ...r, people_ok: true }] })).people, NOW), 'ask')
})
test('once in the schedule, its posts say how it stands', () => {
  const post = (state: Post['state'], id = 'p') => ({ id, asset_id: 'a1', channel_id: id, channel_name: 'x', platform: 'instagram', post_at: '2027-01-04T14:00:00Z', state, error: null, url: null, checked_at: '', plan_id: 'r' })
  const at = (...posts: ReturnType<typeof post>[]) => stand(of(ctx({ rows: [row()], posts })).auto, NOW)
  assert.equal(at(post('scheduled')), 'scheduled'); assert.equal(at(post('published')), 'posted'); assert.equal(at(post('published'), post('error', 'q')), 'problem')
})
test('a picture goes only where pictures go', () => {
  assert.deepEqual(goesTo(of(ctx()).auto), ['instagram'])
})
test('the yes carries what was on the page', () => {
  assert.deepEqual(yesTo(of(ctx()).auto), { day: MON, slot: 'auto', asset_id: 'a1', caption: 'Words', topic_kind: 'session', topic_id: 'b', topic: 'Natural building', topic_mark: '1,4|09:00|' })
  assert.deepEqual(yesTo(of(ctx({ rows: [row()] })).auto), { day: MON, slot: 'auto', asset_id: 'a1', caption: 'Words' })
})
test('what people act on comes sooner, once there are three posts to go by', () => {
  const r = (reason: string, opened: number, contacts = 0): Result => ({ id: '', asset_id: '', name: '', reason, slot: 'auto', topic: null, platform: 'instagram', post_at: '', url: null, opened, visits: 0, contacts })
  const rs = [r('Launch', 10), r('Launch', 12), r('Launch', 14), r('Our look', 1), r('Our look', 0), r('Our look', 2), r('New', 90)]
  const l = learned(rs)
  assert.ok(l.get('launch')! > l.get('our look')!); assert.equal(l.has('new'), false); assert.equal(learned([]).size, 0)
  assert.deepEqual(sums([r('A', 1), r('B', 0, 1)], 'reason').map(s => s.key), ['B', 'A'])
})
