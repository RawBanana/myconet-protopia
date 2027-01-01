import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decideHub, languageOf, plainAnswer, plainLabel, replyLanguage, runHub, seemsSpanish, type HubModelRequest } from './hub.ts'
import { answerMcp } from './mcp.ts'
import { anythingFrom, readAnything, systemFor } from './anything.ts'

type Json = Record<string, unknown>
const about = { text: 'TABLES', person: 'Dana', person_id: 'p1', role: 'admin', today: '2027-01-05', already: [] }
const use = (id: string, name: string, input: Json) => ({ type: 'tool_use', id, name, input })
const say = (text: string) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' })
const ask = { ask: 'Who arrives tomorrow?', said: 'who comes tomorrow', language: 'en', history: [] }
/** A Claude that gives these answers in turn, and a database that answers by tool */
function fake(turns: { content: unknown[]; stop_reason: string | null }[], db: (tool: string, args: Json) => Json) {
  const calls: [string, Json][] = [], asked: HubModelRequest[] = []
  return {
    calls, asked,
    call: async (tool: string, args: Json) => { calls.push([tool, args]); return tool === 'catalogue' ? about : db(tool, args) },
    model: async (r: HubModelRequest) => { asked.push({ ...r, messages: [...r.messages] }); const t = turns.shift(); if (!t) throw new Error('no answer'); return t },
  }
}

test('a question is looked up and answered', async () => {
  const f = fake([{ content: [use('1', 'read', { table: 'stays' }), use('2', 'read', { table: 'events' })], stop_reason: 'tool_use' }, say('**Ana** arrives.\n## Beds\nD1-1')], () => ({ total: 1, rows: [] }))
  assert.deepEqual(await runHub(f, ask), { failed: false, reply: '*Ana* arrives.\n*Beds*\nD1-1' })
  const back = f.asked[1].messages[2].content as Json[]
  assert.deepEqual(back.map(b => b.tool_use_id), ['1', '2'])
})

test('what was changed and what waits is told in the database\'s words', async () => {
  const f = fake([
    { content: [use('1', 'change', { table: 'deliverables' }), use('2', 'do', { name: 'stay_postpone' })], stop_reason: 'tool_use' }, say('-'),
  ], tool => (tool === 'change' ? { status: 'done', id: 'a', label: 'Fix gate: due date to 9 Jan', after: 'It shows on the board.' } : { status: 'waits for their yes', id: 'b', label: 'postpone PROTO-1' }))
  assert.equal((await runHub(f, ask)).reply, 'Done: Fix gate: due date to 9 Jan\n\nIt shows on the board.\n\nReply *yes* to do this: postpone PROTO-1')
})

test('Claude can\'t say yes for them, and only drops what it prepared itself', async () => {
  const f = fake([
    { content: [use('1', 'confirm', { id: 'b' }), use('2', 'drop', { id: 'old' }), use('3', 'do', { name: 'x' })], stop_reason: 'tool_use' },
    { content: [use('4', 'drop', { id: 'b' })], stop_reason: 'tool_use' }, say('Which stay do you mean?'),
  ], tool => (tool === 'do' ? { status: 'waits for their yes', id: 'b', label: 'x' } : { status: 'cancelled' }))
  assert.equal((await runHub(f, ask)).reply, 'Which stay do you mean?')
  assert.deepEqual(f.calls.map(c => c[0]), ['catalogue', 'do', 'cancel'])
})

