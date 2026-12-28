import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apart, fitMarks, markError, pathLength, pathUntil, readGpx, thin, toPicture, type Mark, type Pair } from './geo.ts'

const RATIO = 1.5
// A made-up picture: 600 m wide, turned 55 degrees, somewhere on the equator
const O = { lat: 0.01, lng: 10 }
const at = (x: number, y: number): Mark => {
  const across = (x - 50) * 6, up = -((y - 50) / RATIO) * 6, t = -55 * Math.PI / 180
  return { x, y, acc: 4, lat: O.lat + (-across * Math.sin(t) + up * Math.cos(t)) / 110574, lng: O.lng + (across * Math.cos(t) + up * Math.sin(t)) / (111320 * Math.cos(O.lat * Math.PI / 180)) }
}
const close = (a: number, b: number, by = 0.05) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`)

test('two marks line up the whole picture', () => {
  const fit = fitMarks([at(20, 30), at(80, 60)], RATIO)!
  for (const [x, y] of [[50, 50], [5, 95], [90, 10]]) {
    const m = at(x, y), p = toPicture(fit, m.lat, m.lng)
    close(p.x, x); close(p.y, y)
  }
})

test('a mark that is off shows how many metres', () => {
  const marks = [at(20, 30), at(80, 60), at(30, 80), { ...at(70, 20), x: 72 }]
  const fit = fitMarks(marks, RATIO)!
  const errors = marks.map(m => markError(fit, m, RATIO))
  assert.equal(Math.max(...errors), errors[3])
  assert.ok(errors[3] > 4 && errors[3] < 12)
})

test('one mark, or marks close together, line up nothing', () => {
  assert.equal(fitMarks([at(20, 30)], RATIO), null)
  assert.equal(fitMarks([at(20, 30), at(22, 30)], RATIO), null)
})

test('a walk loses the points that say nothing and keeps its corners', () => {
  const walk: Pair[] = [...Array.from({ length: 50 }, (_, i): Pair => [0, i * 0.00005]), ...Array.from({ length: 50 }, (_, i): Pair => [i * 0.00005, 0.00245])]
  const small = thin(walk)
  assert.ok(small.length <= 4)
  close(pathLength(small), pathLength(walk), 5)
  assert.ok(apart(small[0], walk[0]) === 0)
})

test('a GPX file gives its track, or its route', () => {
  assert.deepEqual(readGpx('<gpx><trk><trkseg><trkpt lat="1.5" lon="-2"><ele>3</ele></trkpt><trkpt lon="-2.1" lat="1.6"/></trkseg></trk></gpx>'), [[1.5, -2], [1.6, -2.1]])
  assert.deepEqual(readGpx("<gpx><rte><rtept lat='1' lon='2'/><rtept lat='1' lon='3'/></rte></gpx>"), [[1, 2], [1, 3]])
  assert.equal(readGpx('<gpx><wpt lat="1" lon="2"/></gpx>'), null)
  assert.equal(readGpx('not a file'), null)
})

test('the path stops at the last stop found', () => {
  const path = [0, 1, 2, 3, 4].map(x => ({ x, y: 0 })), stops = [{ x: 0, y: 1 }, { x: 2, y: 1 }, { x: 4, y: 1 }]
  assert.deepEqual(pathUntil(path, stops, 1), [{ x: 0, y: 0 }])
  assert.equal(pathUntil(path, stops, 2).length, 3)
  assert.equal(pathUntil(path, stops, 3).length, 5)
})
