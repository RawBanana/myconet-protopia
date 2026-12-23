import { test } from 'node:test'
import assert from 'node:assert/strict'
import { warnings, type CoreRole } from './lib.ts'

const role = (o: Partial<CoreRole>): CoreRole => ({ id: 'r', name: 'House', what: null, place: 'on_site', backups_wanted: 1, agreed: true, people: [], ...o })
const ana = { profile_id: 'a', name: 'Ana', part: 'lead' as const }, leo = { profile_id: 'b', name: 'Leo', part: 'backup' as const }
const gap = { role_id: 'r', gap_from: '2027-04-01', gap_to: '2027-06-20', unsure: false }

test('nobody on it: no lead and no backup', () => {
  assert.deepEqual(warnings(role({ backups_wanted: 2 }), [], '2027-06-20').map(w => w.text), ['No lead yet', 'Needs 2 backups'])
})
test('a gap to the end of what was checked has no last day; a short one has both', () => {
  const r = role({ people: [ana, leo] })
  assert.deepEqual(warnings(r, [gap], '2027-06-20').map(w => w.text), ['Nobody on site from 1 Apr'])
  assert.deepEqual(warnings(r, [{ ...gap, gap_to: '2027-04-09' }], '2027-06-20').map(w => w.text), ['Nobody on site 1–9 Apr'])
})
test('someone without an account: says it can’t check instead of a false alarm', () => {
  const r = role({ people: [{ profile_id: null, name: 'Kai', part: 'lead' }, leo] })
  assert.deepEqual(warnings(r, [{ ...gap, unsure: true }], '2027-06-20').map(w => w.text), ['Can’t check cover: Kai has no account'])
})
test('a remote role never warns about cover, and other roles’ gaps stay theirs', () => {
  assert.deepEqual(warnings(role({ place: 'remote', people: [ana, leo] }), [gap], '2027-06-20'), [])
  assert.deepEqual(warnings(role({ id: 'other', people: [ana, leo] }), [gap], '2027-06-20'), [])
})
