'use client'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { Button, Icon, PageHeader, Result } from '@/core/components/v4'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useCircles } from '@/core/components/CirclesProvider'
import { taskDate } from '@/core/lib/tasks'
import type { MeetingListItem } from './types'
import { CircleFilter, parseCircleParam } from '@/core/components/v4/CircleFilter'
import './meetings-v4.css'
import { withoutDate } from './lib/title'
import { MeetingsBar } from './MeetingsReview'
import { fmtDate, plural } from '@/core/lib/format'

const fmtDay = (iso: string) =>
  fmtDate((/^\d{4}-\d{2}-\d{2}$/.test(iso) ? taskDate(iso) : new Date(iso)), 'weekdayYear')

/** All meetings, newest first, with circle filters (My circles, All, one circle), search and "Needs review" */
export default function MeetingsList({ meetings, taskCounts, myCircles, canManage, decider, initialCircle, initialQuery }: {
  meetings: MeetingListItem[]
  taskCounts: Record<string, { total: number; drafts: number }>
  myCircles: string[]
  canManage: boolean
  /** Who confirms drafts (decision #45): admins for every circle, circle leads for the circles they lead */
  decider?: { role: string; leadCircles: string[] }
  /** From ?circle=: a circle slug, "mine" or "all" */
  initialCircle: string | null
  initialQuery: string
}) {
  const circles = useCircles()
  // The circle filter: several circles at once ([] = all). In the address as ?circle=mine | all | a,b,
  // so "Meeting notes" links and the back button work; with no ?circle= it opens on My circles
  const fromParam = (raw: string): string[] => raw === 'mine' ? myCircles : raw === 'all' ? [] : parseCircleParam(raw, s => circles.has(s))
  const [picked, setPicked] = useState<string[]>(() => fromParam(initialCircle ?? (myCircles.length ? 'mine' : 'all')))
  const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x))
  const isMine = myCircles.length > 0 && sameSet(picked, myCircles)
  const filter = picked.length === 0 ? 'all' : isMine ? 'mine' : picked.join(',')
  const setFilter = (key: string) => setPicked(fromParam(key))
  const [q, setQ] = useState(initialQuery)
  const [needsReview, setNeedsReview] = useState(false)

  // Keep the filter in the URL, so "Meeting notes" links and the back button work
  useEffect(() => {
    const params = new URLSearchParams()
    params.set('circle', filter)
    if (q.trim()) params.set('q', q.trim())
    window.history.replaceState(null, '', `/meetings?${params.toString()}`)
  }, [filter, q])

  const usedCircles = useMemo(() => circles.slugs.filter(c => meetings.some(m => m.circle === c)), [circles.slugs, meetings])
  const counts = useMemo(() => {
    // Community-wide meetings (no single circle) concern everyone, so they count towards My circles too
    const cw = meetings.filter(m => !m.circle && m.processed_at).length
    const out: Record<string, number> = { all: meetings.length, mine: meetings.filter(m => m.circle && myCircles.includes(m.circle)).length + cw }
    for (const m of meetings) if (m.circle) out[m.circle] = (out[m.circle] ?? 0) + 1
    return out
  }, [meetings, myCircles])
  const canConfirm = (m: MeetingListItem) => decider?.role === 'admin' || (decider?.role === 'circle_lead' && !!m.circle && decider.leadCircles.includes(m.circle))
  // Design review (#45): a lead's drafts are only the ones they can confirm, so "Needs review" counts those
  const needsLead = (m: MeetingListItem) => (m.needs_review && !m.processed_at) || ((taskCounts[m.id]?.drafts ?? 0) > 0 && (canConfirm(m)))
  const reviewCount = meetings.filter(needsLead).length

  // A community-wide meeting (the agent found no single circle, e.g. a morning sync) concerns everyone,
  // so it shows in My circles as well as All — it isn't hidden until you switch to All.
  const communityWide = (m: MeetingListItem) => !m.circle && !!m.processed_at
  const needle = q.trim().toLowerCase()
  const shown = meetings.filter(m => {
    if (picked.length && !((m.circle && picked.includes(m.circle)) || (isMine && communityWide(m)))) return false
    if (needsReview && !needsLead(m)) return false
    if (needle && !`${m.title} ${m.summary ?? ''} ${m.attendees.join(' ')}`.toLowerCase().includes(needle)) return false
    return true
  })

  return (
    <div className="v4-page" style={{ maxWidth: 940 }}>
<div className="mtr-head"><PageHeader eyebrow="Working together" title="Meetings"
          subtitle="Every recorded meeting, by circle. Its tasks become drafts for the leads to confirm."
          actions={<Button href="/meetings/upload" icon="upload"><><span className="mtr-wide">Add meeting</span><span className="mtr-phone">Add</span></></Button>} /></div>

      <MeetingsBar
          picker={<CircleFilter compact
            options={usedCircles.map(c => ({ slug: c, label: cap(circles.meta(c).label), color: circles.meta(c).color, count: counts[c] ?? 0 }))}
            value={picked} onChange={setPicked} mine={myCircles} />}
          search={{ value: q, onChange: setQ, placeholder: 'Search titles, summaries, people', label: 'Search meetings' }}
          filter={canManage ? {
            label: 'Filter meetings',
            onClear: () => setNeedsReview(false),
            groups: [{
              legend: 'Show', value: needsReview ? 'review' : null, onPick: v => setNeedsReview(v === 'review'),
              options: [{ value: null, label: 'All meetings' }, { value: 'review', label: 'Needs review', count: reviewCount }],
            }],
          } : undefined}
        />

      {meetings.length === 0 ? (
        <div style={{ border: '1px solid var(--rule)', borderRadius: 12, padding: '40px 24px', textAlign: 'center', color: 'var(--ink-3)', fontSize: 14, background: 'var(--surface)' }}>
          No meeting notes yet. Add a recording or a transcript and the notes appear here.
        </div>
      ) : shown.length === 0 ? (
        <div style={{ border: '1px dashed var(--rule)', borderRadius: 12, padding: '28px 24px', textAlign: 'center', color: 'var(--ink-3)', fontSize: 14 }}>
          No meetings match. <button onClick={() => { setFilter('all'); setQ(''); setNeedsReview(false) }} style={{ background: 'none', border: 'none', color: 'var(--m18)', fontWeight: 600, cursor: 'pointer', fontSize: 14 }}>Show all</button>
        </div>
      ) : (
        <V4Rows shown={shown} taskCounts={taskCounts} canConfirm={canConfirm} />
      )}
    </div>
  )
}


