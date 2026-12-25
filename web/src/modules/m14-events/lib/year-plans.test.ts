import test from 'node:test'
import assert from 'node:assert/strict'
import { isYearPlanId, yearPlanEvent } from './year-plans.ts'

const plan = { id: 'a', title: 'Spring retreat', status: 'held', starts_on: '2027-04-02', ends_on: '2027-04-09' }

test('held dates cover both ends and say they are held', () => {
  const e = yearPlanEvent(plan)
  assert.equal(e.title, 'Spring retreat (dates held)')
  assert.deepEqual([e.starts_at.slice(0, 10), e.ends_at?.slice(0, 10), e.all_day], ['2027-04-02', '2027-04-09', true])
  assert.ok(isYearPlanId(e.id))
})
test('a confirmed plan keeps its name, and is never marked public', () => {
  const e = yearPlanEvent({ ...plan, status: 'confirmed', ends_on: null })
  assert.deepEqual([e.title, e.ends_at, e.is_public], ['Spring retreat', null, false])
})
