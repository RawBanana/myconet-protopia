/**
 * Traffic lights (/lights; Roux, 29 Dec 2026). Pure functions, no database.
 * Tables: brain_lights, brain_light_marks (instance/migrations/20270420900000_protopia_traffic_lights.sql).
 */
export type Color = 'red' | 'amber' | 'green' | 'off'
export type Part = 'incubator' | 'stays' | 'daily' | 'work' | 'people' | 'year' | 'money' | 'portal'
export type How = 'counted' | 'number' | 'tick' | 'circle'

/** In the order they stand on the page: the incubator is what matters most right now */
export const PARTS: { key: Part; name: string }[] = [
  { key: 'incubator', name: 'Incubator' }, { key: 'stays', name: 'Guests and stays' }, { key: 'daily', name: 'Daily life' }, { key: 'work', name: 'Work and projects' },
  { key: 'people', name: 'People and roles' }, { key: 'year', name: 'Events' }, { key: 'money', name: 'Money' }, { key: 'portal', name: 'The portal' },
]
export const COLORS: Color[] = ['red', 'amber', 'green', 'off']
export const COLOR_LABEL: Record<Color, string> = { red: 'Act now', amber: 'Needs a look', green: 'On track', off: 'No light yet' }

export interface Limits { better: 'up' | 'down'; green: number | null; amber: number | null }
export interface Light extends Limits {
  key: string; how: How; measure: string | null; part: Part; circles: string[]; label: string; hint: string | null; unit: string
  every_days: number | null; starts_on: string | null; main: boolean; admin_only: boolean; suggested: boolean; is_on: boolean
  link: string | null; value: number | null; day: string | null; before: number | null; before_day: string | null
}
export const CIRCLE_KEYS = ['circle_led', 'circle_late', 'circle_unowned', 'circle_stuck'] as const
export type CircleKey = (typeof CIRCLE_KEYS)[number]
export type CircleRow = { slug: string; name: string } & Record<CircleKey, number>
export interface Board { today: string; lights: Light[]; rules: Light[]; circles: CircleRow[] }

/** Why a light is off */
export type Off = 'early' | 'unmeasured' | 'unticked' | 'old' | 'nolimits'
export interface State { color: Color; off?: Off }

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)

export function colorOf(v: number, l: Limits): Color {
  if (l.green == null) return 'off'
  const amber = l.amber ?? l.green
  if (l.better === 'up') return v >= l.green ? 'green' : v >= amber ? 'amber' : 'red'
  return v <= l.green ? 'green' : v <= amber ? 'amber' : 'red'
}

/** The colour now. Anything that isn't known is off, never a guess: a number nobody gave, an old one, or one without limits */
export function stateOf(l: Light, today: string): State {
  if (l.starts_on && l.starts_on > today) return { color: 'off', off: 'early' }
  const age = l.day ? daysBetween(l.day, today) : null
  if (l.how === 'tick') {
    if (age == null || !l.every_days) return { color: 'off', off: 'unticked' }
    return { color: age <= l.every_days ? 'green' : age <= l.every_days * 2 ? 'amber' : 'red' }
  }
  if (l.value == null || age == null) return { color: 'off', off: 'unmeasured' }
  // Counted every hour: two days without a reading means the counting stopped
  if (age > (l.how === 'counted' ? 2 : l.every_days ?? 400)) return { color: 'off', off: 'old' }
  if (l.green == null) return { color: 'off', off: 'nolimits' }
  return { color: colorOf(l.value, l) }
}

export type Lit = Light & { state: State }
export const lit = (lights: Light[], today: string): Lit[] => lights.map(l => ({ ...l, state: stateOf(l, today) }))

const worst = (list: Color[]): Color => COLORS.find(c => c !== 'off' && list.includes(c)) ?? 'off'

/** The colour of a whole part: the worst of its main lights that are on; without one, the worst of the others. Never green over a red */
export function partColor(list: Lit[]): Color {
  const main = worst(list.filter(l => l.main).map(l => l.state.color))
  const all = worst(list.map(l => l.state.color))
  return main === 'off' ? all : main === 'green' && all === 'red' ? 'amber' : main
}
export const tally = (colors: Color[]): Record<Color, number> => ({ red: 0, amber: 0, green: 0, off: 0, ...Object.fromEntries(COLORS.map(c => [c, colors.filter(x => x === c).length])) })

/** Each part that has a light, with its colour and counts */
export function parts(list: Lit[]): { key: Part; name: string; color: Color; n: Record<Color, number>; lights: Lit[] }[] {
  return PARTS.flatMap(p => {
    const lights = list.filter(l => l.part === p.key).sort((a, b) => COLORS.indexOf(a.state.color) - COLORS.indexOf(b.state.color) || Number(b.main) - Number(a.main))
    return lights.length ? [{ ...p, color: partColor(lights), n: tally(lights.map(l => l.state.color)), lights }] : []
  })
}

/** One circle's own four lights */
export function circleLights(c: CircleRow, rules: Light[]): { rule: Light; key: CircleKey; value: number; color: Color }[] {
  return CIRCLE_KEYS.flatMap(key => {
    const rule = rules.find(r => r.key === key && r.is_on)
    return rule ? [{ rule, key, value: c[key], color: colorOf(c[key], rule) }] : []
  })
}
export const circleColor = (c: CircleRow, rules: Light[]): Color => worst(circleLights(c, rules).map(x => x.color))

/** A light belongs to the circles it names; with no circle chosen everything shows */
export const forCircles = <T extends { circles: string[] }>(list: T[], chosen: string[]): T[] => (chosen.length ? list.filter(l => l.circles.some(c => chosen.includes(c))) : list)

const num = (n: number) => new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(n)
export const withUnit = (n: number, unit: string) => `${num(n)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`

/** "Green from 60%, amber from 40%", "Green at 0, amber up to 2", "Green up to 5, amber up to 15" */
export function limitWords(l: Limits & { unit: string; how: How; every_days: number | null }): string {
  if (l.how === 'tick') return l.every_days ? `Every ${l.every_days === 1 ? 'day' : `${l.every_days} days`}` : ''
  if (l.green == null) return 'No limits yet'
  const g = withUnit(l.green, l.unit), a = l.amber == null || l.amber === l.green ? null : withUnit(l.amber, l.unit)
  if (l.better === 'up') return `Green from ${g}${a ? `, amber from ${a}` : ''}`
  return `Green ${l.green === 0 ? 'at 0' : `up to ${g}`}${a ? `, amber up to ${a}` : ''}`
}

/** What's wrong with limits someone typed, or null */
export function limitsWrong(green: number | null, amber: number | null, better: 'up' | 'down'): string | null {
  if (green == null) return amber == null ? null : 'Say from where it’s green too.'
  if (amber == null) return null
  if (better === 'up' ? amber > green : amber < green) return better === 'up' ? 'Amber has to start below green.' : 'Amber has to go further than green.'
  return null
}

/** The numbers as the database sends them, made safe: numeric columns can arrive as text */
export function readBoard(raw: unknown): Board | null {
  const b = raw as Board | null
  if (!b?.lights) return null
  const n = (v: unknown) => (v == null ? null : Number(v))
  const light = (l: Light): Light => ({ ...l, value: n(l.value), before: n(l.before), green: n(l.green), amber: n(l.amber), circles: l.circles ?? [] })
  return { today: b.today, lights: b.lights.map(light), rules: b.rules.map(light), circles: b.circles }
}