/** The summary's first point as plain text (no "- **Topic:**" markdown) */
const firstPoint = (s: string) => {
  const line = s.split(/\n|(?:^|\s)-\s+(?=\*\*)/).map(l => l.trim()).find(l => l.replace(/[-*#\s]/g, '').length > 0) ?? ''
  return line.replace(/^[-*#\s]+/, '').replace(/\*\*/g, '').replace(/__/g, '').trim()
}

const dayOf = (m: MeetingListItem) => {
  const iso = m.meeting_date ?? m.created_at
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? taskDate(iso) : new Date(iso)
}

/** "This week", "Last week", then "November 2026" */
function groupLabel(d: Date, now = new Date()) {
  const monday = (x: Date) => { const y = new Date(x.getFullYear(), x.getMonth(), x.getDate()); y.setDate(y.getDate() - ((y.getDay() + 6) % 7)); return y.getTime() }
  const weeks = Math.round((monday(now) - monday(d)) / (7 * 86_400_000))
  if (weeks <= 0) return 'This week'
  if (weeks === 1) return 'Last week'
  return fmtDate(d, 'monthLongYear')
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** v4 rows: a date box, the circle by name (not only its colour), the title without its date, one line of summary */
function V4Rows({ shown, taskCounts, canConfirm }: { shown: MeetingListItem[]; taskCounts: Record<string, { total: number; drafts: number }>; canConfirm: (m: MeetingListItem) => boolean }) {
  const circles = useCircles()
  const groups: { label: string; items: MeetingListItem[] }[] = []
  for (const m of shown) {
    const label = groupLabel(dayOf(m))
    const g = groups[groups.length - 1]
    if (g && g.label === label) g.items.push(m)
    else groups.push({ label, items: [m] })
  }
  return (
    <>
      {groups.map(g => (
        <section key={g.label} className="mt4-group">
          <div className="v4-sec"><h2>{g.label}</h2><span className="v4-hint">{g.items.length} meeting{g.items.length === 1 ? '' : 's'}</span></div>
          <div className="v4-list mt4-list">
            {g.items.map(m => {
              const meta = m.circle && circles.has(m.circle) ? circles.meta(m.circle) : null
              const t = taskCounts[m.id]
              const d = dayOf(m)
              // Design review (#14, #34, #45): results, not task statuses. Waiting is yellow; drafts only for those who confirm them
              const pill = (
                m.status === 'error' ? <Result tone="neutral" icon="alert">Failed</Result>
                : m.status !== 'done' ? <Result tone="neutral" icon="clock">Transcribing</Result>
                : m.needs_review && !m.processed_at && !m.agent_note ? <Result tone="neutral" icon="clock">Assistant reading soon</Result>
                : m.needs_review && !m.processed_at ? <Result tone="attention">Needs review</Result>
                : t?.drafts && canConfirm(m) ? <Result tone="attention">{t.drafts} draft{t.drafts === 1 ? '' : 's'}</Result>
                : null
              )
              const facts = [
                m.status === 'done' ? `${m.action_items.length} action item${m.action_items.length === 1 ? '' : 's'}` : null,
                t ? `${plural(t.total, 'task')} on the board` : null,
                m.attendees.length ? `${m.attendees.length} ${m.attendees.length === 1 ? 'person' : 'people'}` : null,
              ].filter(Boolean).join(' · ')
              const point = m.summary ? firstPoint(m.summary) : ''
              return (
                <Link prefetch={false} key={m.id} href={`/meetings/${m.id}`} className="v4-row v4-row--click mt4-row" style={{ ['--c' as string]: meta?.color ?? 'var(--ink-4)' }}
                  title={m.attendees.length ? m.attendees.join(', ') : undefined}>
                  <span className="v4-row__lead">
                    <span className="mt4-date" aria-label={fmtDay(m.meeting_date ?? m.created_at)}>
                      <small>{fmtDate(d, 'month')}</small>
                      <b>{d.getDate()}</b>
                      <small>{fmtDate(d, 'dow')}</small>
                    </span>
                  </span>
                  <span className="v4-row__main">
                    <span className="mt4-circle">
                      {meta
                        ? (<span className="mt4-ctag mt4-ctag--seal"><CircleSeal slug={m.circle} size={16} />{cap(meta.label)}</span>)
                        : <span className="mt4-ctag mt4-ctag--none">{m.processed_at ? 'Community-wide' : 'No circle yet'}</span>}
                      {m.visibility === 'circle' && <span className="mt4-lock"><Icon name="lock" size={12} />Circle only</span>}
                      {pill && <span className="mt4-pill-phone">{pill}</span>}
                    </span>
                    <b className="mt4-title">{withoutDate(m.title)}</b>
                    {point && <small className="mt4-sum">{point}</small>}
                    {facts && <small>{facts}</small>}
                  </span>
                  <span className="v4-row__trail mt4-trail">
                    {pill && <span className="mt4-pill-wide">{pill}</span>}
                    <Icon name="right" size={16} />
                  </span>
                </Link>
              )
            })}
          </div>
        </section>
      ))}
    </>
  )
}
