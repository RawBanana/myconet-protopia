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
  const days = (v: unknown) => (cleanPerson({ profile_id: 'a', here_days: v }) as { here_days?: number[] | null }).here_days
  assert.deepEqual(days([5, 1, 2, 3, 4, 4, 9]), [1, 2, 3, 4, 5])
  assert.equal(days([1, 2, 3, 4, 5, 6, 7]), null)
  assert.equal(days([]), null)
  assert.ok(!('here_days' in (cleanPerson({ profile_id: 'a' }) as object)))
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

test('a job for the week: who can take what', async () => {
  const { weekJob } = await import('./store.ts')
  const d = { id: 'g', name: 'Chickens', section: 'role', times: null, note: null, days: [1, 3, 5, 7], per_day: 2, cover: 1, auto_fill: false, sort: 1, active: true, skills: [], weekly_from: '2027-01-04' } as const
  const duty = { ...d, days: [...d.days], skills: [] }
  const slot = (day: string, name: string, source: 'regular' | 'auto' | 'hand') => ({ id: day + name, day, duty_id: 'g', profile_id: name, name, source })
  const reg = (o = {}) => ({ id: 'r', duty_id: 'g', profile_id: 'mia', name: 'Mia', days: [1, 3], starts_on: '2027-01-04', ends_on: '2027-01-11', note: null, signed_up: true, ...o })
  assert.equal(weekJob(duty, '2026-12-28', '2027-01-01', [], [], {}, 'mia'), null)
  assert.equal(weekJob({ ...duty, weekly_from: null }, '2027-01-04', '2027-01-01', [], [], {}, 'mia'), null)
  const slots = [slot('2027-01-04', 'mia', 'regular'), slot('2027-01-04', 'tom', 'hand'), slot('2027-01-06', 'mia', 'regular'), slot('2027-01-08', 'lee', 'auto')]
  assert.deepEqual(weekJob(duty, '2027-01-04', '2027-01-01', slots, [reg()], {}, 'mia'), { mine: true, open: ['2027-01-06', '2027-01-08', '2027-01-10'] })
  assert.deepEqual(weekJob(duty, '2027-01-04', '2027-01-09', slots, [reg()], {}, 'tom'), { mine: false, open: ['2027-01-10'] })
  assert.equal(weekJob(duty, '2027-01-04', '2027-01-01', slots, [reg({ signed_up: false, starts_on: null, ends_on: null })], {}, 'mia')!.mine, false)
  assert.equal(weekJob(duty, '2027-01-11', '2027-01-01', [], [reg()], {}, 'mia')!.mine, false)
})

test('a job for the week changes hands on the days that are left', async () => {
  const { swapWeek } = await import('./store.ts')
  const duty = { id: 'g', name: 'Chickens', section: 'role' as const, times: null, note: null, days: [1, 3, 5, 7], per_day: 2, cover: 1, auto_fill: false, sort: 1, active: true, skills: [], weekly_from: '2027-01-04' }
  const on = (n: number, ...names: string[]) => names.map(name => ({ id: n + name, day: `2027-01-${String(3 + n).padStart(2, '0')}`, duty_id: 'g', profile_id: name, name, source: 'auto' as const }))
  const slots = [...on(1, 'Mia', 'Lee'), ...on(3, 'Mia', 'Nora'), ...on(5, 'Mia', 'Nora'), ...on(7, 'Nora')]
  const all = () => ['Mia', 'Lee', 'Nora', 'Tom']
  const go = (day: string, names: string[], free = all as (d: string) => string[], today = '2027-01-01') => swapWeek(duty, '2027-01-04', today, day, names, slots, {}, free).map(c => `${c.day.slice(8)} ${c.names.join('+')}`)
  assert.deepEqual(go('2027-01-06', ['Tom', 'Nora']), ['04 Tom+Lee', '06 Tom+Nora', '08 Tom+Nora'])
  assert.deepEqual(go('2027-01-06', ['Tom', 'Nora'], all, '2027-01-06'), ['06 Tom+Nora', '08 Tom+Nora'])
  assert.deepEqual(go('2027-01-06', ['Tom', 'Nora'], d => d === '2027-01-08' ? ['Nora'] : all()), ['04 Tom+Lee', '06 Tom+Nora'])
  assert.deepEqual(go('2027-01-06', ['Nora']), ['04 Lee', '06 Nora', '08 Nora'])
  assert.deepEqual(go('2027-01-10', ['Nora', 'Tom']), ['10 Nora+Tom'])
})
