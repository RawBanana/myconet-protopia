import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * The weekly schedule (the kitchen whiteboard): its rows (duties), standing assignments (regulars), weeks and slots.
 * instance/migrations/20270210900000_protopia_weekly_schedule.sql; the tables aren't in the generated types, so the
 * callers pass an untyped client. Reads work for anyone signed in; writes go through the signed-in person's own client,
 * and the database lets only admins and the hospitality lead change anything (private.stays_host()).
 */

export const MIGRATION = 'instance/migrations/20270210900000_protopia_weekly_schedule.sql'

export type Section = 'meal' | 'crew' | 'role'
export const SECTION_LABEL: Record<Section, string> = { meal: 'Meals', crew: 'Crew', role: 'Roles' }
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

export interface Duty {
  id: string
  name: string
  section: Section
  times: string | null
  note: string | null
  /** ISO days, 1 Monday … 7 Sunday; empty = as needed */
  days: number[]
  per_day: number
  /** People who stand in for each regular who is off or away */
  cover: number
  auto_fill: boolean
  sort: number
  active: boolean
  skills: string[]
  /** The Monday from which one person has this job for a whole week, someone else each week (null: day by day) */
  weekly_from: string | null
}
export interface Regular { id: string; duty_id: string; profile_id: string | null; name: string; days: number[]; starts_on: string | null; ends_on: string | null; note: string | null
  /** They took the job for a week themselves */
  signed_up: boolean }
export interface Slot { id: string; day: string; duty_id: string; profile_id: string | null; name: string; source: 'regular' | 'auto' | 'hand' }
export interface Week { week_start: string; status: 'draft' | 'published'; built_at: string | null; published_at: string | null }
export interface Settings { is_on: boolean; publish_dow: number; weeks_ahead: number }
export interface Here { day: string; profile_id: string | null; name: string; until: string | null }

export const DEFAULT_SETTINGS: Settings = { is_on: true, publish_dow: 6, weeks_ahead: 4 }

export function storeError(e: { code?: string; message: string }): string {
  if (e.code === 'PGRST205' || e.code === '42P01' || e.code === 'PGRST202') return `The schedule needs a database change that hasn't been applied yet (${MIGRATION}).`
  if (e.code === '42501') return 'Only admins and the hospitality lead can change the schedule.'
  return e.message
}

