// Run: cd web && npm test (node --test; Node reads TypeScript itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, cleanCrewWeek, cleanDuty, crewHours, daysLabel, isDay, isoDow, mondayOf, seatsOf, splitNames, weekDays } from './store.ts'

test('weeks start on Monday', () => {
  assert.equal(mondayOf('2026-12-21'), '2026-12-21')
  assert.equal(mondayOf('2026-12-27'), '2026-12-21')
  assert.equal(mondayOf('2026-12-28'), '2026-12-28')
  assert.equal(isoDow('2026-12-27'), 7)
  assert.deepEqual(weekDays('2026-12-28').slice(-2), ['2027-01-02', '2027-01-03'])
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.ok(isDay('2026-12-21') && !isDay('21/12/2026') && !isDay(null))
})

test('days in words', () => {
  assert.equal(daysLabel([1, 3, 5]), 'Mon Wed Fri')
  assert.equal(daysLabel([5, 4, 3, 2, 1]), 'Weekdays')
  assert.equal(daysLabel([1, 2, 3, 4, 5, 6, 7]), 'Every day')
  assert.equal(daysLabel([]), 'As needed')
})

test('names typed in a cell', () => {
  assert.deepEqual(splitNames('Theo, Felix & Noor'), ['Theo', 'Felix', 'Noor'])
  assert.deepEqual(splitNames('Hana and KJ'), ['Hana', 'KJ'])
  assert.deepEqual(splitNames(' , '), [])
  assert.deepEqual(splitNames('Alexandra'), ['Alexandra'])
})

test('a duty from the form', () => {
  assert.equal(typeof cleanDuty({ name: '' }), 'string')
  const d = cleanDuty({ name: ' Dinner ', section: 'meal', days: [3, 1, 1, 9], per_day: '3', auto_fill: true, skills: ['Cooking'] })
  assert.ok(typeof d !== 'string')
  assert.deepEqual([d.name, d.section, d.days, d.per_day, d.auto_fill, d.active, d.skills], ['Dinner', 'meal', [1, 3], 3, true, true, ['cooking']])
})

test('days off', async () => {
  const { isOff, mondaysBetween } = await import('./store.ts')
  const off = [{ id: '1', profile_id: null, name: 'Hana', kind: 'off' as const, starts_on: '2026-12-24', ends_on: '2026-12-25', note: null }]
  assert.ok(isOff(off, '2026-12-24', 'hana') && isOff(off, '2026-12-25', 'Hana'))
  assert.ok(!isOff(off, '2026-12-26', 'Hana') && !isOff(off, '2026-12-24', 'Ivy'))
  assert.deepEqual(mondaysBetween('2026-12-24', '2027-01-05'), ['2026-12-21', '2026-12-28', '2027-01-04'])
})

test('stay type rules and people from the form', async () => {
  const { cleanTypeRule, cleanPerson } = await import('./store.ts')
  assert.equal(typeof cleanTypeRule({ stay_type: 'nope' }), 'string')
  assert.deepEqual(cleanTypeRule({ stay_type: 'guest', in_rota: false, max_per_week: '', sections: ['meal', 'x'] }),
    { stay_type: 'guest', in_rota: false, max_per_week: null, sections: ['meal'], light: false, note: null, hours_per_week: null })
  assert.equal((cleanTypeRule({ stay_type: 'volunteer', hours_per_week: '20' }) as { hours_per_week: number }).hours_per_week, 20)
  assert.equal((cleanTypeRule({ stay_type: 'volunteer', hours_per_week: 99 }) as { hours_per_week: null }).hours_per_week, null)
  assert.deepEqual(cleanPerson({ profile_id: 'a', stay_type: 'team', in_rota: null, max_per_week: '3', board_name: ' Sam ' }),
    { profile_id: 'a', stay_type: 'team', in_rota: null, max_per_week: 3, board_name: 'Sam', light: null, sections: null, avoid_duties: null })
  assert.deepEqual(cleanPerson({ profile_id: 'g', light: true, sections: ['meal', 'meal', 'x'], avoid_duties: [' Lunch ', 'Lunch', ''] }),
    { profile_id: 'g', stay_type: null, in_rota: null, max_per_week: null, board_name: null, light: true, sections: ['meal'], avoid_duties: ['Lunch'] })
})

