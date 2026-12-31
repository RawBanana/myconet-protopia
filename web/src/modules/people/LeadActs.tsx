'use client'

/** What an admin does with a lead, the same on every page a person can have (LeadPage.tsx, PersonPage.tsx) */
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Icon } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { createClient } from '@/core/lib/supabase/client'
import { useEach } from '@/core/lib/use-each'
import { COMMUNITY_TZ } from '@/modules/m20-stays/lib/show'
import { joining, leadHref, leadName, phoneWords, SOURCE_WORDS, type Lead } from './leads'

const change = async (lead: string, what: string, text: string | null = null) =>
  (createClient() as unknown as SupabaseClient).rpc('lead_change', { p_lead: lead, p_what: what, p_text: text })

/** Close them, or open them again */
export function LeadCloses({ lead: l }: { lead: Lead }) {
  const { run, busy, error } = useEach()
  const does = (what: string, label: string) => <Button size="sm" variant="secondary" disabled={busy('close')} onClick={() => void run('close', () => change(l.id, what))}>{label}</Button>
  return (
    <>
      {l.closed_as ? does('reopen', 'Open again') : <>{does('not_interested', 'Not interested')}{does('not_lead', 'Not a lead')}</>}
      {error('close') && <p className="rp-bad" role="alert">{error('close')}</p>}
    </>
  )
}

/** Others with this name who may be this person again: look, then join. Joining can't be undone, so it asks once more */
export function SamePerson({ lead: me, same }: { lead: Lead; same: Lead[] }) {
  const router = useRouter()
  const { run, busy, error } = useEach()
  const [sure, setSure] = useState<string | null>(null)
  if (!same.length) return null
  const join = async (other: Lead) => {
    const j = joining(me, other)
    if (!j) return
    const ok = await run(other.id, () => change(j.into.id, j.what, j.text))
    setSure(null)
    if (ok && j.into.id !== me.id) router.replace(leadHref(j.into))
  }
  return (
    <section className="v4-card ppl-card">
      <h2><Icon name="user" size={20} />Maybe the same person</h2>
      <ul className="ld-same">{same.map(o => (
        <li key={o.id}>
          <Link href={leadHref(o)} prefetch={false}><b translate="no">{leadName(o)}</b></Link>
          {[...o.phones.map(phoneWords), ...o.emails].map(x => <span key={x} translate="no">{x}</span>)}
          <span><span>{SOURCE_WORDS[o.source]}</span>, {fmtDate(o.first_seen_at, 'day', { timeZone: COMMUNITY_TZ, yearIfOther: true })}</span>
          {sure === o.id ? <>
            <p>They become one person with one timeline. This can’t be undone.</p>
            <div className="ppl-does">
              <Button size="sm" disabled={busy(o.id)} onClick={() => void join(o)}>Join them</Button>
              <Button size="sm" variant="quiet" disabled={busy(o.id)} onClick={() => setSure(null)}>Cancel</Button>
            </div>
          </> : <div className="ppl-does"><Button size="sm" variant="secondary" onClick={() => setSure(o.id)}>Same person</Button></div>}
          {error(o.id) && <p className="rp-bad" role="alert">{error(o.id)}</p>}
        </li>
      ))}</ul>
    </section>
  )
}
