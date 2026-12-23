'use client'

/** Admin › Bookings › Manage places › Camping: what camping brings, and the websites it is listed on, each with its text and booking link */
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button, StatusPill } from '@/core/components/v4'
import { plural } from '@/core/lib/format'
import { createClient } from '@/core/lib/supabase/client'
import { useServerState } from '@/core/lib/use-server-state'
import { fmtMoney } from '@/modules/m15-bookings/lib/pricing'
import { listingText, WORDS_LABEL, type ListingFacts, type ListingLang, type ListingWords } from '../lib/camping-texts'

export type ListingStatus = 'check' | 'ready' | 'sent' | 'live' | 'no'
export interface CampListing {
  via: string; name: string; site_url: string; status: ListingStatus; needs: string | null
  words: ListingWords; links_ok: boolean; listing_url: string | null; live_on: string | null
}
interface Counts { enquiries: number; bookings: number; nights: number; income: number | null }
export type CampResults = Counts & { by: Record<string, Counts> }

const GROUPS: { status: ListingStatus; title: string; pill: 'done' | 'doing' | 'review' | 'paused' | 'todo'; say: string }[] = [
  { status: 'live', title: 'Live', pill: 'done', say: 'Live' },
  { status: 'sent', title: 'Waiting for the website', pill: 'review', say: 'Sent' },
  { status: 'ready', title: 'Ready for a sign-up or a yes', pill: 'doing', say: 'Ready' },
  { status: 'check', title: 'To ask', pill: 'todo', say: 'To ask' },
  { status: 'no', title: 'Not possible', pill: 'paused', say: 'Not possible' },
]

export function CampingResults({ results, live }: { results: CampResults; live: number }) {
  const tiles: [string, string][] = [
    ['Listings live', String(live)], ['Enquiries', String(results.enquiries)], ['Bookings', String(results.bookings)], ['Nights booked', String(results.nights)],
    ...(results.income === null ? [] : [['Paid', fmtMoney(results.income)] as [string, string]]),
  ]
  return <dl className="cmp-tiles">{tiles.map(([k, v]) => <div key={k} className="v4-card"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}

export function CampingListings({ listings: fromServer, results, facts, linkBase }: {
  listings: CampListing[]; results: CampResults; facts: Omit<ListingFacts, 'link'>; linkBase: string
}) {
  const [listings, setListings] = useServerState(fromServer)
  const [open, setOpen] = useState('')
  const change = (via: string, to: Partial<CampListing>) => setListings(all => all.map(l => (l.via === via ? { ...l, ...to } : l)))
  return (
    <section className="v4-card cmp-form">
      <h2 className="cmp-h">Websites</h2>
      <p className="v4-hint">Each has its own booking link, so you can see which ones bring people.</p>
      {GROUPS.map(g => {
        const rows = listings.filter(l => l.status === g.status)
        if (!rows.length) return null
        const list = rows.map(l => <Row key={l.via} l={l} pill={g} open={open === l.via} onOpen={() => setOpen(o => (o === l.via ? '' : l.via))}
          counts={results.by[l.via]} facts={{ ...facts, link: l.links_ok ? `${linkBase}${l.via}` : null }} change={to => change(l.via, to)} />)
        return g.status === 'no'
          ? <details key={g.status} className="cmp-group"><summary>{g.title} ({rows.length})</summary><ul>{list}</ul></details>
          : <div key={g.status} className="cmp-group"><h3>{g.title} ({rows.length})</h3><ul>{list}</ul></div>
      })}
    </section>
  )
}

function Row({ l, pill, open, onOpen, counts, facts, change }: {
  l: CampListing; pill: typeof GROUPS[number]; open: boolean; onOpen: () => void; counts?: Counts; facts: ListingFacts; change: (to: Partial<CampListing>) => void
}) {
  const router = useRouter()
  const [lang, setLang] = useState<ListingLang>(l.words === 'message' ? 'es' : 'en')
  const [url, setUrl] = useState(l.listing_url ?? '')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const text = listingText(l.words, lang, facts)

  async function copy(what: string, said: string) {
    try { await navigator.clipboard.writeText(what); setNote(said); setError('') } catch { setError('Copying didn’t work: select the text and copy it.') }
  }
  async function move(status: ListingStatus) {
    const before = { status: l.status, listing_url: l.listing_url }
    const to = { status, listing_url: url.trim() || null }
    if (status === 'live' && !/^https?:\/\/\S+\.\S+/.test(url.trim())) return setError('Paste the address of the listing first.')
    setError(''); change(to)
    const { error: e } = await createClient().from('camping_listings').update(to).eq('via', l.via)
    if (e) { change(before); return setError(e.message) }
    router.refresh()
  }

  return (
    <li className="cmp-site">
      <button type="button" className="cmp-site__head" aria-expanded={open} onClick={onOpen}>
        <b>{l.name}</b>
        {!!counts?.enquiries && <small>{plural(counts.enquiries, 'enquiry', 'enquiries')}, {plural(counts.bookings, 'booking')}</small>}
        <StatusPill status={pill.pill} label={pill.say} />
      </button>
      {open && (
        <div className="cmp-site__body">
          {l.needs && <p>{l.needs}</p>}
          <p className="cmp-links">
            <a href={l.site_url} target="_blank" rel="noopener noreferrer">Open the website</a>
            {l.listing_url && <a href={l.listing_url} target="_blank" rel="noopener noreferrer">See the listing</a>}
          </p>
          {l.status !== 'no' && <>
            <div className="cmp-text">
              <div className="cmp-text__bar">
                <b>{WORDS_LABEL[l.words]}</b>
                {(['en', 'es'] as const).map(k => <button key={k} type="button" className={`v4-chip${lang === k ? ' v4-chip--on' : ''}`} aria-pressed={lang === k} onClick={() => setLang(k)}>{k === 'en' ? 'English' : 'Spanish'}</button>)}
                <Button size="sm" variant="secondary" onClick={() => void copy(text, 'Text copied')}>Copy text</Button>
                {facts.link && <Button size="sm" variant="secondary" onClick={() => void copy(facts.link!, 'Link copied')}>Copy link</Button>}
                {note && <small className="v4-hint" role="status">{note}</small>}
              </div>
              <pre>{text}</pre>
            </div>
            {!facts.link && <p className="v4-hint">This website doesn’t allow a link to our booking page, so its bookings are entered by hand.</p>}
            <label className="v4-field"><span>Address of the listing</span>
              <input className="v4-input" type="url" value={url} maxLength={500} placeholder="https://…" onChange={e => setUrl(e.target.value)} /></label>
          </>}
          {error && <p className="v4-error-box" role="alert">{error}</p>}
          <div className="cmp-foot">
            {l.status !== 'no' && l.status !== 'live' && <Button size="sm" onClick={() => void move('live')}>It’s live</Button>}
            {(l.status === 'ready' || l.status === 'check') && <Button size="sm" variant="secondary" onClick={() => void move('sent')}>Sent, waiting</Button>}
            {l.status !== 'ready' && <Button size="sm" variant="quiet" onClick={() => void move('ready')}>Back to ready</Button>}
            {(l.status === 'ready' || l.status === 'check') && <Button size="sm" variant="quiet" onClick={() => void move('no')}>Not possible</Button>}
          </div>
        </div>
      )}
    </li>
  )
}
