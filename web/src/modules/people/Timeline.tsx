'use client'

/**
 * Everything with one person in the order it happened (Roux, 30 Dec 2026): messages, their stay, money, tasks and notes in
 * one line of days, on their page (/people/<id>) whether they're a lead, a guest or on the team. It opens with the newest
 * part; earlier parts load when asked for, so nobody's whole history is read just to look. New messages show by themselves.
 */
import Link from 'next/link'
import { useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Icon } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { createClient } from '@/core/lib/supabase/client'
import { useEach } from '@/core/lib/use-each'
import { useServerState } from '@/core/lib/use-server-state'
import { COMMUNITY_TZ } from '@/modules/m20-stays/lib/show'
import { originLabel } from '@/modules/growth/lib'
import { byDay, join, KINDS, tell, timelineArgs, type Kind, type TimelineItem, type TimelineOf, type TimelinePage } from './timeline-words'
import { useMessagesChanged } from './use-messages'
import './people.css'

const db = () => createClient() as unknown as SupabaseClient
const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: COMMUNITY_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
/** A text longer than this folds */
const LONG = 420

export default function Timeline({ who, first, link }: {
  who: TimelineOf
  /** The newest part, read with the page; null: it couldn't be read */
  first: TimelinePage | null
  /** The tracked link they first came by (modules/growth) */
  link?: { name: string; source: string } | null
}) {
  const [now, setNow] = useServerState(first)
  const [earlier, setEarlier] = useState<TimelineItem[]>([])
  // Whether the last part loaded has more behind it; until one is loaded the first part says so
  const [more, setMore] = useState<boolean | null>(null)
  const [kind, setKind] = useState<Kind | null>(null)
  const [oldest, setOldest] = useState(false)
  const [note, setNote] = useState('')
  const load = useEach({ refresh: false }), save = useEach()

  useMessagesChanged(() => { void db().rpc('person_timeline', timelineArgs(who)).then(({ data }) => { if (data) setNow(data as TimelinePage) }) })

  const all = useMemo(() => join([now?.items ?? [], earlier], oldest), [now, earlier, oldest])
  const shown = kind ? all.filter(i => i.kind === kind) : all
  const kinds = KINDS.filter(k => all.some(i => i.kind === k.key))
  const days = byDay(shown, dayOf)
  const hasMore = more ?? !!now?.more

  /** The part before what's shown; `whole`: every part, for reading it from the start */
  const back = (whole = false) => load.run('back', async () => {
    let list = all, go = hasMore
    for (let n = 0; go && n < (whole ? 25 : 1); n++) {
      const before = list.reduce((min, i) => (Date.parse(i.at) < Date.parse(min) ? i.at : min), list[0]?.at ?? new Date().toISOString())
      const { data, error } = await db().rpc('person_timeline', { ...timelineArgs(who), p_before: before, p_limit: whole ? 200 : 60 })
      if (error) return { error }
      const page = data as TimelinePage
      list = join([list, page.items]); go = page.more
    }
    setEarlier(list); setMore(go)
    return { error: null }
  })
  const turn = () => { if (oldest) setOldest(false); else void (hasMore ? back(true) : Promise.resolve(true)).then(ok => { if (ok) setOldest(true) }) }

  const lead = now?.lead_id
  const button = hasMore && <Button size="sm" variant="secondary" onClick={() => void back()} disabled={load.busy('back')}>{load.busy('back') ? 'Loading…' : 'Show earlier'}</Button>
  return (
    <section className="tl" id="timeline" aria-label="Timeline">
      <div className="tl-head">
        <h2>Timeline</h2>
        {all.length > 1 && <Button size="sm" variant="quiet" onClick={turn} disabled={load.busy('back')}>{oldest ? 'Newest first' : 'Oldest first'}</Button>}
      </div>
      {link && <p className="ppl-none">Came by the link <b translate="no">{link.name}</b> <span>({originLabel(link.source)})</span></p>}
      {lead && (
        <form className="tl-note" onSubmit={e => { e.preventDefault(); if (note.trim()) void save.run('note', async () => db().rpc('lead_change', { p_lead: lead, p_what: 'note', p_text: note })).then(ok => { if (ok) setNote('') }) }}>
          <input className="v4-input" value={note} onChange={e => setNote(e.target.value)} placeholder="Add a note, only the team sees it" aria-label="Add a note" maxLength={2000} />
          <Button type="submit" size="sm" disabled={!note.trim() || save.busy('note')}>{save.busy('note') ? 'Saving…' : 'Add'}</Button>
        </form>
      )}
      {(save.error('note') || load.error('back')) && <p className="rp-bad" role="alert">{save.error('note') || load.error('back')}</p>}
      {kinds.length > 1 && (
        <div className="v4-chiprow" role="group" aria-label="Show only">
          {[null, ...kinds].map(k => <button key={k?.key ?? 'all'} type="button" className={`v4-chip${(k?.key ?? null) === kind ? ' v4-chip--on' : ''}`} aria-pressed={(k?.key ?? null) === kind} onClick={() => setKind(k?.key ?? null)}>{k?.label ?? 'All'}</button>)}
        </div>
      )}
      {!now ? <p className="ppl-none">The timeline couldn’t be read just now. Reload to try again.</p> : all.length === 0 ? <p className="ppl-none">Nothing has happened yet.</p> : (
        <>
          {oldest && button}
          {days.map(d => (
            <div key={d.day} className="tl-day">
              <h3>{fmtDate(d.day, 'weekday', { yearIfOther: true })}</h3>
              <ol>{d.items.map(i => <Entry key={i.id} i={i} />)}</ol>
            </div>
          ))}
          {!oldest && button}
        </>
      )}
    </section>
  )
}

/** On a phone the timeline is under everything else: straight to it */
export function ToTimeline() {
  return <a className="v4-btn v4-btn--secondary v4-btn--sm tl-to" href="#timeline"><Icon name="clock" size={16} /><span>Timeline</span></a>
}

function Entry({ i }: { i: TimelineItem }) {
  const [whole, setWhole] = useState(false)
  const t = tell(i)
  const long = !!t.text && t.text.length > LONG
  // Who on the team did it; for a message the title says it already
  const by = i.by && i.kind !== 'message' ? i.by : null
  return (
    <li className={t.side ? `tl-i tl-i--${t.side}` : 'tl-i'}>
      <span className={`tl-dot tl-dot--${i.kind}`} aria-hidden="true"><Icon name={t.icon} size={16} /></span>
      <div className="tl-what">
        <p><b>{i.href ? <Link prefetch={false} href={i.href}>{t.title}</Link> : t.title}</b>{by && <span translate="no"> · {by}</span>}{i.failed && <span className="ppl-late"> · Not delivered</span>}</p>
        {t.subject && <p className="tl-subject" translate="no">{t.subject}</p>}
        {t.text && <p className="tl-text" translate={t.ours ? undefined : 'no'}>{long && !whole ? `${t.text.slice(0, LONG).trimEnd()}…` : t.text}</p>}
        {long && <button type="button" className="tl-more" onClick={() => setWhole(!whole)}>{whole ? 'Show less' : 'Show all of it'}</button>}
      </div>
      <time dateTime={i.at}>{fmtDate(i.at, 'time', { timeZone: COMMUNITY_TZ })}</time>
    </li>
  )
}
