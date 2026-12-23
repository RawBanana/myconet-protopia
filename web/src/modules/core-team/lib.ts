/**
 * The core team (/circles/core-team; Roux, 21 Dec 2026): each role with its lead, who can stand in, and whether it needs
 * someone on site. Tables core_roles and core_role_people; cover from public.core_cover().
 */
import { fmtDate, fmtDateRange } from '../../core/lib/format.ts'

export type RolePlace = 'on_site' | 'remote' | 'either'
export type Part = 'lead' | 'backup' | 'helps'
export interface RolePerson { profile_id: string | null; name: string; part: Part }
export interface CoreRole { id: string; name: string; what: string | null; place: RolePlace; backups_wanted: number; agreed: boolean; people: RolePerson[] }
/** A stretch when neither the lead nor a backup is on site */
export interface Gap { role_id: string; gap_from: string; gap_to: string; unsure: boolean }

export const PLACE_LABEL: Record<RolePlace, string> = { on_site: 'On site', remote: 'Remote', either: 'On site or remote' }
export const PART_LABEL: Record<Part, string> = { lead: 'Lead', backup: 'Backup', helps: 'Helps' }

/** What a role is missing, most pressing first. `lastDay`: the last day core_cover looked at */
export function warnings(role: CoreRole, gaps: Gap[], lastDay: string): { tone: 'bad' | 'attention'; text: string }[] {
  const out: { tone: 'bad' | 'attention'; text: string }[] = []
  const lead = role.people.find(p => p.part === 'lead')
  const backups = role.people.filter(p => p.part === 'backup').length
  if (!lead) out.push({ tone: 'bad', text: 'No lead yet' })
  if (backups < role.backups_wanted) {
    const n = role.backups_wanted - backups
    out.push({ tone: 'attention', text: `Needs ${n} ${backups ? 'more ' : ''}${n === 1 ? 'backup' : 'backups'}` })
  }
  if (role.place === 'on_site') {
    const mine = gaps.filter(g => g.role_id === role.id)
    const unknown = role.people.filter(p => p.part !== 'helps' && !p.profile_id).map(p => p.name)
    if (mine.some(g => g.unsure)) out.push({ tone: 'attention', text: `Can’t check cover: ${unknown.join(' and ')} ${unknown.length === 1 ? 'has' : 'have'} no account` })
    else for (const g of mine.slice(0, 2)) {
      out.push({ tone: 'bad', text: g.gap_to >= lastDay ? `Nobody on site from ${fmtDate(g.gap_from)}` : `Nobody on site ${fmtDateRange(g.gap_from, g.gap_to, { year: false })}` })
    }
  }
  return out
}
