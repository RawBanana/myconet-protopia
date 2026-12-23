/** The side panel's shared parts: a section with its list of facts, and the money as rows of that list */
import { Fragment } from 'react'
import { Icon, Result, type IconName } from '@/core/components/v4'
import { money } from '../lib/show'
import type { StayMoney } from '../lib/money'
import type { StayDetail } from './admin-server'

export function Sec({ icon, title, children }: { icon: IconName; title: string; children: React.ReactNode }) {
  return (
    <section className="pp-sec pp-sec--facts">
      <h3><Icon name={icon} size={14} /> {title}</h3>
      <dl className="pp-dl">{children}</dl>
    </section>
  )
}

/** Deal and payment, compact: the stay page's breakdown (StayPage › MoneyView) as rows of the panel's list */
export function PanelMoney({ m, stay, toCheck }: { m: StayMoney; stay: StayDetail['stay']; toCheck: number }) {
  const $ = (n: number) => money(n, stay.currency)
  const quiet = (t: string) => <span className="sty-quiet">{t}</span>
  const check = toCheck ? <> <Result tone="attention">{toCheck} to check</Result></> : null
  if (m.kind === 'elsewhere') return <><dt>Money</dt><dd>{m.label}</dd></>
  const paid = m.paid > 0 ? <><dt>Paid</dt><dd>{$(m.paid)}{check}</dd></> : null
  const extras = m.extras > 0 ? <><dt>Extras</dt><dd>{$(m.extras)}</dd></> : null
  if (stay.stage === 'not_coming') return <><dt>Paid</dt><dd>{m.paid > 0 ? $(m.paid) : quiet('Nothing')}{quiet(stay.closed_as === 'declined' ? ' · declined' : ' · cancelled')}</dd></>
  if (m.kind === 'deal') return <>
    <dt>Total</dt><dd><b>{$(m.total)}</b>{m.note ? quiet(` · ${m.note}`) : null}</dd>
    {m.deposit !== null && <><dt>Deposit</dt><dd>{$(m.deposit)}</dd></>}
    {extras}{paid}
    <dt>Still to pay</dt><dd>{m.due > 0 ? <b>{$(m.due)}</b> : <Result tone="good">Paid</Result>}{!paid && check}</dd>
  </>
  if (m.kind === 'note') return <>
    <dt>Deal</dt><dd>{m.note}</dd>
    <dt>Total</dt><dd>{quiet('Not set yet: set it on the stay page so what they pay shows everywhere')}</dd>
    {extras}{paid}
    {m.due !== null && m.due > 0 && <><dt>Still to pay</dt><dd><b>{$(m.due)}</b>{quiet(' (the extras)')}</dd></>}
  </>
  if (m.kind === 'estimate') return <>
    <dt>Deal</dt><dd>{quiet('No deal yet. By the price list:')}</dd>
    {m.lines.map(l => <Fragment key={l.label}><dt>{l.label}</dt><dd>{l.minus ? '− ' : ''}{$(Math.round(l.amount))}</dd></Fragment>)}
    <dt>About</dt><dd><b>{$(Math.round(m.total))}</b>{m.vat ? quiet(` · ${m.vat}`) : null}</dd>
    {extras}{paid}
  </>
  return <>
    <dt>Total</dt><dd>{quiet(`No total yet${stay.item_id ? '' : ': pick a place and dates for an estimate'}`)}</dd>
    {extras}{paid}
  </>
}