test('diets as a line', async () => {
  const { dietLine, dietWords } = await import('./store.ts')
  assert.equal(dietLine({ day: 'x', adults: 9, children: 0, vegetarian: 2, vegan: 1, gluten_free: 0, other_diet: 0, allergies: 1, no_answer: 3 }), '2 vegetarian · 1 vegan · 1 allergy')
  assert.equal(dietWords({ name: 'Ivy', diet: ['vegan', 'gluten_free', 'other'], diet_other: 'no onions', allergies: null }), 'vegan, gluten-free, no onions')
})

test('a crew is sized for one week, 0 to 6, on its Monday', () => {
  assert.deepEqual(cleanCrewWeek({ week: '2026-12-30', duty_id: 'g', size: 3, step_id: 's' }), { week: '2026-12-28', duty_id: 'g', size: 3, step_id: 's', note: null })
  assert.equal((cleanCrewWeek({ week: '2026-12-30', duty_id: 'g', size: null }) as { size: null }).size, null)
  assert.equal(cleanCrewWeek({ week: '2026-12-30', duty_id: 'g', size: 7 }), 'A crew is 0 to 6 people')
  assert.equal(cleanCrewWeek({ week: 'x', duty_id: 'g', size: 1 }), 'Which week?')
  assert.equal(crewHours({ hours: 3, days: [1, 2, 3, 4, 5] }, 2), 30)
  assert.equal(seatsOf({ id: 'g', per_day: 0 }, { g: 3 }), 3)
  assert.equal(seatsOf({ id: 'c', per_day: 2 }, { g: 3 }), 2)
})

test('the week’s hours add up, with crews at their usual number counted', async () => {
  const { planHours } = await import('./store.ts')
  const day = (day: string, hours: number, essential: number) => ({ day, here: 9, hands: 5, hours, essential, free: Math.max(hours - essential, 0), arriving: [], leaving: [] })
  const crew = (size: number | null, per_day: number, days: number[]) => ({ duty_id: 'c', name: 'C', size, per_day, hours: 3, days, note: null, step_id: null, step: null, state: null, initiative_id: null, project: null, suggested: 1 })
  const t = planHours({ days: [day('2027-01-04', 20, 10), day('2027-01-05', 12.5, 10)], crews: [crew(null, 2, [1, 2]), crew(0, 2, [1, 2]), crew(1, 0, [1]), crew(2, 0, [])] })
  assert.deepEqual([t.give, t.meals, t.crews, t.left], [32.5, 20, 15, -2.5])
  assert.deepEqual(t.days.map(d => d.left), [1, -3.5])
})

test('someone here for part of the week gives part of their hours', async () => {
  const { personWeek } = await import('./store.ts')
  const days = weekDays('2027-01-04')
  const here = (id: string, name: string, n: number) => days.slice(0, n).map(day => ({ day, profile_id: id, name, until: null }))
  const site = [...here('a', 'Hana', 7), ...here('b', 'Ivy', 2)]
  const off = [{ id: '1', profile_id: 'a', name: 'Hana', kind: 'off' as const, starts_on: '2027-01-08', ends_on: '2027-01-09', note: null }]
  assert.deepEqual(personWeek({ profile_id: 'a', name: 'Hana', hours: 21, given: 13.5 }, days, site, []), { days: 7, hours: 21, given: 13.5, over: 0 })
  assert.deepEqual(personWeek({ profile_id: 'a', name: 'Hana', hours: 21 }, days, site, off), { days: 5, hours: 15, given: 0, over: 0 })
  assert.deepEqual(personWeek({ profile_id: 'b', name: 'Ivy', hours: 20, given: 7.5 }, days, site, off), { days: 2, hours: 5.7, given: 7.5, over: 1.8 })
})
