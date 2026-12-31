'use client'

/** Someone who only got in touch so far: who they are, how to reach them, and their timeline. With an account or a stay they have the person's own page (PersonPage.tsx) */
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Icon } from '@/core/components/v4'
import { colorForId, fmtDate, initialForName } from '@/core/lib/format'
import { createClient } from '@/core/lib/supabase/client'
import { AddPerson } from '@/modules/m20-stays/admin/AddPerson'
import { Inline } from '@/modules/m20-stays/admin/Inline'
import { COMMUNITY_TZ, whatsappLink } from '@/modules/m20-stays/lib/show'
import '@/modules/m20-stays/panel.css'
import '@/modules/m20-stays/rooms.css'
import { isOpen, leadName, leadState, phoneWords, SOURCE_WORDS, STATE_LABEL, waits, type Lead } from './leads'
import { LeadCloses, SamePerson } from './LeadActs'
import Timeline, { ToTimeline } from './Timeline'
import type { TimelinePage } from './timeline-words'
import './people.css'

export default function LeadPage({ lead: l, same, timeline, today, link }: { lead: Lead; same: Lead[]; timeline: TimelinePage | null; today: string; link: { name: string; source: string } | null }) {
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const [another, setAnother] = useState(false)
  const change = (what: string, text?: string) => (createClient() as unknown as SupabaseClient).rpc('lead_change', { p_lead: l.id, p_what: what, p_text: text ?? null })
  const save = (what: string) => async (v: string) => { const r = await change(what, v); if (!r.error) router.refresh(); return r.error?.message ?? null }
  const name = leadName(l), state = leadState(l), wa = whatsappLink(l.phones[0] && phoneWords(l.phones[0]))
  // The conversation they wrote in last, else the first way we have to write to them
  const inbox = timeline?.items.find(i => i.href?.startsWith('/admin/inbox?open='))?.href ?? (l.phones[0] ? `/admin/inbox?open=wa:${l.phones[0]}` : l.emails[0] ? `/admin/inbox?open=em:${l.emails[0]}` : null)
  const at = (iso: string) => fmtDate(iso, 'dayTime', { timeZone: COMMUNITY_TZ, yearIfOther: true })
  return (
    <div className="v4-page v4-page--wide ppl">
      <Link href="/people/leads" className="v4-back"><Icon name="left" size={14} /><span translate="no">Leads</span></Link>
      <header className="ppl-head">
        <span className="ppl-av ppl-av--big" style={{ background: colorForId(l.id) }} aria-hidden="true">{l.name ? initialForName(l.name) : <Icon name="user" size={28} />}</span>
        <div>
          <h1 className="v4-ph__title" translate="no">{name}</h1>
          <p>{state && <span className={`ld-state ld-state--${state}`}>{STATE_LABEL[state]}</span>} {state && isOpen(state) && waits(l) && <span className="ppl-late">Waiting for us</span>}</p>
        </div>
        <div className="ppl-head__acts">
          <ToTimeline />
          {inbox && <Button size="sm" icon="inbox" href={inbox}>Answer in the Inbox</Button>}
          {wa && <a className="v4-btn v4-btn--secondary v4-btn--sm" href={wa} target="_blank" rel="noopener noreferrer"><Icon name="chat" size={16} /><span>WhatsApp</span></a>}
        </div>
      </header>

      <div className="ld-page">
        <div className="ld-side">
          <section className="v4-card ppl-card">
            <h2><Icon name="user" size={20} />Who they are</h2>
            <dl className="pp-dl ppl-edits">
              <Inline label="Name" value={l.name ?? ''} placeholder="Add their name" can save={save('name')} max={200} />
              {l.phones.map(p => <Has key={p} label="Phone">{phoneWords(p)}</Has>)}
              {(another || !l.phones.length) && <Inline key={`p${l.phones.length}`} label={l.phones.length ? 'Another' : 'Phone'} kind="tel" value="" placeholder={l.phones.length ? 'Add another number' : 'Add, like +506 8888 0000'} can undo={false} save={save('phone')} />}
              {l.emails.map(e => <Has key={e} label="Email">{e}</Has>)}
              {(another || !l.emails.length) && <Inline key={`e${l.emails.length}`} label={l.emails.length ? 'Another' : 'Email'} kind="email" value="" placeholder={l.emails.length ? 'Add another email' : 'Add'} can undo={false} save={save('email')} />}
            </dl>
            {!another && (l.phones.length > 0 || l.emails.length > 0) && <button type="button" className="tl-more" onClick={() => setAnother(true)}>Another number or email</button>}
            {another && <p className="ppl-none">If someone else here has that number or email, the two become one person.</p>}
            {!!l.labels?.length && <p>{l.labels.map(x => <span key={x} className="ppl-tag" translate="no">{x}</span>)}</p>}
          </section>
          <section className="v4-card ppl-card">
            <h2><Icon name="flag" size={20} />What now</h2>
            <p><span>{SOURCE_WORDS[l.source]}</span>, {at(l.first_seen_at)}</p>
            <div className="ppl-does">
              {l.name && <Button size="sm" icon="bed" onClick={() => setAdding(true)}>Give them a stay</Button>}
              <LeadCloses lead={l} />
            </div>
            {!l.name && <p className="ppl-none">Add their name to give them a stay.</p>}
            {l.closed_as === 'not_interested' && <p className="ppl-none">They open again by themselves if they write.</p>}
          </section>
          <SamePerson lead={l} same={same} />
        </div>
        <Timeline who={{ lead: l.id }} first={timeline} link={link} />
      </div>
      {adding && l.name && <AddPerson start={{ person: { profileId: null, name: l.name, phone: l.phones[0] ? phoneWords(l.phones[0]) : '', email: l.emails[0] ?? '' } }} today={today} onClose={() => setAdding(false)} onDone={() => { setAdding(false); router.refresh() }} />}
    </div>
  )
}

function Has({ label, children }: { label: string; children: string }) {
  return <><dt>{label}</dt><dd translate="no">{children}</dd></>
}
