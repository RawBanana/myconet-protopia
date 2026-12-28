/**
 * Two questions about daily life here, asked of everyone who books a room or a bed or applies to the apprentice
 * program (Roux, 28 Dec 2026). Campers aren't asked: they may stay one night. The answers are for the team and the
 * person who wrote them: never on a profile, never shown to the others on the stay. No imports, so node --test can run it.
 */
export const LIVING_QUESTIONS = [
  {
    key: 'typical_week', short: 'A normal week here', ask: 'What would a normal week here look like for you?',
    example: 'e.g. Work until two, swim, help in the garden on Fridays', missing: 'Tell us what a normal week here would look like for you: a line or two is plenty.',
  },
  {
    key: 'living_together', short: 'Living with others', ask: 'What helps you live well with other people, and what do you find hard?',
    example: "e.g. I like a clean kitchen. I go quiet when I'm tired", missing: 'Tell us what helps you live well with other people: a line or two is plenty.',
  },
] as const

export type LivingKey = (typeof LIVING_QUESTIONS)[number]['key']
export type LivingAnswers = Partial<Record<LivingKey, string>>

const answered = (v: unknown) => typeof v === 'string' && v.trim().length >= 3

/** The first question still without an answer, or null */
export const livingMissing = (a: LivingAnswers) => LIVING_QUESTIONS.find(q => !answered(a[q.key])) ?? null

/** A stay's answers as someone else on it may see them: without these two */
export function withoutLiving<T extends object>(answers: T): Omit<T, LivingKey> {
  const rest = { ...answers } as Record<string, unknown>
  for (const q of LIVING_QUESTIONS) delete rest[q.key]
  return rest as Omit<T, LivingKey>
}
