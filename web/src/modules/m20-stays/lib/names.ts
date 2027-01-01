/** Booking codes and people's names in what someone typed. No network; used by the matching of payments (../wise/match.ts) */

/** The stay's reference in what the payer wrote, or in the subject: STAY-4821, stay 4821, STAY4821 */
export function findRef(prefix: string, ...texts: (string | null)[]): string | null {
  const re = new RegExp(`\\b${prefix.replace(/[^A-Za-z0-9]/g, '')}[\\s_-]?(\\d{4,6})\\b`, 'i')
  for (const t of texts) {
    const m = t?.match(re)
    if (m) return `${prefix.toUpperCase()}-${m[1]}`
  }
  return null
}

/** Words of a name or a reference, lower case, without accents: "María O'Neil" → maria, oneil (initials dropped) */
export function nameWords(t: string | null | undefined): string[] {
  return (t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '')
    .split(/[^a-z0-9]+/).filter(w => w.length > 1)
}

/** The person's name is in the text: a word of their first name and a word of their last name (no last name: never) */
export function nameIn(p: { first_name: string; last_name: string | null }, text: string | null): boolean {
  const have = new Set(nameWords(text))
  return nameWords(p.first_name).some(w => have.has(w)) && nameWords(p.last_name).some(w => have.has(w))
}
