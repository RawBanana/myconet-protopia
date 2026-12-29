'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import { quoteFor, type SaidLine } from './lib/quote'
import './meetings-v4.css'

/**
 * The people's own words behind a task, from the meeting's transcript (a quote from the conversation rather than
 * the summary again). Read when it opens, under the meeting's own rules for who may read it; without a line that fits,
 * the note the task was made from.
 */
export function SaidInMeeting({ meetingId, title, line, by }: { meetingId: string | null; title: string; line?: string | null; by?: string | null }) {
  const key = `${meetingId ?? ''}|${title}`
  const [got, setGot] = useState<{ key: string; lines: SaidLine[] | null } | null>(null)
  useEffect(() => {
    if (!meetingId) return
    let live = true
    createClient().from('meeting_transcripts').select('transcript').eq('id', meetingId).maybeSingle()
      .then(({ data }) => { if (live) setGot({ key, lines: quoteFor(data?.transcript as string | null, title, line) }) })
    return () => { live = false }
  }, [key, meetingId, title, line])
  if (meetingId && got?.key !== key) return <span style={{ color: 'var(--ink-4)' }}>Loading…</span>
  if (got?.key === key && got.lines) {
    return (
      <div style={{ display: 'grid', gap: 6 }}>
        {got.lines.map((l, i) => (
          <div key={i}>“{l.text}”{(l.speaker || l.at) && <span style={{ color: 'var(--ink-3)' }}> · {[l.speaker, l.at].filter(Boolean).join(', ')}</span>}</div>
        ))}
      </div>
    )
  }
  if (!line) return <span style={{ color: 'var(--ink-4)' }}>No line in the transcript fits this task.</span>
  return <div>{line}<span style={{ color: 'var(--ink-3)' }}> · from the meeting’s notes{by ? `, ${by}` : ''}</span></div>
}
