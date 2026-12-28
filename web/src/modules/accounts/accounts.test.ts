import assert from 'node:assert/strict'
import { test } from 'node:test'
import { costLine, handoverText, logWords, passwordLine, pick, secondStep, type Account, type Row } from './accounts.ts'

const row = (x: Partial<Row>): Row => ({ id: 'x', name: 'Camp site', category: 'listing', used_for: null, status: 'active', owner: null, backup: null, mfa: 'unknown', mfa_holder: null, renews_on: null, checked_at: null, missing: [], ...x })
const account = (x: Partial<Account>): Account => ({
  ...row({}), login_url: 'https://camp.example', login_name: 'camp@example.test', login_with: 'password', owner_id: null, owner_name: null, backup_id: null, backup_name: null,
  mfa_kind: null, mfa_id: null, mfa_name: null, recovery: null, recovery_id: null, recovery_name: null, vault_url: null, password_at: null, cost: null, currency: 'USD', cost_every: 'unknown', note: null,
  checked_by: null, updated_at: '', ...x,
})

test('closed accounts only show when asked for; search looks at people and kinds', () => {
  const rows = [row({ id: '1', owner: 'Ada' }), row({ id: '2', name: 'Domain', category: 'website', missing: ['owner'] }), row({ id: '3', status: 'closed' })]
  assert.deepEqual(pick(rows, 'all', '').map(r => r.id), ['1', '2'])
  assert.deepEqual(pick(rows, 'missing', '').map(r => r.id), ['2'])
  assert.deepEqual(pick(rows, 'closed', '').map(r => r.id), ['3'])
  assert.deepEqual(pick(rows, 'all', 'ada').map(r => r.id), ['1'])
  assert.deepEqual(pick(rows, 'all', 'booking').map(r => r.id), ['1'])
})

test('the second step says who has it, or that nobody knows', () => {
  assert.equal(secondStep(account({ mfa: 'on', mfa_kind: 'app', mfa_holder: 'Ada' })), 'On, authenticator app, with Ada')
  assert.equal(secondStep(account({ mfa: 'on' })), 'On, nobody knows who has it')
  assert.equal(secondStep(account({ mfa: 'off' })), 'Off')
})

test('cost and password in words', () => {
  assert.equal(costLine(account({ cost: 1200, cost_every: 'year' })), 'USD 1,200 a year')
  assert.equal(costLine(account({ cost_every: 'free' })), 'Free')
  assert.equal(passwordLine(account({ login_with: 'google' })), 'None of its own')
  assert.equal(passwordLine(account({ password_at: 'Ada’s browser' })), 'Not in the password manager yet. Now: Ada’s browser')
})

test('the handover text has what someone needs, and leaves out what isn’t there', () => {
  const t = handoverText([account({ mfa: 'on', recovery: 'Bo', note: 'Answer within a day' })], '5 Jan 2027')
  for (const part of ['CAMP SITE', 'https://camp.example', 'camp@example.test', 'Recovery codes: Bo', 'Answer within a day']) assert.ok(t.includes(part), part)
  assert.ok(!t.includes('null') && !t.includes('What for'))
})

test('the history in words', () => {
  assert.equal(logWords({ kind: 'changed', detail: { owner: ['Ada', 'Bo'], mfa: ['unknown', 'on'], note: ['a', 'b'] } }), 'changed whose it is: Ada → Bo; second step: Not known yet → On; handover note')
  assert.equal(logWords({ kind: 'access', detail: { Bo: ['none', 'see'] } }), 'Bo: can see')
  assert.equal(logWords({ kind: 'password', detail: {} }), 'opened its password entry')
})