// ── Dates (plain YYYY-MM-DD, counted in UTC so no time zone shifts a day) ──
const toDate = (d: string) => new Date(`${d}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => { const x = toDate(d); x.setUTCDate(x.getUTCDate() + n); return iso(x) }
/** ISO day of the week, 1 Monday … 7 Sunday */
export const isoDow = (d: string) => ((toDate(d).getUTCDay() + 6) % 7) + 1
export const mondayOf = (d: string) => addDays(d, 1 - isoDow(d))
export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i))
export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toDate(v).getTime())

/** Today where the community is */
export function todayIn(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  } catch { return iso(new Date()) }
}

/** "Mon Wed Fri", "Every day", "Weekdays", "As needed" */
export function daysLabel(days: number[]): string {
  const ds = [...new Set(days)].sort()
  if (!ds.length) return 'As needed'
  if (ds.length === 7) return 'Every day'
  if (ds.join() === '1,2,3,4,5') return 'Weekdays'
  if (ds.join() === '6,7') return 'Weekends'
  return ds.map(d => DAY_SHORT[d - 1]).join(' ')
}

/** Names typed in a cell ("Theo, Felix & Noor") */
export function splitNames(text: string): string[] {
  return [...new Set(text.split(/[,\n&+]|\band\b/i).map(s => s.trim().replace(/\s+/g, ' ')).filter(s => s.length > 0 && s.length <= 60))]
}

const DUTY_COLUMNS = 'id, name, section, times, note, days, per_day, cover, auto_fill, sort, active, skills, weekly_from'

export async function readSettings(db: SupabaseClient): Promise<Settings> {
  const { data, error } = await db.from('schedule_settings').select('is_on, publish_dow, weeks_ahead').eq('id', true).maybeSingle()
  if (error) throw new Error(storeError(error))
  return data ? { is_on: !!data.is_on, publish_dow: Number(data.publish_dow), weeks_ahead: Number(data.weeks_ahead) } : DEFAULT_SETTINGS
}

export async function readDuties(db: SupabaseClient): Promise<Duty[]> {
  const { data, error } = await db.from('schedule_duties').select(DUTY_COLUMNS).order('sort').order('name')
  if (error) throw new Error(storeError(error))
  return (data ?? []) as Duty[]
}

const REGULAR_COLUMNS = 'id, duty_id, profile_id, name, days, starts_on, ends_on, note, signed_up'

/** From this week on: a week's sign-up that is over isn't read */
export async function readRegulars(db: SupabaseClient, from: string): Promise<Regular[]> {
  const { data, error } = await db.from('schedule_regulars').select(REGULAR_COLUMNS).or(`ends_on.is.null,ends_on.gt.${from}`).order('created_at')
  if (error) throw new Error(storeError(error))
  return (data ?? []) as Regular[]
}

export async function readWeek(db: SupabaseClient, monday: string): Promise<{ week: Week | null; slots: Slot[] }> {
  const [w, s] = await Promise.all([
    db.from('schedule_weeks').select('week_start, status, built_at, published_at').eq('week_start', monday).maybeSingle(),
    db.from('schedule_slots').select('id, day, duty_id, profile_id, name, source').eq('week_start', monday).order('name'),
  ])
  if (w.error) throw new Error(storeError(w.error))
  if (s.error) throw new Error(storeError(s.error))
  return { week: (w.data as Week | null) ?? null, slots: (s.data ?? []) as Slot[] }
}

export async function readWeeks(db: SupabaseClient, from: string, to: string): Promise<Week[]> {
  const { data, error } = await db.from('schedule_weeks').select('week_start, status, built_at, published_at')
    .gte('week_start', from).lte('week_start', to).order('week_start')
  if (error) throw new Error(storeError(error))
  return (data ?? []) as Week[]
}

export async function readOnSite(db: SupabaseClient, from: string, to: string): Promise<Here[]> {
  const { data, error } = await db.rpc('schedule_on_site', { p_from: from, p_to: to })
  if (error) throw new Error(storeError(error))
  return (data ?? []) as Here[]
}

// ── Changes (the person's own client: the database checks they're on the team) ──
async function rpc(db: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(storeError(error))
  return data
}

export const buildWeek = (db: SupabaseClient, monday: string, from?: string) =>
  rpc(db, 'schedule_build', { p_week: monday, p_from: from ?? null }) as Promise<number>
export const publishWeek = (db: SupabaseClient, monday: string, published: boolean) =>
  rpc(db, 'schedule_publish', { p_week: monday, p_published: published })
export const setCell = (db: SupabaseClient, day: string, dutyId: string, names: string[]) =>
  rpc(db, 'schedule_set_cell', { p_day: day, p_duty: dutyId, p_names: names })

/** The person who asks takes a job for that week, on the days still open, or gives it back (the database decides) */
export const signUp = (db: SupabaseClient, monday: string, dutyId: string, on: boolean) =>
  rpc(db, 'schedule_sign_up', { p_duty: dutyId, p_week: monday, p_on: on }) as Promise<number>

/** From that week on one person has it for the whole week, not day by day */
export const isWeekly = (d: Pick<Duty, 'weekly_from'>, week: string) => !!d.weekly_from && week >= d.weekly_from

/**
 * A change in one cell of a job for the week, carried through the days that are left: who comes off is replaced by who
 * goes on, where they were; someone extra goes where there's a place. Nobody is put on a day they aren't free (`free`).
 */
export function swapWeek(d: Duty, week: string, today: string, day: string, names: string[], slots: Slot[], sizes: Record<string, number>, free: (day: string) => string[]): { day: string; names: string[] }[] {
  const on = (x: string) => slots.filter(s => s.duty_id === d.id && s.day === x).map(s => s.name)
  const before = on(day), off = before.filter(n => !names.includes(n)), add = names.filter(n => !before.includes(n))
  const out: { day: string; names: string[] }[] = []
  weekDays(week).forEach((x, i) => {
    if (x === day) return void out.push({ day: x, names })
    if (x < today || !d.days.includes(i + 1)) return
    const now = on(x), can = free(x), next: string[] = []
    for (const n of now) {
      const k = off.indexOf(n)
      if (k < 0) next.push(n)
      // Who takes over isn't free that day: it stays as it is
      else if (add[k] && !can.includes(add[k])) next.push(n)
      else if (add[k]) next.push(add[k])
    }
    for (const n of add.slice(off.length)) if (can.includes(n) && next.length < seatsOf(d, sizes)) next.push(n)
    const list = [...new Set(next)]
    if (list.length !== now.length || list.some(n => !now.includes(n))) out.push({ day: x, names: list })
  })
  return out
}

export interface WeekJob {
  /** The sign-up is mine */
  mine: boolean
  /** Days from today on with a place nobody has */
  open: string[]
}

/** A job for the week, as one person sees it; null when this duty goes day by day that week */
export function weekJob(d: Duty, week: string, today: string, slots: Slot[], regulars: Regular[], sizes: Record<string, number>, me: string): WeekJob | null {
  if (!isWeekly(d, week)) return null
  const days = weekDays(week)
  return {
    mine: days[6] >= today && regulars.some(r => r.duty_id === d.id && r.signed_up && r.profile_id === me && !!r.starts_on && r.starts_on <= days[6] && (!r.ends_on || (r.ends_on > days[0] && r.ends_on > today))),
    open: days.filter((day, i) => day >= today && d.days.includes(i + 1) && slots.filter(s => s.day === day && s.duty_id === d.id).length < seatsOf(d, sizes)),
  }
}

export interface DutyInput { id?: string; name: string; section: Section; times: string | null; note: string | null; days: number[]; per_day: number; cover: number; auto_fill: boolean; sort: number; active: boolean; skills: string[]; weekly_from?: string | null }

export function cleanDuty(b: Record<string, unknown>): DutyInput | string {
  const name = String(b.name ?? '').trim()
  if (!name || name.length > 60) return 'Give the duty a name (up to 60 characters).'
  const section = (['meal', 'crew', 'role'] as const).find(s => s === b.section) ?? 'role'
  const days = Array.isArray(b.days) ? [...new Set(b.days.map(Number).filter(d => d >= 1 && d <= 7))].sort() : []
  const per = Math.round(Number(b.per_day ?? 1))
  if (!(per >= 0 && per <= 20)) return 'People a day: 0 to 20.'
  const text = (v: unknown, max: number) => { const t = String(v ?? '').trim(); return t ? t.slice(0, max) : null }
  return {
    ...(typeof b.id === 'string' && b.id ? { id: b.id } : {}),
    name, section, days, per_day: per,
    cover: Math.min(10, Math.max(0, Math.round(Number(b.cover ?? 1)) || 0)),
    times: text(b.times, 60), note: text(b.note, 300),
    auto_fill: !!b.auto_fill, active: b.active === undefined ? true : !!b.active,
    sort: Number.isFinite(Number(b.sort)) ? Math.round(Number(b.sort)) : 100,
    skills: Array.isArray(b.skills) ? b.skills.map(s => String(s).trim().toLowerCase()).filter(Boolean).slice(0, 10) : [],
    ...(b.weekly_from === undefined ? {} : { weekly_from: isDay(b.weekly_from) ? mondayOf(b.weekly_from) : null }),
  }
}

export async function saveDuty(db: SupabaseClient, d: DutyInput, by: string): Promise<Duty> {
  const row = { ...d, updated_at: new Date().toISOString(), updated_by: by }
  const q = d.id ? db.from('schedule_duties').update(row).eq('id', d.id) : db.from('schedule_duties').insert(row)
  const { data, error } = await q.select(DUTY_COLUMNS).single()
  if (error) throw new Error(storeError(error))
  return data as Duty
}

export async function deleteDuty(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('schedule_duties').delete().eq('id', id)
  if (error) throw new Error(storeError(error))
}

export async function saveRegular(db: SupabaseClient, r: { duty_id: string; name: string; days: number[]; profile_id: string | null }, by: string): Promise<Regular> {
  const { data, error } = await db.from('schedule_regulars').insert({ ...r, updated_by: by })
    .select(REGULAR_COLUMNS).single()
  if (error) throw new Error(storeError(error))
  return data as Regular
}

export async function deleteRegular(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('schedule_regulars').delete().eq('id', id)
  if (error) throw new Error(storeError(error))
}

export async function saveSettings(db: SupabaseClient, s: Settings, by: string): Promise<void> {
  const { error } = await db.from('schedule_settings').update({ ...s, updated_at: new Date().toISOString(), updated_by: by }).eq('id', true)
  if (error) throw new Error(storeError(error))
}

/** A profile for a name typed for a regular: someone on site with that board name or first name */
export async function profileForName(db: SupabaseClient, name: string, today: string): Promise<string | null> {
  const here = await readOnSite(db, today, addDays(today, 13)).catch(() => [] as Here[])
  return here.find(h => h.profile_id && h.name.toLowerCase() === name.toLowerCase())?.profile_id ?? null
}

// ── Days off (anyone: a cook's Christmas): not put on anything, their regular duties covered from who's on site ──
/** off: here but not on the schedule · away: not on site at all (Carnival) */
export type OffKind = 'off' | 'away'
export interface DayOff { id: string; profile_id: string | null; name: string; kind: OffKind; starts_on: string; ends_on: string; note: string | null }

/** Days off that touch from…to (both days included) */
export async function readDaysOff(db: SupabaseClient, from: string, to: string): Promise<DayOff[]> {
  const { data, error } = await db.from('schedule_days_off').select('id, profile_id, name, kind, starts_on, ends_on, note')
    .lte('starts_on', to).gte('ends_on', from).order('starts_on')
  if (error) throw new Error(storeError(error))
  return (data ?? []) as DayOff[]
}

export async function saveDayOff(db: SupabaseClient, o: { name: string; profile_id: string | null; kind: OffKind; starts_on: string; ends_on: string; note: string | null }, by: string): Promise<DayOff> {
  const { data, error } = await db.from('schedule_days_off').insert({ ...o, created_by: by })
    .select('id, profile_id, name, kind, starts_on, ends_on, note').single()
  if (error) throw new Error(storeError(error))
  return data as DayOff
}

export async function deleteDayOff(db: SupabaseClient, id: string): Promise<DayOff | null> {
  const { data, error } = await db.from('schedule_days_off').delete().eq('id', id).select('id, profile_id, name, kind, starts_on, ends_on, note').maybeSingle()
  if (error) throw new Error(storeError(error))
  return (data as DayOff | null) ?? null
}

/** Is this name off on that day? */
export const isOff = (off: DayOff[], day: string, name: string, profileId?: string | null) =>
  off.some(o => day >= o.starts_on && day <= o.ends_on && ((profileId && o.profile_id === profileId) || o.name.toLowerCase() === name.toLowerCase()))

/** The Mondays of the weeks a span touches (at most `max`) */
export function mondaysBetween(from: string, to: string, max = 12): string[] {
  const out: string[] = []
  for (let m = mondayOf(from); m <= to && out.length < max; m = addDays(m, 7)) out.push(m)
  return out
}

// ── Stay types and each person's own word (20270210900200): who the rota may put on what ──
export const STAY_TYPES = ['team', 'staff', 'volunteer', 'apprentice', 'digital_nomad', 'guest', 'event'] as const
export type StayType = (typeof STAY_TYPES)[number]
export const STAY_TYPE_LABEL: Record<StayType, string> = {
  team: 'Team', staff: 'Staff', volunteer: 'Volunteer', apprentice: 'Apprentice', digital_nomad: 'Digital nomad', guest: 'Guest', event: 'Event',
}
export interface TypeRule { stay_type: StayType; in_rota: boolean; max_per_week: number | null; sections: Section[]; light: boolean; note: string | null
  /** Hours a week this kind of stay gives (the week plan's hours; a person's own or their stay's number wins) */
  hours_per_week?: number | null }
/** Someone on site on a day: their type and where it comes from, the rule that applies, and their own settings */
export interface PersonOn {
  profile_id: string; name: string; until: string | null
  /** No fixed end: `until` is the latest they'd leave */
  ongoing: boolean; has_stay: boolean; stay_type: StayType
  type_set: 'person' | 'stay' | 'guessed' | 'no_stay'
  in_rota: boolean; max_per_week: number | null; own_in_rota: boolean | null; own_max: number | null; board_name: string | null
  /** Light rota: used only after everyone else */
  light: boolean; own_light: boolean | null
  /** Kinds of slot they take (meal, crew, role), and their own choice over the type's */
  sections: Section[]; own_sections: Section[] | null
  /** Duties (by name) they get only when nobody else can */
  avoid_duties: string[]
  /** Here on that day. False: away, or not one of their weekdays; `back` is their next day here, if it's within a month */
  here: boolean; back: string | null
  /** Weekdays they're here, 1 Monday to 7 Sunday (staff from Monday to Friday); null: every day */
  here_days: number[] | null
}

export async function readTypeRules(db: SupabaseClient): Promise<TypeRule[]> {
  const { data, error } = await db.from('schedule_type_rules').select('stay_type, in_rota, max_per_week, sections, light, note, hours_per_week')
  if (error) throw new Error(storeError(error))
  const rows = (data ?? []) as TypeRule[]
  return STAY_TYPES.map(t => rows.find(r => r.stay_type === t)).filter((r): r is TypeRule => !!r)
}

export async function saveTypeRule(db: SupabaseClient, r: TypeRule, by: string): Promise<void> {
  const { error } = await db.from('schedule_type_rules').upsert({ ...r, updated_at: new Date().toISOString(), updated_by: by })
  if (error) throw new Error(storeError(error))
}

/** Everyone with a stay that day, also who is away (here: false), so anyone's settings can be changed any day */
export async function readPeopleOn(db: SupabaseClient, day: string): Promise<PersonOn[]> {
  const { data, error } = await db.rpc('schedule_people_on', { p_day: day, p_all: true })
  if (error) throw new Error(storeError(error))
  return (data ?? []) as PersonOn[]
}

export interface PersonRule {
  profile_id: string; stay_type: StayType | null; in_rota: boolean | null; max_per_week: number | null; board_name: string | null
  light: boolean | null; sections: Section[] | null; avoid_duties: string[] | null
  /** Left out: their weekdays stay as they are */
  here_days?: number[] | null
}

export async function savePerson(db: SupabaseClient, p: PersonRule, by: string): Promise<void> {
  const { error } = await db.from('schedule_people').upsert({ ...p, updated_at: new Date().toISOString(), updated_by: by })
  if (error) throw new Error(storeError(error))
}

const asType = (v: unknown): StayType | null => (STAY_TYPES as readonly string[]).includes(String(v)) ? v as StayType : null
const asMax = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Math.round(Number(v)); return n >= 0 && n <= 50 ? n : null
}

export function cleanTypeRule(b: Record<string, unknown>): TypeRule | string {
  const t = asType(b.stay_type)
  if (!t) return 'Which stay type?'
  const sections = Array.isArray(b.sections) ? b.sections.filter((s): s is Section => s === 'meal' || s === 'crew' || s === 'role') : ['meal', 'crew'] as Section[]
  return { stay_type: t, in_rota: !!b.in_rota, max_per_week: asMax(b.max_per_week), sections, light: !!b.light, note: String(b.note ?? '').trim().slice(0, 300) || null, hours_per_week: asHours(b.hours_per_week) }
}

const avoidList = (v: unknown): string[] | null => {
  if (!Array.isArray(v)) return null
  const list = [...new Set(v.map(x => String(x).trim().slice(0, 60)).filter(Boolean))].slice(0, 20)
  return list.length ? list : null
}

/** No day or all seven is every day: null */
export const cleanHereDays = (v: unknown): number[] | null => {
  const days = Array.isArray(v) ? [...new Set(v.map(Number).filter(d => Number.isInteger(d) && d >= 1 && d <= 7))].sort() : []
  return days.length && days.length < 7 ? days : null
}

export function cleanPerson(b: Record<string, unknown>): PersonRule | string {
  if (typeof b.profile_id !== 'string' || !b.profile_id) return 'Who?'
  const board = String(b.board_name ?? '').trim()
  return {
    profile_id: b.profile_id, stay_type: asType(b.stay_type),
    in_rota: b.in_rota === true ? true : b.in_rota === false ? false : null,
    max_per_week: asMax(b.max_per_week), board_name: board ? board.slice(0, 30) : null,
    light: b.light === true ? true : b.light === false ? false : null,
    sections: Array.isArray(b.sections) ? [...new Set(b.sections.filter((x): x is Section => x === 'meal' || x === 'crew' || x === 'role'))] : null,
    avoid_duties: avoidList(b.avoid_duties),
    ...('here_days' in b ? { here_days: cleanHereDays(b.here_days) } : {}),
  }
}

export async function setOngoing(db: SupabaseClient, profileId: string, ongoing: boolean): Promise<void> {
  const { error } = await db.rpc('stay_set_ongoing', { p_profile: profileId, p_ongoing: ongoing })
  if (error) throw new Error(storeError(error))
}

// ── Time away for oneself, and the kitchen's numbers (20270210900400) ──
export interface Headcount { day: string; adults: number; children: number; vegetarian: number; vegan: number; gluten_free: number; dairy_free?: number; other_diet: number; allergies: number; no_answer: number }
export interface FoodNeed { name: string; diet: string[]; diet_other: string | null; allergies: string | null }

export async function readHeadcount(db: SupabaseClient, from: string, to: string): Promise<Headcount[]> {
  const { data, error } = await db.rpc('schedule_headcount', { p_from: from, p_to: to })
  if (error) throw new Error(storeError(error))
  return (data ?? []) as Headcount[]
}

/** Who needs what by name on a day: only for the kitchen, the team and that day's cooks (the database decides) */
export async function readFood(db: SupabaseClient, day: string): Promise<FoodNeed[]> {
  const { data, error } = await db.rpc('schedule_food', { p_day: day })
  if (error) throw new Error(storeError(error))
  return (data ?? []) as FoodNeed[]
}

export async function addMyAway(db: SupabaseClient, from: string, to: string, note: string | null): Promise<string> {
  const { data, error } = await db.rpc('schedule_my_away', { p_from: from, p_to: to, p_note: note })
  if (error) throw new Error(storeError(error))
  return String(data)
}

export async function cancelMyAway(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.rpc('schedule_my_away_cancel', { p_id: id })
  if (error) throw new Error(storeError(error))
}

const DIET_WORD: Record<string, string> = { vegetarian: 'vegetarian', vegan: 'vegan', gluten_free: 'gluten-free', dairy_free: 'dairy-free', other: 'other diet' }
/** "2 vegan · 1 gluten-free · 1 allergy" */
export function dietLine(h: Headcount): string {
  const parts = [
    h.vegetarian && `${h.vegetarian} ${DIET_WORD.vegetarian}`, h.vegan && `${h.vegan} ${DIET_WORD.vegan}`,
    h.gluten_free && `${h.gluten_free} ${DIET_WORD.gluten_free}`, h.dairy_free && `${h.dairy_free} ${DIET_WORD.dairy_free}`, h.other_diet && `${h.other_diet} ${DIET_WORD.other}`,
    h.allergies && `${h.allergies} ${h.allergies === 1 ? 'allergy' : 'allergies'}`,
  ].filter(Boolean)
  return parts.join(' · ')
}
export const dietWords = (f: FoodNeed) =>
  [...f.diet.filter(d => d !== 'none' && d !== 'other').map(d => DIET_WORD[d] ?? d), ...(f.diet_other ? [f.diet_other] : [])].join(', ')

// ── Planning the week: hands, hours, crews pointed at the order of events ───────
export interface PlanDay { day: string; here: number; hands: number; hours: number; essential: number; free: number; arriving: string[]; leaving: string[] }
export interface PlanCrew {
  duty_id: string; name: string; size: number | null; per_day: number; hours: number; days: number[]; note: string | null
  step_id: string | null; step: string | null; state: string | null; initiative_id: string | null; project: string | null; suggested: number
}
export interface PlanPerson {
  profile_id: string; name: string; type: StayType; hours: number; source: 'person' | 'stay' | 'type' | 'none'
  /** Hours a week on their stay (what they signed up for), and meal and crew hours they already have this week */
  signed_up?: number | null; given?: number
}
/** Which hours the rota plans people at: the fuller of their stay's and their type's (they can ask for less), or what they signed up for */
export type HoursBasis = 'fuller' | 'signed_up'
export interface PlanStep { id: string; title: string; state: string; initiative_id: string | null }
export interface WeekPlan {
  week: string; status: string | null; people: PlanPerson[]; hours_basis?: HoursBasis
  days: PlanDay[]; free_a_day: number; crews: PlanCrew[]; steps: PlanStep[]
}
export interface ReviewRow { duty_id: string; name: string; section: string; seats: number; filled: number; hours: number; step: string | null; project: string | null; tasks_done: number | null }
export interface WeekReview { week: string; crews: ReviewRow[] }

export async function readWeekPlan(db: SupabaseClient, monday: string): Promise<WeekPlan | null> {
  const { data, error } = await db.rpc('schedule_week_plan', { p_week: monday })
  if (error) { if (error.code === '42501' || error.code === 'PGRST202') return null; throw new Error(storeError(error)) }
  return data as WeekPlan
}

export async function readWeekReview(db: SupabaseClient, monday: string): Promise<WeekReview | null> {
  const { data, error } = await db.rpc('schedule_week_review', { p_week: monday })
  if (error) { if (error.code === '42501' || error.code === 'PGRST202') return null; throw new Error(storeError(error)) }
  return data as WeekReview
}

/** A crew's size for one week (null = back to its usual number), and what the time is for */
export const setCrewWeek = (db: SupabaseClient, monday: string, dutyId: string, size: number | null, stepId: string | null, note: string | null) =>
  rpc(db, 'schedule_crew_set', { p_week: monday, p_duty: dutyId, p_size: size, p_step: stepId, p_initiative: null, p_note: note })

export function cleanCrewWeek(b: Record<string, unknown>): { week: string; duty_id: string; size: number | null; step_id: string | null; note: string | null } | string {
  if (!isDay(b.week)) return 'Which week?'
  if (typeof b.duty_id !== 'string' || !b.duty_id) return 'Which crew?'
  const size = b.size === null || b.size === '' || b.size === undefined ? null : Number(b.size)
  if (size !== null && (!Number.isInteger(size) || size < 0 || size > 6)) return 'A crew is 0 to 6 people'
  const step = typeof b.step_id === 'string' && b.step_id ? b.step_id : null
  const note = String(b.note ?? '').trim().slice(0, 200) || null
  return { week: mondayOf(b.week), duty_id: b.duty_id, size, step_id: step, note }
}

/** Hours a crew gets in a week at a size: seats × days it runs × hours a seat */
export function crewHours(c: Pick<PlanCrew, 'hours' | 'days'>, size: number): number {
  return Math.round(size * c.days.length * c.hours * 10) / 10
}

const h1 = (n: number) => Math.round(n * 10) / 10

/** A week's hours, each of them once: what people can give, what the meals and the cleaning take, what the crews take
 *  (also a crew at its usual number), and what's left; below zero is too much. In all and for each day */
export interface PlanHours { give: number; meals: number; crews: number; left: number }
export function planHours(plan: Pick<WeekPlan, 'days' | 'crews'>): PlanHours & { days: PlanHours[] } {
  const days = plan.days.map((d, i) => {
    const give = Number(d.hours), meals = Number(d.essential)
    const crews = plan.crews.reduce((t, c) => t + (c.days.includes(i + 1) ? (c.size ?? c.per_day) * Number(c.hours) : 0), 0)
    return { give: h1(give), meals: h1(meals), crews: h1(crews), left: h1(give - meals - crews) }
  })
  const sum = (k: keyof PlanHours) => h1(days.reduce((t, d) => t + d[k], 0))
  return { give: sum('give'), meals: sum('meals'), crews: sum('crews'), left: sum('left'), days }
}

/** Someone's week: the days they're here and not off, and the hours that makes (a day is a seventh of their full week) */
export function personWeek(p: Pick<PlanPerson, 'profile_id' | 'name' | 'hours' | 'given'>, days: string[], onSite: Here[], off: DayOff[]) {
  const mine = onSite.filter(h => h.profile_id === p.profile_id || h.name.toLowerCase() === p.name.toLowerCase())
  const here = days.filter(d => mine.some(h => h.day === d) && !isOff(off, d, p.name, p.profile_id))
  const hours = h1(Number(p.hours) * here.length / 7), given = h1(Number(p.given ?? 0))
  return { days: here.length, hours, given, over: Math.max(0, h1(given - hours)) }
}

/** Crew sizes set for one week, by duty (anyone signed in reads them, so open seats show on the board) */
export async function readCrewSizes(db: SupabaseClient, monday: string): Promise<Record<string, number>> {
  const { data, error } = await db.from('schedule_crew_weeks').select('duty_id, size').eq('week_start', monday)
  if (error) { if (error.code === '42P01' || error.code === 'PGRST205') return {}; throw new Error(storeError(error)) }
  return Object.fromEntries((data ?? []).map(r => [r.duty_id as string, r.size as number]))
}

/** Seats a duty has in a week: the week's crew size, else its usual number a day */
export const seatsOf = (d: Pick<Duty, 'id' | 'per_day'>, sizes: Record<string, number>) => sizes[d.id] ?? d.per_day

/** Hours a week, 0 to 60 (null: not set) */
export function asHours(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Math.round(Number(v) * 10) / 10
  return Number.isFinite(n) && n >= 0 && n <= 60 ? n : null
}

/** One person's own hours a week for the plan (null: from their stay, else their type) */
export async function savePersonHours(db: SupabaseClient, profileId: string, hours: number | null, by: string): Promise<void> {
  const { error } = await db.from('schedule_people').upsert({ profile_id: profileId, hours_per_week: hours, updated_at: new Date().toISOString(), updated_by: by }, { onConflict: 'profile_id' })
  if (error) throw new Error(storeError(error))
}

export async function saveHoursBasis(db: SupabaseClient, basis: HoursBasis, by: string): Promise<void> {
  const { error } = await db.from('schedule_settings').update({ hours_basis: basis, updated_at: new Date().toISOString(), updated_by: by }).eq('id', true)
  if (error) throw new Error(storeError(error))
}
