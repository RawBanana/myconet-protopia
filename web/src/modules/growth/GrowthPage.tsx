'use client'

/**
 * Growth (Roux, 31 Dec 2026): how many people are here, coming and leaving, where new people came from, and what each link
 * brought. What isn't known is said, never shown as a zero, and a projection says what it is based on.
 */
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button, Chip, ChipRow, Icon, PageHeader } from '@/core/components/v4'
import { fmtDate, plural } from '@/core/lib/format'
import LinkDialog from './LinkDialog'
import PeopleChart, { WeekBars } from './PeopleChart'
import { addDays, groupLeads, hits, leadsPerWeek, linkRows, MIN_WEEKS, mondayOf, originLabel, PERIODS, project, startOf, sumOf, WAYS, type Growth, type Link, type LinkRow, type Period, type Sum } from './lib'
import './growth.css'

const LINKS_SHOWN = 12
const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '')

export default function GrowthPage({ growth: g, app }: { growth: Growth; app: string }) {
  const router = useRouter()
  const [period, setPeriod] = useState<Period>(12)
  const [by, setBy] = useState<'origin' | 'way'>('origin')
  const [open, setOpen] = useState<Link | 'new' | null>(null)
  const [all, setAll] = useState(false)

  const now = mondayOf(g.today), p = project(g), projection = 'ok' in p ? p.ok : null
  const from = [addDays(now, -84), g.since ? mondayOf(g.since) : now].sort()[1]
  const shown = g.weeks.filter(w => w.week >= from)
  const ahead = g.weeks.filter(w => w.week >= now).slice(0, 4), next = ahead.reduce((s, w) => ({ came: s.came + w.came, went: s.went + w.went }), { came: 0, went: 0 })
  const then = g.weeks.find(w => w.week === addDays(now, -35))
  const before = then && g.since && then.week >= g.since ? then.here : null

  const start = startOf(g.today, period), rows = g.leads.filter(r => r.week >= start), total = sumOf(rows)
  const last = sumOf(g.leads.filter(r => r.week < start && r.week >= addDays(start, -7 * period)))
  // Only a whole earlier period can be compared with
  const compared = g.leads.some(r => r.week < addDays(start, -7 * period)) ? total.n - last.n : null
  const groups = groupLeads(rows, by), most = Math.max(1, ...groups.map(x => x.n)), unknown = groupLeads(rows, 'origin').find(x => x.key === 'unknown')?.n ?? 0
  const visits = g.counted_since ? hits(g.hits, 'visit', start) : null, opened = hits(g.hits, 'open', start)
  const links = linkRows(g, start), active = links.filter(l => !l.is_off), list = all ? links : active.slice(0, LINKS_SHOWN)
  const campaigns = [...new Set(g.links.flatMap(l => l.campaign ?? []))]
  const weeksWord = `last ${period} weeks`

  return (
    <div className="v4-page v4-page--wide grw">
      <PageHeader title="Growth" subtitle="Who comes, who leaves, where they came from and which link brought them. Only the team sees this page."
        actions={<Button icon="plus" onClick={() => setOpen('new')}>New link</Button>} />

      <section aria-labelledby="grw-people">
        <h2 id="grw-people">People here</h2>
        <div className="grw-tiles">
          <Tile label="Here tonight" value={g.here} note={before === null ? undefined : before === g.here ? 'Same as a month ago' : `${Math.abs(g.here - before)} ${g.here > before ? 'more' : 'fewer'} than a month ago`} />
          <Tile label="Coming, next 4 weeks" value={next.came} note="Booked, this week included" />
          <Tile label="Leaving, next 4 weeks" value={next.went} note={next.came === next.went ? 'As many as come' : `${Math.abs(next.came - next.went)} ${next.came > next.went ? 'fewer than come' : 'more than come'}`} />
        </div>
        <div className="v4-card grw-card">
          <PeopleChart weeks={shown} today={g.today} projection={projection} />
          {projection ? (
            <p className="grw-hint">The projection adds people who usually still book. It’s based on {plural(projection.basis.arrivals, 'arrival')} in the last {projection.basis.weeks} full weeks ({projection.basis.perWeek} a week), counted by how far ahead they booked, each staying {projection.basis.nights} nights, the middle length of the last half year.
              {projection.basis.unknown > 0 && <> {plural(projection.basis.unknown, 'more arrival')} had no booking date, so the real number may be higher.</>} Cancellations and longer stays aren’t in it.</p>
          ) : (
            <p className="grw-hint">{'why' in p && p.why === 'weeks' ? `No projection yet: it needs ${MIN_WEEKS} full weeks of stays to go on. ` : 'No projection yet: too few arrivals say when they were booked. '}The weeks ahead show what is booked now.</p>
          )}
        </div>
      </section>

      <div className="grw-period"><ChipRow>{PERIODS.map(n => <Chip key={n} on={period === n} onClick={() => setPeriod(n)}>{`${n} weeks`}</Chip>)}</ChipRow></div>

      <section aria-labelledby="grw-new">
        <h2 id="grw-new">New contacts</h2>
        <div className="grw-tiles">
          <Tile label={`New contacts, ${weeksWord}`} value={total.n} note={compared === null ? undefined : compared === 0 ? 'Same as before' : `${Math.abs(compared)} ${compared > 0 ? 'more' : 'fewer'} than the ${period} weeks before`} />
          <Tile label="Asked to stay" value={total.asked} note={share(total.asked, total.n) && `${share(total.asked, total.n)} of them`} />
          <Tile label="Booked" value={total.booked} note={share(total.booked, total.n) && `${share(total.booked, total.n)} of them`} />
          <Tile label="Website visits" value={visits} note={g.counted_since ? (g.counted_since > start ? `Counted since ${fmtDate(g.counted_since)}` : undefined) : 'Not counted yet'} />
        </div>
        <div className="grw-two">
          <div className="v4-card grw-card"><h3>Week by week</h3><WeekBars key={period} rows={leadsPerWeek(g, period)} label="new contacts" /></div>
          <div className="v4-card grw-card">
            <div className="grw-head"><h3>{by === 'origin' ? 'Where they came from' : 'How they got in touch'}</h3>
              <button type="button" className="grw-turn" onClick={() => setBy(by === 'origin' ? 'way' : 'origin')}>{by === 'origin' ? 'How they got in touch' : 'Where they came from'}</button></div>
            {groups.length === 0 ? <p className="grw-hint">Nobody new in this time.</p> : (
              <div className="grw-from" role="table" aria-label="New contacts">
                <div role="row" className="grw-from__top"><span role="columnheader" /><span role="columnheader">New</span><span role="columnheader">Asked</span><span role="columnheader">Booked</span></div>
                {groups.map(r => <From key={r.key} name={by === 'origin' ? originLabel(r.key) : WAYS[r.key] ?? r.key} r={r} most={most} quiet={r.key === 'unknown'} />)}
              </div>
            )}
            {by === 'origin' && unknown > 0 && <p className="grw-hint">For {unknown} of {total.n} nobody knows how they found us. It gets less as posts go out with their own links.</p>}
          </div>
        </div>
      </section>

      <section aria-labelledby="grw-links">
        <div className="grw-head"><h2 id="grw-links">Links</h2>{opened > 0 && <span className="grw-hint">{plural(opened, 'time')} opened, {weeksWord}</span>}</div>
        {links.length === 0 ? (
          <div className="v4-card grw-empty"><p>No links yet. Make one for each place we’re found: the Instagram bio, a poster, a partner’s page. A post scheduled in Marketing assets gets its own by itself.</p><Button variant="secondary" icon="plus" onClick={() => setOpen('new')}>Make the first link</Button></div>
        ) : (
          <div className="v4-card grw-links">
            <div className="grw-links__top" aria-hidden="true"><span>Link</span><span>Opened</span><span>Visits</span><span>Contacts</span><span>Booked</span></div>
            <ul>{list.map(l => <li key={l.code}><LinkLine l={l} counting={!!g.counted_since} onOpen={() => setOpen(g.links.find(x => x.code === l.code) ?? null)} /></li>)}</ul>
            {(all ? links.length > active.slice(0, LINKS_SHOWN).length : links.length > list.length) && <Button variant="quiet" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${links.length}`}</Button>}
          </div>
        )}
      </section>

      <section aria-labelledby="grw-missing">
        <h2 id="grw-missing">What this can’t show yet</h2>
        <ul className="v4-card grw-missing">
          {!g.counted_since && <li><Icon name="help" size={20} /><span><b>Website visits</b> They count from the day the website’s part goes live. Earlier visits were never counted.</span></li>}
          <li><Icon name="help" size={20} /><span><b>Followers, views and likes</b> They need our channels connected in Postiz.</span></li>
          <li><Icon name="help" size={20} /><span><b>Someone who comes back another day</b> A visit is counted without cookies, so the link is known only until they close the page. If they book later on their own, it shows as not known.</span></li>
        </ul>
      </section>

      {open && <LinkDialog key={open === 'new' ? 'new' : open.code} link={open === 'new' ? null : open} campaigns={campaigns} app={app} onClose={changed => { setOpen(null); if (changed) router.refresh() }} />}
    </div>
  )
}

function Tile({ label, value, note }: { label: string; value: number | null; note?: string }) {
  return <div className="v4-card grw-tile"><span>{label}</span><b>{value === null ? '–' : value.toLocaleString('en')}</b>{note && <small>{note}</small>}</div>
}

function From({ name, r, most, quiet }: { name: string; r: Sum; most: number; quiet: boolean }) {
  return (
    <div role="row" className={quiet ? 'is-quiet' : undefined}>
      <span role="rowheader"><span>{name}</span><i style={{ width: `${(r.n / most) * 100}%` }} aria-hidden="true" /></span>
      <b role="cell">{r.n}</b><span role="cell">{r.asked}</span><span role="cell">{r.booked}</span>
    </div>
  )
}

function LinkLine({ l, counting, onOpen }: { l: LinkRow; counting: boolean; onOpen: () => void }) {
  return (
    <button type="button" className={`grw-link${l.is_off ? ' is-off' : ''}`} onClick={onOpen}>
      <span className="grw-link__name"><b translate="no">{l.name}</b><small><span>{originLabel(l.source)}</span>{l.campaign && <span translate="no"> · {l.campaign}</span>}{l.post_at && <span> · {fmtDate(l.post_at)}</span>}{l.is_off && <span> · off the list</span>}</small></span>
      <span data-label="Opened">{l.opened}</span><span data-label="Visits">{counting ? l.visits : '–'}</span><span data-label="Contacts">{l.n}</span><span data-label="Booked">{l.booked}</span>
    </button>
  )
}
