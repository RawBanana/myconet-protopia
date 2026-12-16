import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * WhatsApp contacts: everyone who has messaged the number (added by a database trigger on each inbound message), with
 * labels from a shared list. Portal applicants are matched by phone number (stay_contacts.phone) when read.
 */

export interface ContactStay {
  id: string
  ref: string
  stage: string
  check_in: string | null
  check_out: string | null
  name: string
}

export interface Contact {
  phone: string
  name: string | null
  whatsapp_name: string | null
  labels: string[]
  note: string | null
  first_seen_at: string
  last_seen_at: string
  messages_in: number
  stays: ContactStay[]
}

export interface ContactLabel { name: string; color: string | null; by_team: boolean }

export const CONTACTS_MIGRATION = 'instance/migrations/20270131900000_protopia_whatsapp_contacts.sql'

/** Digits only, as WhatsApp gives a number */
export const digits = (phone: string) => phone.replace(/[^0-9]/g, '')

export function cleanLabel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const s = raw.replace(/\s+/g, ' ').trim().slice(0, 40)
  return s || null
}

export function cleanLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const r of raw) {
    const l = cleanLabel(r)
    if (l && !out.some(o => o.toLowerCase() === l.toLowerCase())) out.push(l)
    if (out.length >= 20) break
  }
  return out
}

function friendly(e: { code?: string; message?: string }): Error {
  if (e.code === '42P01' || e.code === 'PGRST205') return new Error(`Contacts need a database change first (${CONTACTS_MIGRATION}).`)
  return new Error(e.message || 'Could not read contacts.')
}

type StayRow = {
  phone: string | null
  stay_people: {
    first_name: string; last_name: string | null
    stays: { id: string; ref: string; stage: string; check_in: string | null; check_out: string | null } | null
  } | null
}

/** Portal applicants (any stay) whose phone matches, keyed by digits */
async function staysByPhone(db: SupabaseClient, phones: string[]): Promise<Map<string, ContactStay[]>> {
  const map = new Map<string, ContactStay[]>()
  if (!phones.length) return map
  const { data, error } = await db
    .from('stay_contacts')
    .select('phone, stay_people(first_name, last_name, stays(id, ref, stage, check_in, check_out))')
    .in('phone', phones.map(p => `+${p}`))
  if (error) return map // stays module off or not set up: contacts still work
  for (const r of (data ?? []) as unknown as StayRow[]) {
    const s = r.stay_people?.stays
    if (!r.phone || !s) continue
    const key = digits(r.phone)
    const name = [r.stay_people?.first_name, r.stay_people?.last_name].filter(Boolean).join(' ')
    const list = map.get(key) ?? []
    if (!list.some(x => x.id === s.id)) list.push({ ...s, name })
    map.set(key, list)
  }
  for (const list of map.values()) list.sort((a, b) => (b.check_in ?? '').localeCompare(a.check_in ?? ''))
  return map
}

const COLS = 'phone, whatsapp_name, name_by_team, labels, note, first_seen_at, last_seen_at, messages_in'

type ContactRow = Omit<Contact, 'name' | 'stays'> & { name_by_team: string | null }

export async function readContacts(db: SupabaseClient): Promise<{ contacts: Contact[]; labels: ContactLabel[] }> {
  const [c, l] = await Promise.all([
    db.from('whatsapp_contacts').select(COLS).order('last_seen_at', { ascending: false }).limit(2000),
    db.from('whatsapp_contact_labels').select('name, color, by_team').order('created_at'),
  ])
  if (c.error) throw friendly(c.error)
  if (l.error) throw friendly(l.error)
  const rows = (c.data ?? []) as ContactRow[]
  const stays = await staysByPhone(db, rows.map(r => r.phone))
  return {
    contacts: rows.map(r => ({
      phone: r.phone,
      name: r.name_by_team || r.whatsapp_name,
      whatsapp_name: r.whatsapp_name,
      labels: r.labels ?? [],
      note: r.note,
      first_seen_at: r.first_seen_at,
      last_seen_at: r.last_seen_at,
      messages_in: r.messages_in,
      stays: stays.get(r.phone) ?? [],
    })),
    labels: (l.data ?? []) as ContactLabel[],
  }
}

/** An admin changes a contact's name, labels or note. New labels join the shared list. */
export async function saveContact(
  db: SupabaseClient, by: string, phone: string,
  patch: { name?: unknown; labels?: unknown; note?: unknown },
): Promise<void> {
  const p = digits(phone)
  if (!/^[0-9]{6,16}$/.test(p)) throw new Error('That phone number is not valid.')
  const row: Record<string, unknown> = { phone: p, updated_at: new Date().toISOString(), updated_by: by }
  if (patch.name !== undefined) row.name_by_team = typeof patch.name === 'string' ? patch.name.trim().slice(0, 200) || null : null
  if (patch.note !== undefined) row.note = typeof patch.note === 'string' ? patch.note.trim().slice(0, 2000) || null : null
  if (patch.labels !== undefined) {
    const labels = cleanLabels(patch.labels)
    row.labels = labels
    if (labels.length) {
      const { error } = await db.from('whatsapp_contact_labels')
        .upsert(labels.map(name => ({ name })), { onConflict: 'name', ignoreDuplicates: true })
      if (error) throw friendly(error)
    }
  }
  const { error } = await db.from('whatsapp_contacts').upsert(row, { onConflict: 'phone' })
  if (error) throw friendly(error)
}

/** Remove a label from the list and from every contact */
export async function deleteLabel(db: SupabaseClient, name: string): Promise<void> {
  const l = cleanLabel(name)
  if (!l) return
  const { data, error } = await db.from('whatsapp_contacts').select('phone, labels').contains('labels', [l])
  if (error) throw friendly(error)
  for (const r of (data ?? []) as { phone: string; labels: string[] }[]) {
    const { error: e } = await db.from('whatsapp_contacts').update({ labels: r.labels.filter(x => x !== l) }).eq('phone', r.phone)
    if (e) throw friendly(e)
  }
  const { error: d } = await db.from('whatsapp_contact_labels').delete().eq('name', l)
  if (d) throw friendly(d)
}
