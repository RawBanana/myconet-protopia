/**
 * GPS on a picture of the land. An admin stands at spots that can be seen in the picture and marks each one; from two
 * marks on, `fitMarks` finds how the picture is turned, scaled and placed, and `toPicture` puts any coordinate on it.
 * The database does the same sum for the website (`private.on_picture`, instance migration 20270328900000).
 */
/** [lat, lng] for a walked path, [x, y] in percent for a drawn one */
export type Pair = [number, number]
export interface Mark { x: number; y: number; lat: number; lng: number; acc: number }
/** x% = x + xe·(metres east) + xn·(metres north) of lat/lng, and the same for y% */
export interface Fit { lat: number; lng: number; x: number; xe: number; xn: number; y: number; ye: number; yn: number }

const NORTH = 110574
const east = (lat: number) => 111320 * Math.cos(lat * Math.PI / 180)
const metres = (o: { lat: number; lng: number }, lat: number, lng: number) => ({ e: (lng - o.lng) * east(o.lat), n: (lat - o.lat) * NORTH })

export function apart(a: Pair, b: Pair) {
  const m = metres({ lat: a[0], lng: a[1] }, b[0], b[1])
  return Math.hypot(m.e, m.n)
}

/** Marks closer together than this turn a few metres of GPS error into a badly turned map */
export const MIN_SPREAD = 60

export const spread = (marks: Mark[]) =>
  Math.max(0, ...marks.flatMap((a, i) => marks.slice(i + 1).map(b => apart([a.lat, a.lng], [b.lat, b.lng]))))

/** The best turn, scale and shift for these marks (least squares). `ratio` is the picture's width over its height. */
export function fitMarks(marks: Mark[], ratio: number): Fit | null {
  if (marks.length < 2 || !(ratio > 0) || spread(marks) < MIN_SPREAD) return null
  const o = { lat: mean(marks.map(m => m.lat)), lng: mean(marks.map(m => m.lng)) }
  // In one unit both ways (percent of the width), with y going up like north does
  const p = marks.map(m => ({ u: m.x, v: -m.y / ratio, ...metres(o, m.lat, m.lng) }))
  const u0 = mean(p.map(q => q.u)), v0 = mean(p.map(q => q.v))
  let a = 0, b = 0, size = 0
  for (const q of p) {
    a += q.e * (q.u - u0) + q.n * (q.v - v0)
    b += q.e * (q.v - v0) - q.n * (q.u - u0)
    size += q.e ** 2 + q.n ** 2
  }
  a /= size
  b /= size
  if (!Number.isFinite(a) || Math.hypot(a, b) < 1e-6) return null
  return { ...o, x: u0, xe: a, xn: -b, y: -v0 * ratio, ye: -b * ratio, yn: -a * ratio }
}

export function toPicture(fit: Fit, lat: number, lng: number): { x: number; y: number } {
  const { e, n } = metres(fit, lat, lng)
  return { x: fit.x + fit.xe * e + fit.xn * n, y: fit.y + fit.ye * e + fit.yn * n }
}
export const inPicture = (p: { x: number; y: number }) => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100

/** How far off a mark is once the picture is lined up, in metres */
export function markError(fit: Fit, m: Mark, ratio: number) {
  const p = toPicture(fit, m.lat, m.lng)
  return Math.hypot(p.x - m.x, (p.y - m.y) / ratio) / Math.hypot(fit.xe, fit.xn)
}

/** Leaves out points that don't change the path by more than `off` metres, so a long walk stays small */
export function thin(path: Pair[], off = 2): Pair[] {
  if (path.length < 3) return path
  const o = { lat: path[0][0], lng: path[0][1] }
  const p = path.map(([lat, lng]) => metres(o, lat, lng))
  const keep = new Set([0, path.length - 1])
  const todo: Pair[] = [[0, path.length - 1]]
  for (let part = todo.pop(); part; part = todo.pop()) {
    const [from, to] = part
    const a = p[from], b = p[to], dx = b.e - a.e, dy = b.n - a.n, len = dx * dx + dy * dy
    let far = 0, at = -1
    for (let i = from + 1; i < to; i++) {
      const t = len ? Math.min(1, Math.max(0, ((p[i].e - a.e) * dx + (p[i].n - a.n) * dy) / len)) : 0
      const d = Math.hypot(p[i].e - a.e - t * dx, p[i].n - a.n - t * dy)
      if (d > far) { far = d; at = i }
    }
    if (far > off) { keep.add(at); todo.push([from, at], [at, to]) }
  }
  return path.filter((_, i) => keep.has(i))
}

export const pathLength = (path: Pair[]) => path.slice(1).reduce((sum, p, i) => sum + apart(path[i], p), 0)
export const roundPath = (path: Pair[], digits: number): Pair[] => path.map(([a, b]) => [Number(a.toFixed(digits)), Number(b.toFixed(digits))])

/** The points of a GPX file (what walking apps export), in order. Null when there's no path in it. */
export function readGpx(text: string): Pair[] | null {
  const read = (tag: string) => [...text.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\s([^>]*)>`, 'g'))].flatMap(([, attrs]): Pair[] => {
    const lat = Number(/\blat\s*=\s*["']([^"']+)["']/.exec(attrs)?.[1] ?? NaN)
    const lng = Number(/\blon\s*=\s*["']([^"']+)["']/.exec(attrs)?.[1] ?? NaN)
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [[lat, lng]] : []
  })
  const walked = read('trkpt')
  const path = walked.length > 1 ? walked : read('rtept')
  return path.length > 1 ? path : null
}

/** The path as far as the last stop someone has found, so the line doesn't give the next one away */
export function pathUntil(path: { x: number; y: number }[], stops: { x: number; y: number }[], seen: number) {
  if (seen >= stops.length) return path
  let from = 0
  for (const s of stops.slice(0, seen)) {
    let best = from
    for (let i = from; i < path.length; i++) if (Math.hypot(path[i].x - s.x, path[i].y - s.y) < Math.hypot(path[best].x - s.x, path[best].y - s.y)) best = i
    from = best
  }
  return path.slice(0, from + 1)
}

const mean = (list: number[]) => list.reduce((s, n) => s + n, 0) / list.length
