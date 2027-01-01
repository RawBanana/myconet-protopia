import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Db } from '@/core/types/database'
import AnswerField from './AnswerField'
import { MISSING_LABEL, OPEN, ownQuestion, type Gap, type GapKind } from './store'
import './gaps.css'

export type GapRow = Pick<Gap, 'id' | 'kind' | 'about' | 'priority' | 'profile_id' | 'stay_id'>

/** What this viewer may see of what's missing (the database decides); nothing when the list isn't there yet */
export async function loadOpenGaps(db: Db): Promise<GapRow[]> {
  const { data } = await (db as unknown as SupabaseClient).from('data_gaps').select('id, kind, about, priority, profile_id, stay_id').in('status', OPEN).order('priority').limit(500)
  return (data ?? []) as GapRow[]
}

/** Everything missing, in one line for the team (Today › Needs the team); who to ask in person is hereLine */
export function gapsLine(gaps: GapRow[]): { title: string; line: string } {
  const money = gaps.filter(g => g.stay_id).length
  return {
    title: gaps.length === 1 ? '1 data gap' : `${gaps.length} data gaps in all`,
    line: money ? `${money} about prices and payments` : 'People, events and projects',
  }
}

/** On Today, for everyone: one quick question about themselves */
export default function GapsNotice({ gaps, userId }: { gaps: GapRow[]; userId: string }) {
  const own = gaps.filter(g => g.profile_id === userId).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))[0]
  if (!own) return null
  return (
    <section className="v4-card gap-own" aria-label="A quick question for you">
      <small>A quick question for you</small>
      <b>{ownQuestion(own.kind)}</b>
      <AnswerField key={own.id} id={own.id} kind={own.kind} label={ownQuestion(own.kind)} />
      {own.kind === 'birthday' && <small>Only the team sees it. To show it to everyone, tick that in <Link href="/profile/edit" prefetch={false}>your profile</Link>.</small>}
    </section>
  )
}
const ORDER: GapKind[] = ['email', 'leaving', 'diet', 'phone', 'birthday']

/** What is missing about one person, in red beside their name: for the team, and on your own profile (answered on the Dashboard) */
export function GapBadges({ gaps, profileId, own }: { gaps: GapRow[]; profileId: string | null; own?: boolean }) {
  const mine = profileId ? gaps.filter(g => g.profile_id === profileId) : []
  if (!mine.length) return null
  return <span className="gap-badges">{mine.map(g => <Link key={g.id} href={own ? '/dashboard' : '/data-gaps'} prefetch={false} className="gap-badge">{MISSING_LABEL[g.kind]}</Link>)}</span>
}
