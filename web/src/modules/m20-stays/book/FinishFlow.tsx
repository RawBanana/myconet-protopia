'use client'

/**
 * Finish booking (proposal module A, after an admin said yes), on the private link: check your answers (and "Create
 * your Protopia Portal account?"), "Your stay" (the stay agreement's summary filled in: room, dates, hours, money; or
 * "Changes wanted"), "How we live here" (the values as cards, then the Community Agreements), "Your stay agreement"
 * (its terms, then one "I agree and sign" for both: their full name and a drawn signature, before any payment; Sonia, 28
 * and 29 Nov), the payment (deposit or the whole stay, and "Pay with Wise" to the Wise link an admin made for this stay;
 * without one, the account details with copy buttons; with neither, "we'll send the details" and no "I paid"), "I paid"
 * with an optional screenshot, then "Almost booked!". One screen each, phone first. Payment is checked by hand: an admin
 * taps Checked. The rest is paid before arrival (Sonia, 29 Nov: reminded 3 days before, again a day later).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '@/core/components/v4'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { COMMUNITY_TZ, dates, day, daysBetween, money, todayKey } from '../lib/show'
import type { StaySettings } from '../lib/config'
import { wisePayLink } from '../lib/wise-link'
import type { PrivateView } from './private-server'
import { AccountBox, KeepPosted } from './AccountBox'
import { DocHead, Folds, Md, ValueCards } from './AgreementText'
import { PhoneField, showPhone } from './PhoneField'
import { SignatureBox, Signed, type Signature } from './SignatureBox'
import type { Agreements } from '../lib/agreements'

type Step = 'answers' | 'stay' | 'live' | 'terms' | 'pay' | 'paid' | 'almost'

export interface FinishExtras {
  settings: Pick<StaySettings, 'wise' | 'agreements'> | null
  values: { title: string; description: string | null }[]
  /** The Community Agreements and the stay agreement from the second brain, the second filled for this stay */
  agreements: Agreements
  hasAccount: boolean
  /** What is still to pay after checked payments (the total plus extra charges) */
  due: number
  /** Extra charges (food, laundry, other) added up; 0 with none */
  extras: number
  /** A payment said "I paid" and not yet checked */
  waiting: boolean
  /** What the money says about VAT ("incl. 10% VAT"; '' for food only or no VAT), as the booking wizard says it */
  vat: string
}

