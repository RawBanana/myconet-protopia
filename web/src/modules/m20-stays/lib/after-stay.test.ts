import { test } from 'node:test'
import assert from 'node:assert/strict'
import { thankable } from './after-stay.ts'

const stays = ['guest', 'nomad', 'team-stay', 'staff-stay', 'team-person', 'no-profile'].map(id => ({ id }))

test('the review email goes to guests, never to team or staff', () => {
  const out = thankable(
    stays,
    [{ stay_id: 'guest', guest_type: null }, { stay_id: 'nomad', guest_type: 'digital_nomad' }, { stay_id: 'team-stay', guest_type: 'team' }, { stay_id: 'staff-stay', guest_type: 'staff' }],
    [{ stay_id: 'guest', profile_id: 'p1' }, { stay_id: 'nomad', profile_id: 'p2' }, { stay_id: 'team-person', profile_id: 'p3' }, { stay_id: 'no-profile', profile_id: null }],
    [{ profile_id: 'p1', stay_type: null }, { profile_id: 'p2', stay_type: 'volunteer' }, { profile_id: 'p3', stay_type: 'team' }],
  )
  assert.deepEqual(out.map(s => s.id), ['guest', 'nomad', 'no-profile'])
})

test('nothing known about the people: every stay is a guest', () => {
  assert.equal(thankable(stays, [], [], []).length, stays.length)
})