test('when it can\'t finish it says so, and still tells what was changed', async () => {
  const f = fake([{ content: [use('1', 'change', {})], stop_reason: 'tool_use' }], () => ({ status: 'done', id: 'a', label: 'Fix gate: done' }))
  const r = await runHub(f, ask)
  assert.equal(r.failed, true)
  assert.match(r.reply, /couldn't finish[^\n]*\n\nDone: Fix gate: done$/)
  const never = fake(Array.from({ length: 30 }, () => ({ content: [use('1', 'read', {})], stop_reason: 'tool_use' })), () => ({ rows: [] }))
  assert.equal((await runHub(never, ask)).failed, true)
  assert.equal(never.asked.length, 12)
  assert.equal(never.asked[11].finish, true)
})

test('time runs out before the website is given up on', async () => {
  let t = 0
  const f = fake(Array.from({ length: 9 }, () => ({ content: [use('1', 'read', {})], stop_reason: 'tool_use' })), () => ({}))
  const slow = { ...f, now: () => t, budgetMs: 60_000, model: (r: HubModelRequest) => { t += 25_000; return f.model(r) } }
  assert.equal((await runHub(slow, ask)).failed, true)
  assert.deepEqual(f.asked.map(a => a.finish), [false, false, true])
})

test('a message handled twice knows what the first time did', async () => {
  const f = fake([say('-')], () => ({}))
  const call = async (tool: string, args: Json) => ({ ...await f.call(tool, args), already: [{ id: 'a', label: 'Fix gate: done', status: 'done' }] })
  assert.equal((await runHub({ ...f, call }, ask)).reply, 'Done: Fix gate: done')
  assert.match(String(f.asked[0].messages[0].content), /Don't do these again:\n- Fix gate: done/)
})

test('yes, no and undo go to the database, in their language', async () => {
  const seen: string[] = []
  const call = async (tool: string, args: Json): Promise<Json> => { seen.push(`${tool} ${String(args.id)}`); return tool === 'confirm' ? { status: 'done', label: 'A', after: 'Not emailed.' } : tool === 'undo' ? { error: 'it was changed again since', label: 'B' } : { status: 'cancelled', label: 'C' } }
  assert.equal(await decideHub(call, { yes: ['1'], no: ['2'], undo: ['3'] }, 'es'), 'B: it was changed again since\n\nNo lo hago: C\n\nHecho: A\nNot emailed.')
  assert.deepEqual(seen, ['undo 3', 'cancel 2', 'confirm 1'])
})

const raw = { anything: true, person: 'Dana', last: [{ id: 'u1', text: 'old' }], waiting: [{ id: 'w1', text: 'pay' }] }
const hub = { user_id: 'p1', last: [{ id: 'hub:h1', text: 'moved' }], waiting: [{ id: 'hub:h2', text: 'postpone' }], only_these: true }
const said = (o: Json) => ({ parts: [], new_people: [], undo: [], confirm: [], questions: '', questions_person: '', hub: '', say: null, small_talk: false, for_guest_services: false, ...o })

test('questions and their yes go to the central tools, the rest stays where it was', () => {
  const c = anythingFrom(raw, hub)!
  assert.deepEqual(c.last.map(x => x.id), ['hub:h1'])
  const r = readAnything(c, said({ hub: 'Who arrives?', undo: ['U1'], confirm: [{ key: 'W1', yes: true }, { key: 'W2', yes: true }] }), 'x', '2027-01-05')
  assert.deepEqual(r.hub, { ask: 'Who arrives?', yes: ['h2'], no: [], undo: ['h1'] })
  assert.deepEqual(r.items, [{ kind: 'confirm', capture_id: 'w1', yes: true }])
  assert.deepEqual(readAnything(c, said({ hub: 'Who arrives?' }), 'who?', '2027-01-05').items, [{ kind: 'passed_on', text: 'who?' }])
  assert.match(systemFor(c), /hub \(its own field/)
})

test('without the central tools a question is kept to sort, and shoppers never reach them', () => {
  const c = anythingFrom(raw)!
  assert.doesNotMatch(systemFor(c), /hub \(its own field/)
  const r = readAnything(c, said({ hub: 'Who arrives?' }), 'who?', '2027-01-05')
  assert.deepEqual(r, { items: [{ kind: 'unsorted', text: 'Who arrives?' }], say: null, pass_on: false })
  const shop = anythingFrom({ ...raw, shopping_only: true }, hub)!
  assert.equal(shop.hub, false)
  assert.equal(readAnything(shop, said({ hub: 'Who arrives?' }), 'who?', '2027-01-05').hub, undefined)
})

test('AI apps: the new protocol, the older ones, and what isn\'t there', async () => {
  const calls: string[] = []
  const call = async (tool: string) => { calls.push(tool); return tool === 'catalogue' ? about : { error: 'no' } }
  const send = (method: string, params: Json = {}, version: string | null = null) => answerMcp({ jsonrpc: '2.0', id: 1, method, params }, version, call)
  const result = async (p: ReturnType<typeof send>) => (await p).body!.result as Json
  const now = { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } }
  const d = await result(send('server/discover', now))
  assert.equal(d.resultType, 'complete')
  assert.ok((d.supportedVersions as string[]).includes('2026-07-28') && d.ttlMs && d.cacheScope)
  const old = await result(send('initialize', { protocolVersion: '2025-06-18' }))
  assert.equal(old.protocolVersion, '2025-06-18')
  assert.equal('resultType' in old, false)
  assert.deepEqual(((await result(send('tools/list'))).tools as Json[]).map(t => t.name), ['catalogue', 'read', 'change', 'do', 'confirm', 'cancel', 'undo'])
  assert.match(JSON.stringify(await result(send('tools/call', { name: 'catalogue' }))), /You act for Dana/)
  assert.equal((await result(send('tools/call', { name: 'read', arguments: {} }))).isError, true)
  assert.equal((await send('resources/list', now)).status, 404)
  assert.equal((await send('tools/list', {}, '2030-01-01')).status, 400)
  assert.equal((await send('tools/call', { name: 'hub_key_make' })).status, 400)
  assert.deepEqual(await answerMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, null, call), { status: 202, body: null })
  assert.deepEqual(calls, ['catalogue', 'read'])
})

const small = { ...about, small: 'member' }
const asMember = (f: ReturnType<typeof fake>) => ({ ...f, call: async (tool: string, args: Json) => (tool === 'catalogue' ? small : f.call(tool, args)) })

test('someone who lives here gets their own rules, and what isn\'t for the tools goes on', async () => {
  const f = fake([say('Pizza night is Friday.')], () => ({}))
  assert.equal((await runHub(asMember(f), { ...ask, small: true })).reply, 'Pizza night is Friday.')
  assert.match(f.asked[0].system, /lives or stays there/)
  assert.ok(f.asked[0].tools.some(t => (t as Json).name === 'pass_on'))
  const on = fake([{ content: [use('1', 'pass_on', {})], stop_reason: 'tool_use' }], () => ({}))
  assert.deepEqual(await runHub(asMember(on), { ...ask, small: true }), { failed: false, passOn: true, reply: '' })
})

test('for them, breaking before anything changed passes it on; after a change it says so', async () => {
  const none = fake([], () => ({}))
  assert.equal((await runHub(asMember(none), { ...ask, small: true })).passOn, true)
  const closed = { ...fake([], () => ({})), call: async () => ({ error: 'This isn\'t open for them yet.' }) }
  assert.equal((await runHub(closed, { ...ask, small: true })).passOn, true)
  const f = fake([
    { content: [use('1', 'do', { name: 'my_task' })], stop_reason: 'tool_use' }, { content: [use('2', 'pass_on', {})], stop_reason: 'tool_use' },
  ], () => ({ status: 'done', id: 'a', label: 'my task: Fix gate' }))
  const r = await runHub(asMember(f), { ...ask, small: true })
  assert.equal(r.passOn, undefined)
  assert.match(r.reply, /ask me again[^]*Done: my task: Fix gate/)
})

test('a plain yes, no or undo', () => {
  const w = [{ id: 'w', label: 'delete X' }, { id: 'old', label: 'something older' }], last = { id: 'l', label: 'Fix gate' }
  const offer = 'Reply *yes* to do this: delete X'
  assert.deepEqual(plainAnswer('Yes please!', offer, w, last)?.yes, ['w'])
  assert.deepEqual(plainAnswer('\u{1F44D}\u{1F3FD}', offer, w, last)?.yes, ['w'])
  assert.deepEqual(plainAnswer('S\u00ed', 'Responde *s\u00ed* para hacerlo: delete X', w, last), { yes: ['w'], no: [], undo: [], language: 'es' })
  assert.deepEqual(plainAnswer('no', offer, w, last)?.no, ['w'])
  assert.deepEqual(plainAnswer('undo', '', w, last)?.undo, ['l'])
  assert.equal(plainAnswer('yes', 'Shall I send the booking link?', w, last), null)
  assert.equal(plainAnswer('yes but at 8', offer, w, last), null)
  assert.equal(plainAnswer('undo', '', w, null), null)
  assert.ok(seemsSpanish('hola, cu\u00e1ndo es la cena?') && !seemsSpanish('when is dinner?'))
})

test('what was done reads like something a person says', () => {
  const said = (label: string, es = false) => plainLabel(label, es)
  assert.equal(said('shopping act: b {"qty": "3 kg", "name": "Rice", "action": "add"}'), '3 kg Rice on the shopping list')
  assert.equal(said('shopping act: b {"ids": ["x"], "action": "bought", "amount": 3}'), 'the shopping list: bought, amount 3')
  assert.equal(said('shopping act: b {broken'), 'shopping act: b {broken')
  assert.equal(said('im away: from 2027-01-01, to 2027-01-03'), 'you are away Fri 1 Jan to Sun 3 Jan')
  assert.equal(said('im away: from 2027-01-01, to 2027-01-03', true), 'no estás del vie 1 ene al dom 3 ene')
  assert.equal(said('report: what The tap drips, more In the kitchen, circle infrastructure'), 'told the team: The tap drips')
  assert.equal(said('im coming: event Town Hall, answer going'), 'you are coming to Town Hall')
  assert.equal(said('my task: task Sort tools, status done'), 'Sort tools is done')
  assert.equal(said('schedule set cell: day 2026-12-31, duty Dinner, names Mia, Ned'), 'Dinner on Thu 31 Dec: Mia, Ned')
  assert.equal(said('add to deliverables: title Clean the stove, due date 2026-12-31, assignee Mia, assignee name Mia'), 'new task: Clean the stove, due date Thu 31 Dec, assignee Mia')
  assert.equal(said('payment received: stay stay PROTO-1 of Mia, amount 300'), 'payment received: stay PROTO-1 of Mia, amount 300')
  assert.equal(said('room suggestion apply: id daff5a6a-e518-4493-9356-1504be29bef6'), 'make these room changes (suggestion daff)')
  assert.equal(said('room ask: stay PROTO-1 of Dana Test, want R'), 'looking for a better room for Dana Test, ask me again in a minute')
  assert.equal(said('add to events: title X, starts at 2027-01-09T01:00:00+00:00'), 'add to events: title X, starts at 2027-01-09T01:00:00+00:00')
  // A yes still finds what was offered in those words
  const w = [{ id: 'w', label: 'chat say: topic General, text "Pizza at 7"' }]
  assert.deepEqual(plainAnswer('yes', `Reply *yes* to do this: ${said(w[0].label)}`, w, null)?.yes, ['w'])
  assert.deepEqual(plainAnswer('s\u00ed', `Responde *s\u00ed* para hacerlo: ${said(w[0].label, true)}`, w, null)?.yes, ['w'])
})

test('the answer goes by the message, not by the language on the profile', async () => {
  assert.equal(languageOf('Are those two in a private room too?', 'es'), 'en')
  assert.equal(languageOf('Hola, \u00bfcu\u00e1ntos somos?', 'en'), 'es')
  assert.equal(languageOf('S\u00ed', 'en'), 'es')
  assert.equal(languageOf('Yes', 'es'), 'en')
  assert.equal(languageOf('ok', 'es'), 'es')
  assert.equal(languageOf('Who cooks tonight?', 'es'), 'en')
  assert.equal(languageOf('Was gibt es heute zu essen?', 'de'), 'de')
  const f = fake([say('Both are guests.')], () => ({}))
  await runHub(f, { ...ask, said: 'What did Oli ask in the voice note today?', language: 'es' })
  assert.match(JSON.stringify(f.asked[0].messages), /answer in English/)
  const de = fake([say('Gus kocht.')], () => ({}))
  await runHub(de, { ...ask, said: 'Was gibt es heute zu essen?', language: 'en' })
  assert.match(JSON.stringify(de.asked[0].messages), /whole message is plainly written in another language/)
  assert.match(f.asked[0].system, /voice note, already written out/)
})

test('a short message keeps the language of the chat, then the profile, then English', async () => {
  const en = [{ from: 'them', text: 'Who is on dinner tonight?' }, { from: 'us', text: 'Ada and Ben.' }]
  const es = [{ from: 'them', text: '\u00bfQui\u00e9n cocina hoy?' }, { from: 'us', text: 'Ada y Ben.' }]
  assert.equal(replyLanguage('Danke, Zimmer 9 ok', en, 'es'), 'en')
  assert.equal(replyLanguage('ok', es, 'en'), 'es')
  assert.equal(replyLanguage('ok', [], 'es'), 'es')
  assert.equal(replyLanguage('ok', [], ''), 'en')
  assert.equal(replyLanguage('ok', [], 'de'), 'en')
  assert.equal(replyLanguage('Who cooks tomorrow?', es, 'es'), 'en')
  const f = fake([say('Ada and Ben.')], () => ({}))
  await runHub(f, { ...ask, said: 'Room 9 gut?', language: 'es', history: en as never })
  const sent = JSON.stringify(f.asked[0].messages)
  assert.match(sent, /Write your answer in English/)
  assert.doesNotMatch(sent, /in the language of the message/)
  assert.match(f.asked[0].system, /keep to that one language/)
})