export function FinishFlow({ v, token, x, balance = false, closing = false, onClose }: {
  v: PrivateView; token: string; x: FinishExtras; balance?: boolean
  /** The private page is reading the stay again before closing this (so it never shows the screen from before) */
  closing?: boolean
  onClose: () => void
}) {
  const s = v.stay
  const fin = s.answers.finish ?? {}
  const ca = x.agreements.community, contract = x.agreements.stay
  // Payment skipped by the team (Booked before: the money is handled outside the portal; Roux, 21 Dec 2026): only the
  // answers and the agreements, and signing closes it
  const noPay = !balance && !!s.booked_before && s.stage !== 'confirmed'
  const steps: Step[] = useMemo(() => balance ? ['pay', 'paid', 'almost']
    : ['answers', 'stay', 'live', ...(contract ? ['terms' as Step] : []), ...(noPay ? [] : ['pay', 'paid', 'almost'] as Step[])], [balance, contract, noPay])
  // The last reading screen carries the one "I agree"
  const agreeAt: Step = contract ? 'terms' : 'live'
  const stayChecked = !!fin.room_at && (!s.hours_per_week || !!fin.hours_at)
  const first = balance ? 0 : x.waiting ? steps.indexOf('almost') : s.agreed_at ? steps.indexOf('pay')
    : steps.findIndex(k => (k === 'answers' && !fin.answers_at) || (k === 'stay' && !stayChecked) || k === 'live')
  const [i, setI] = useState(Math.max(0, first))
  const step = steps[i]
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [about, setAbout] = useState(s.answers.about ?? '')
  const [brings, setBrings] = useState(s.answers.what_brings_you ?? '')
  const [phone, setPhone] = useState(v.phone ?? '')
  const [noWa, setNoWa] = useState(s.answers.no_whatsapp === true)
  // Check your answers shows them; Change opens one to edit (never asked twice). An empty answer opens at once
  const [editing, setEditing] = useState<Record<'about' | 'brings' | 'phone', boolean>>({ about: !about, brings: !brings, phone: !phone })
  const [wantAccount, setWantAccount] = useState(!!s.answers.want_account)
  const [change, setChange] = useState<'' | 'stay'>('')
  const [note, setNote] = useState('')
  const [told, setTold] = useState(false)
  // When they agreed (and signed): kept here too, so Back to that screen shows it signed instead of asking again
  const [agreedAt, setAgreedAt] = useState(s.agreed_at)
  // The signature under "I agree": their full name (filled from the booking) and the drawing
  const [sig, setSig] = useState<Signature>({ name: s.signed_name ?? [v.me.first_name, v.me.last_name].filter(Boolean).join(' '), image: null })
  const deposit = Number(s.deposit_amount ?? 0), total = Number(s.total_amount ?? 0)
  // The daily job reminds about the rest 3 days before arrival; closer than that, only the date (Sonia, 6 Dec)
  const remindLater = !!s.check_in && daysBetween(todayKey(COMMUNITY_TZ), s.check_in) > 3
  const [kind, setKind] = useState<'deposit' | 'full' | 'balance'>(balance ? 'balance' : 'deposit')
  const amount = kind === 'deposit' ? deposit : kind === 'full' ? total : x.due
  // What to write in Wise's reference: their full name (Sonia, 29 Nov: easy to remember), after the stay's code when
  // they copy it, so a reference cut short by the bank still keeps the code
  const payRef = [s.ref, v.me.first_name, v.me.last_name].filter(Boolean).join(' ')
  // The Wise link an admin made for this payment (a link carries its amount): the deposit's, or the balance's.
  // The whole stay with both links: the deposit's, then the balance's, then one "I paid" (QA re-test, 29 Nov: Whole stay
  // only said "We'll send details on WhatsApp")
  const adminLink = (kind === 'deposit' ? s.pay_link : kind === 'balance' ? s.balance_link : null) || ''
  const wiseBoth = kind === 'full' && s.pay_link && s.balance_link ? [s.pay_link, s.balance_link] : null
  // Otherwise the community's own Wise link with this payment's amount, currency and reference filled in (Sonia, 1 Dec:
  // "a specific receive amount based on the booking $ amount"; lib/wise-link.ts). Only with neither: the account details
  const wiseLink = adminLink || (wiseBoth ? '' : wisePayLink(x.settings?.wise.payMe, amount, s.currency, payRef))
  const [file, setFile] = useState<File | null>(null)
  const [copied, setCopied] = useState('')
  const ready = !!x.settings?.wise.details.some(d => d.value.trim())
  const [opened, setOpened] = useState(false)
  // No Wise link and no account details: nothing to pay with yet, so no "I paid" (the team sends the details)
  const canPay = !!wiseLink || !!wiseBoth || ready
  // Each step starts at its top (the reading screens are long)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => { body.current?.scrollTo(0, 0) }, [i])

  async function post(body: Record<string, unknown>) {
    const res = await fetch(`/api/stays/link/${token}/finish`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const out = await res.json().catch(() => ({})) as { error?: string; told?: boolean }
    if (!res.ok) throw new Error(out.error ?? 'Something went wrong. Please try again.')
    return out
  }

  async function next() {
    setError(''); setBusy(true)
    try {
      if (step === 'answers') await post({ action: 'answers', about, whatBrings: brings, phone, noWhatsapp: noWa, wantAccount })
      if (step === 'stay' && change === 'stay') {
        await post({ action: 'stay', ok: false, note }); setTold(true); setBusy(false); return
      }
      if (step === 'stay') await post({ action: 'stay', ok: true })
      if (step === agreeAt && !agreedAt) {
        if (sig.name.trim().split(/\s+/).length < 2) throw new Error('Type your first and last name to sign.')
        if (!sig.image) throw new Error('Sign in the box with your finger or mouse.')
        await post({ action: 'agree', name: sig.name, signature: sig.image })
        setAgreedAt(new Date().toISOString())
      }
      if (step === 'paid') {
        const f = new FormData(); f.set('kind', kind); if (file) f.set('screenshot', file)
        const res = await fetch(`/api/stays/link/${token}/paid`, { method: 'POST', body: f })
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not send it. Please try again.')
      }
      if (step === 'almost' || (step === 'pay' && !canPay) || i === steps.length - 1) { onClose(); return }
      setI(i + 1)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const copy = (label: string, value: string) => { void navigator.clipboard?.writeText(value); setCopied(label); setTimeout(() => setCopied(''), 1500) }

  const title: Record<Step, string> = {
    answers: 'Check your answers', stay: 'Your stay', live: 'How we live here', terms: 'Your stay agreement',
    pay: balance ? 'Pay the rest of your stay' : 'Payment', paid: 'I paid', almost: balance ? "You're coming!" : 'Almost booked!',
  }
  const help: Record<Step, string> = {
    answers: 'Is this still right? Change anything that has moved on.',
    // VAT once for the whole table, not on every line (QA re-test, 29 Nov)
    stay: `What we said yes to${x.vat ? `; all amounts ${x.vat}` : ''}. If something is off, tell us before you go on.`,
    live: contract ? 'Our values and the Community Agreements. Read them once for this stay.' : 'Read them once for this stay, then agree.',
    terms: 'The terms of your stay. Then sign once for both.',
    pay: 'In the payment\'s reference, write your full name, so we can find it.',
    paid: 'Add a screenshot if you like: it helps us find it.',
    // The rest of a booked stay: they're coming already, never "Almost booked" again (Sonia, 6 Dec)
    almost: balance ? "Thank you for paying the rest. We check every payment by hand, and we'll write to you if anything is off." : "You'll receive your confirmation soon. We're excited to have you.",
  }
  const main: Record<Step, string> = {
    answers: 'Continue', stay: change === 'stay' ? 'Send to the team' : 'Yes, that\'s right',
    live: agreeAt === 'live' && !agreedAt ? 'I agree and sign' : noPay && agreeAt === 'live' ? 'Done' : 'Next', terms: agreedAt ? (noPay ? 'Done' : 'Go to payment') : 'I agree and sign',
    pay: canPay ? 'I paid' : 'Back to your stay', paid: 'Send', almost: 'Back to your stay',
  }

  // Signed already: the name and the date; otherwise the box. Signing is the "I agree": one control, no tick box
  // beside a button that also says "I agree" (QA, 29 Nov). An element, not a component made here: that would start
  // the drawing again on every change
  const sign = agreedAt ? <Signed name={s.signed_name ?? sig.name} at={agreedAt} /> : <SignatureBox value={sig} onChange={v => { setSig(v); setError('') }} disabled={busy} />

  return (
    <div className="sb sb--finish">
      <div className="sb-progress" aria-hidden="true"><span style={{ width: `${((i + 1) / steps.length) * 100}%` }} /></div>
      <div className="sb-body" ref={body}>
        <h1 className="sb-title">{title[step]}</h1>
        <p className="sb-help">{help[step]}</p>

        {step === 'answers' && (
          <div className="sb-fields">
            {/* What they told us, read-only, each with Change (QA, 29 Nov: "never ask twice"); labelled as in the
                booking wizard once open */}
            <div className="sb-about">
              {editing.about
                ? <><label className="sb-q" htmlFor="fin-about"><span className="sb-ask">What are you up to in this world?</span></label>
                    <textarea id="fin-about" className="v4-input" rows={2} value={about} onChange={e => setAbout(e.target.value)} maxLength={1000} placeholder="What you're doing in this life" autoFocus={!!s.answers.about} /></>
                : <div className="sb-check"><Answer label="What you're up to" value={about} onChange={() => setEditing(e => ({ ...e, about: true }))} /></div>}
              {editing.brings
                ? <><label className="sb-q" htmlFor="fin-brings"><span className="sb-ask">What brings you to {COMMUNITY_NAME}?</span></label>
                    <textarea id="fin-brings" className="v4-input" rows={2} value={brings} onChange={e => setBrings(e.target.value)} maxLength={1000} placeholder="A line or two" autoFocus={!!s.answers.what_brings_you} /></>
                : <div className="sb-check"><Answer label={`What brings you to ${COMMUNITY_NAME}`} value={brings} onChange={() => setEditing(e => ({ ...e, brings: true }))} /></div>}
              {editing.phone
                ? <>
                    {/* The same country-code picker and "no WhatsApp" box as the booking wizard's step 6 */}
                    <div className="sb-q"><span className="sb-ask">{noWa ? 'Your phone number' : 'Your WhatsApp'}</span></div>
                    <PhoneField value={phone} onChange={setPhone} label={noWa ? 'Phone number' : 'WhatsApp number'} />
                    <label className="sb-nowa"><input type="checkbox" checked={noWa} onChange={e => setNoWa(e.target.checked)} /> I don&apos;t have WhatsApp. This is my phone number</label>
                  </>
                : <div className="sb-check"><Answer label={noWa ? 'Your phone (no WhatsApp)' : 'Your WhatsApp'} value={showPhone(phone)} onChange={() => setEditing(e => ({ ...e, phone: true }))} /></div>}
            </div>
            {!x.hasAccount && <label className="sb-tick"><input type="checkbox" checked={wantAccount} onChange={e => setWantAccount(e.target.checked)} /> Create your {COMMUNITY_NAME} Portal account?</label>}
          </div>
        )}

        {step === 'stay' && (
          <div className="sb-fields">
            {contract?.parts[0]
              ? <Folds parts={[{ title: '', sections: contract.parts[0].sections }]} />
              : <div className="sb-check">
                  <Fact label="Room" value={v.roomName ?? 'To be agreed'} /><Fact label="Dates" value={dates(s.check_in, s.check_out)} />
                  {!!s.hours_per_week && <Fact label="Hours" value={`${s.hours_per_week} a week${s.skills.length ? `: ${s.skills.join(', ')}` : ''}`} />}
                  {!noPay && <Fact label="Total" value={money(s.total_amount, s.currency)} />}
                </div>}
            {s.deal_note && <div className="sb-check"><Fact label="What follows" value={s.deal_note} /></div>}
            {told ? <p className="sb-note"><Icon name="check" size={14} /> Sent. The team will write to you on WhatsApp; your room stays held.</p>
              : change === 'stay'
                ? <textarea className="v4-input" rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="What would you like to change: the room, the dates, the hours?" aria-label="What would you like to change?" />
                : <button type="button" className="sp-quiet" onClick={() => setChange('stay')}>Changes wanted</button>}
          </div>
        )}

        {step === 'live' && (
          <div className="sb-fields">
            {x.values.length > 0 && <>
              <p className="ag-kicker">Our values</p>
              <ValueCards values={x.values} />
            </>}
            {ca
              ? <>
                  <DocHead doc={ca} />
                  {ca.intro && <div className="ag-intro"><Md md={ca.intro} /></div>}
                  {/* The values are the cards above: the note's own list of them isn't repeated */}
                  <Folds parts={ca.parts.map(p => ({ ...p, sections: x.values.length ? p.sections.filter(sec => !/\bvalues\b/i.test(sec.title)) : p.sections })).filter(p => p.sections.length)} />
                </>
              : x.settings?.agreements.url
                ? <a className="sb-doc" href={x.settings.agreements.url} target="_blank" rel="noopener"><Icon name="file" size={18} /> Read the {x.settings.agreements.title} <Icon name="external" size={14} /></a>
                : <p className="sb-note">The {x.settings?.agreements.title ?? 'Community Agreements'} are being written; the team goes through them with you on arrival.</p>}
            {agreeAt === 'live' && <p className="sb-agree">By signing, I agree to honor these values and the {x.settings?.agreements.title ?? 'Community Agreements'}.</p>}
            {agreeAt === 'live' && sign}
          </div>
        )}

        {step === 'terms' && contract && (
          <div className="sb-fields">
            <DocHead doc={contract} label="" />
            <Folds parts={contract.parts.slice(1)} />
            <p className="sb-agree">By signing, I confirm I&apos;ve read the {ca?.title || x.settings?.agreements.title || 'Community Agreements'}{ca?.version ? ` (version ${ca.version})` : ''} and my stay agreement{contract.version ? ` (version ${contract.version})` : ''}, and I agree to both.</p>
            {sign}
          </div>
        )}

        {step === 'pay' && (
          <div className="sb-fields">
            {!balance && (
              <div className="sb-row">
                <button type="button" className={`sb-chip${kind === 'deposit' ? ' on' : ''}`} aria-pressed={kind === 'deposit'} onClick={() => { setKind('deposit'); setError(''); setOpened(false) }}>Deposit {money(deposit, s.currency)}</button>
                <button type="button" className={`sb-chip${kind === 'full' ? ' on' : ''}`} aria-pressed={kind === 'full'} onClick={() => { setKind('full'); setError(''); setOpened(false) }}>Whole stay {money(total, s.currency)}</button>
              </div>
            )}
            {/* Sonia, 29 Nov: "3 days before you arrive we sent email with a reminder if it wasnt paid - then we remind them
                one day after, then when they arrive we make sure in person" (the daily job, api/stays/daily) */}
            {kind === 'deposit' && !balance && <p className="sb-note">Pay the rest, {money(total - deposit, s.currency)}, before you arrive{remindLater ? <>. We&apos;ll remind you 3 days before.</> : s.check_in ? <> on {day(s.check_in)}.</> : '.'}</p>}
            <div className="sb-check">
              {/* VAT said as the booking wizard says it; the copied amount stays a plain figure */}
              <CopyLine label={x.vat ? `Amount, ${x.vat}` : 'Amount'} value={money(amount, s.currency)} copied={copied} onCopy={copy} />
              <CopyLine label="Reference" value={payRef} copied={copied} onCopy={copy} />
              {!wiseLink && !wiseBoth && ready && x.settings!.wise.details.filter(d => d.value.trim()).map(d => <CopyLine key={d.label} label={d.label} value={d.value} copied={copied} onCopy={copy} />)}
            </div>
            {wiseBoth && <div className="sb-wise2">
              <p className="sb-note">Two Wise payments: the deposit, then the rest. Then tap &quot;I paid&quot;.</p>
              <a className="sb-doc" href={wiseBoth[0]} target="_blank" rel="noopener"><Icon name="external" size={16} /> 1 · Pay the deposit, {money(deposit, s.currency)}</a>
              <a className="sb-doc" href={wiseBoth[1]} target="_blank" rel="noopener"><Icon name="external" size={16} /> 2 · Pay the rest, {money(total - deposit, s.currency)}</a>
            </div>}
            {wiseBoth ? null : wiseLink
              ? opened && <>
                  <p className="sb-note">Paid in Wise? Tap &quot;I paid&quot;.</p>
                  {/* Wise stays at hand after the first tap (a closed tab, a payment that didn't go through) */}
                  <a className="sb-doc" href={wiseLink} target="_blank" rel="noopener"><Icon name="external" size={16} /> Open Wise again</a>
                </>
              : !ready && <p className="sb-note">We&apos;ll send you the payment details {s.answers.no_whatsapp ? 'by phone or text' : 'on WhatsApp'}. Once you&apos;ve paid, come back here.</p>}
            {wiseLink && !opened && <p className="sb-note">Wise opens in a new tab. Pay there, then come back here.</p>}
          </div>
        )}

        {step === 'paid' && (
          <div className="sb-fields">
            <div className="sb-check"><Fact label="You paid" value={`${money(amount, s.currency)}${x.vat ? ` (${x.vat})` : ''} with the reference ${payRef}`} wrap /></div>
            <label className="sb-file">
              <Icon name="image" size={18} /> {file ? file.name : 'Add a screenshot (optional)'}
              <input type="file" accept="image/*,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </div>
        )}

        {step === 'almost' && (
          <div className="sb-fields">
            <KeepPosted token={token} initial={!!s.answers.keep_posted} />
            {!x.hasAccount && <AccountBox token={token} email={v.me.email} open={!!s.answers.want_account || wantAccount} />}
          </div>
        )}
      </div>

      {error && <p className="sb-error" role="alert">{error}</p>}
      <div className="sb-bar">
        {/* Back on every screen but the last: the step before, or (on the first) the stay's page (QA re-test, 29 Nov) */}
        {step === 'almost' ? <span />
          : <button type="button" className="sb-back" onClick={i > 0 ? () => { setError(''); setChange(''); setTold(false); setI(i - 1) } : onClose}><Icon name="left" size={16} /> Back</button>}
        {told ? <button type="button" className="sb-go" onClick={onClose}>Done</button>
          : step === 'pay' && wiseLink && !opened ? <a className="sb-go" href={wiseLink} target="_blank" rel="noopener" onClick={() => setOpened(true)}>Pay with Wise</a>
          : <button type="button" className="sb-go" disabled={busy || closing || (step === 'pay' && canPay && amount <= 0)} onClick={next}>{busy || closing ? 'One moment…' : main[step]}</button>}
      </div>
    </div>
  )
}

/** One answer from the booking, read-only, with Change (an empty one says so) */
function Answer({ label, value, onChange }: { label: string; value: string; onChange: () => void }) {
  return (
    <div className="sb-line sb-line--answer">
      <span><small>{label}</small><b>{value.trim() || 'Not given'}</b></span>
      <button type="button" onClick={onChange} aria-label={`Change ${label}`}>Change</button>
    </div>
  )
}

function Fact({ label, value, more, wrap = false }: { label: string; value: string; more?: string | null; wrap?: boolean }) {
  return <div className={wrap ? 'sb-line sb-line--wrap' : 'sb-line'}><span>{label && <small>{label}</small>}<b>{value}</b>{more && <em>{more}</em>}</span></div>
}

function CopyLine({ label, value, copied, onCopy }: { label: string; value: string; copied: string; onCopy: (l: string, v: string) => void }) {
  return (
    <div className="sb-line">
      <span><small>{label}</small><b>{value}</b></span>
      <button type="button" onClick={() => onCopy(label, value)} aria-label={`Copy ${label}`}>{copied === label ? 'Copied' : 'Copy'}</button>
    </div>
  )
}

/** "You're coming!" and the dates, for the private page once the payment is checked */
export function ComingNote({ v }: { v: PrivateView }) {
  // The same promise as the "You're coming!" email, kept by the team's "Ask about their arrival" (admin/next-action.ts)
  return <p className="sb-note">Arriving {day(v.stay.check_in)}. Two days before, we&apos;ll {v.stay.answers.no_whatsapp ? 'call or text you' : 'message you on WhatsApp'} about your arrival time.</p>
}
