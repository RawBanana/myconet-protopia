'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/client'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, Chip, ChipRow, EmptyState, PageHeader, Result } from '@/core/components/v4'
import { fmtDate, plural } from '@/core/lib/format'
import AccountForm from './AccountForm'
import {
  CATEGORIES, LOGIN_WITH, MISSING, STATUS, costLine, handoverText, logWords, passwordLine, pick, secondStep,
  type Account, type Board, type LogLine, type Row, type Show,
} from './accounts'
import './accounts.css'

const db = () => createClient() as unknown as SupabaseClient
const listed = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

/** Accounts and logins: what the community has, whose it is and how to get in. Passwords are only in the password manager */
export default function AccountsPage({ board, tabs, openId }: { board: Board; tabs: ReactNode; openId: string | null }) {
  const router = useRouter()
  const [show, setShow] = useState<Show>('all')
  const [find, setFind] = useState('')
  const [open, setOpen] = useState<string | null>(openId)
  const [adding, setAdding] = useState(false)
  const [side, setSide] = useState<'access' | 'history' | null>(null)
  const [said, setSaid] = useState('')
  const canEdit = board.role === 'admin' || board.role === 'edit'
  const rows = pick(board.accounts, show, find)
  const count = (s: Show) => pick(board.accounts, s, '').length

  const close = () => { setOpen(null); setAdding(false); if (openId) router.replace('/admin/accounts', { scroll: false }) }
  async function copy(ids: string[]) {
    setSaid('')
    const { data, error } = await db().rpc('account_read', { p_ids: ids, p_how: 'copied' })
    if (error) { setSaid(error.message); return }
    try {
      await navigator.clipboard.writeText(handoverText(data as Account[], fmtDate(new Date(), 'year')))
      setSaid(`Copied ${plural(ids.length, 'account')}, without passwords. Paste it into a message or a document.`)
    } catch { setSaid('Your browser didn’t allow copying. Try again.') }
  }

  return (
    <div className="v4-page">
      <PageHeader title="Accounts and logins" subtitle="Every account we have elsewhere: whose it is, how to get in, and what the next person needs to know."
        actions={canEdit ? <Button size="sm" icon="plus" onClick={() => setAdding(true)}>Add an account</Button> : undefined} />
      {tabs}
      <p className="acc-hint">Passwords and codes are never kept here. Each account links to its entry in the password manager.</p>
      <div className="acc-bar">
        <ChipRow>
          <Chip on={show === 'all'} onClick={() => setShow('all')} count={count('all')}>All</Chip>
          <Chip on={show === 'missing'} onClick={() => setShow('missing')} count={count('missing')}>Something missing</Chip>
          {count('closed') > 0 && <Chip on={show === 'closed'} onClick={() => setShow('closed')} count={count('closed')}>Closed</Chip>}
        </ChipRow>
        <input className="v4-input" type="search" aria-label="Find an account or a person" placeholder="Find an account or a person" value={find} onChange={e => setFind(e.target.value)} />
      </div>
      {!rows.length && <EmptyState icon="key" title={board.accounts.length ? 'Nothing here' : 'No accounts yet'} text={board.accounts.length ? 'Try another word or filter.' : 'Add the first one: the website, the email, a booking site.'} />}
      {CATEGORIES.map(c => {
        const list = rows.filter(r => r.category === c.key)
        return list.length > 0 && (
          <section key={c.key} aria-label={c.label}>
            <h2 className="acc-group">{c.label}</h2>
            <ul className="acc-list">{list.map(r => <li key={r.id}><AccountRow row={r} onOpen={() => setOpen(r.id)} /></li>)}</ul>
          </section>
        )
      })}
      <div className="acc-foot">
        {rows.length > 0 && <Button variant="secondary" size="sm" onClick={() => copy(rows.map(r => r.id))}>Copy {rows.length === 1 ? 'this one' : `these ${rows.length}`} for a handover</Button>}
        {board.role === 'admin' && <Button variant="secondary" size="sm" onClick={() => setSide('access')}>Who can see this</Button>}
        {board.role === 'admin' && <Button variant="secondary" size="sm" onClick={() => setSide('history')}>Full history</Button>}
      </div>
      {said && <p className="acc-hint" role="status">{said}</p>}

      {adding && <ModalShell title="Add an account" onClose={close} maxWidth={640}><AccountForm account={null} people={board.people ?? []} onDone={close} onCancel={close} /></ModalShell>}
      {open && <AccountDialog key={open} id={open} missing={board.accounts.find(r => r.id === open)?.missing ?? []} board={board} canEdit={canEdit} onClose={close} />}
      {side === 'access' && <AccessDialog board={board} onClose={() => setSide(null)} />}
      {side === 'history' && <ModalShell title="Full history" onClose={() => setSide(null)} maxWidth={640}><div className="acc-log"><History id={null} /></div></ModalShell>}
    </div>
  )
}

function AccountRow({ row: r, onOpen }: { row: Row; onOpen: () => void }) {
  return (
    <button type="button" className="acc-row" onClick={onOpen}>
      <span>
        <b>{r.name}</b>
        {r.used_for && <small>{r.used_for}</small>}
        <small>{[r.owner ? `Looked after by ${r.owner}` : 'Nobody looks after it yet', r.mfa === 'on' && r.mfa_holder && `second step with ${r.mfa_holder}`, r.renews_on && `renews ${fmtDate(r.renews_on, 'year')}`].filter(Boolean).join(' · ')}</small>
      </span>
      <span>{r.status !== 'active' ? <Result tone="neutral">{STATUS[r.status]}</Result> : r.missing.length ? <Result tone="attention">{plural(r.missing.length, 'thing')} missing</Result> : <Result tone="good">Ready to hand over</Result>}</span>
    </button>
  )
}

function AccountDialog({ id, missing, board, canEdit, onClose }: { id: string; missing: Row['missing']; board: Board; canEdit: boolean; onClose: () => void }) {
  const [account, setAccount] = useState<Account | null>(null)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const [said, setSaid] = useState('')
  const load = useCallback(async () => {
    const { data, error: e } = await db().rpc('account_read', { p_ids: [id] })
    if (e) setError(e.message)
    else { setError(''); setAccount((data as Account[])[0] ?? null) }
  }, [id])
  // Once for each opening: reading is written down
  const asked = useRef(false)
  useEffect(() => { if (!asked.current) { asked.current = true; void load() } }, [load])

  async function copyOne() {
    if (!account) return
    const { error: e } = await db().rpc('account_read', { p_ids: [id], p_how: 'copied' })
    if (e) { setError(e.message); return }
    try {
      await navigator.clipboard.writeText(handoverText([account], fmtDate(new Date(), 'year')))
      setSaid('Copied, without the password.')
    } catch { setSaid('Your browser didn’t allow copying. Try again.') }
  }
  async function works() {
    const { error: e } = await db().rpc('account_checked', { p_id: id })
    if (e) setError(e.message)
    else { setSaid('Written down: it works.'); void load() }
  }

  const a = account
  return (
    <ModalShell title={a?.name ?? 'Account'} onClose={onClose} maxWidth={640}>
      {error && <p className="v4-error-box" role="alert">{error}</p>}
      {!a && !error && <p className="acc-hint">Opening…</p>}
      {a && editing && <AccountForm account={a} people={board.people ?? []} onDone={() => { setEditing(false); void load() }} onCancel={() => setEditing(false)} />}
      {a && !editing && (
        <>
          {missing.length > 0 && a.status !== 'closed' && <p className="acc-todo">Still missing: {listed(missing.map(m => MISSING[m]))}.</p>}
          <dl className="acc-facts">
            <Fact name="What for">{a.used_for}</Fact>
            <Fact name="Sign in at">{a.login_url && <a href={a.login_url} target="_blank" rel="noopener noreferrer">{a.login_url}</a>}</Fact>
            <Fact name="Login">{a.login_name ?? 'Not known yet'}</Fact>
            <Fact name="Way in">{LOGIN_WITH[a.login_with]}</Fact>
            <Fact name="Password">{passwordLine(a)}</Fact>
            <Fact name="Second step">{secondStep(a)}</Fact>
            <Fact name="Recovery codes">{a.mfa === 'on' && (a.recovery ? `With ${a.recovery}` : 'Nobody knows who has them')}</Fact>
            <Fact name="Whose it is">{a.owner ?? 'Not known yet'}</Fact>
            <Fact name="Also gets in">{a.backup ?? 'Nobody yet'}</Fact>
            <Fact name="Cost">{costLine(a)}{a.renews_on && `, renews ${fmtDate(a.renews_on, 'year')}`}</Fact>
            <Fact name="For the next person">{a.note}</Fact>
            <Fact name="Last checked">{a.checked_at ? `${fmtDate(a.checked_at, 'year')}${a.checked_by ? ` by ${a.checked_by}` : ''}` : 'Never'}</Fact>
          </dl>
          <div className="acc-do">
            {a.vault_url && <a className="v4-btn v4-btn--primary" href={a.vault_url} target="_blank" rel="noopener noreferrer" onClick={() => { void db().rpc('account_read', { p_ids: [id], p_how: 'password' }) }}><span>Open the password entry</span></a>}
            {canEdit && <Button variant="secondary" onClick={() => setEditing(true)}>Change</Button>}
            <Button variant="secondary" onClick={copyOne}>Copy for a handover</Button>
            <Button variant="quiet" onClick={works}>I signed in, it works</Button>
          </div>
          {said && <p className="acc-hint" role="status" style={{ marginTop: 12 }}>{said}</p>}
          <HistoryFold id={id} />
        </>
      )}
    </ModalShell>
  )
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return children ? <div><dt>{name}</dt><dd>{children}</dd></div> : null
}

function HistoryFold({ id }: { id: string }) {
  const [on, setOn] = useState(false)
  return <details className="acc-log" onToggle={e => setOn(e.currentTarget.open)}><summary>Who changed or opened it</summary>{on && <History id={id} />}</details>
}

function History({ id }: { id: string | null }) {
  const [lines, setLines] = useState<LogLine[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let gone = false
    void db().rpc('account_history', { p_id: id }).then(({ data, error: e }) => { if (!gone) { if (e) setError(e.message); else setLines(data as LogLine[]) } })
    return () => { gone = true }
  }, [id])
  if (error) return <p className="v4-error-box" role="alert">{error}</p>
  if (!lines) return <p className="acc-hint">Reading…</p>
  return (
    <ul>{lines.map(l => (
      <li key={l.id}><time dateTime={l.at}>{fmtDate(l.at, 'yearTime')}</time>
        <b>{l.by_name}</b> {id ? '' : `${l.account ?? 'Who can see this'}: `}{logWords(l)}</li>
    ))}</ul>
  )
}

/** Admins always see everything; here they let others in */
function AccessDialog({ board, onClose }: { board: Board; onClose: () => void }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const access = board.access ?? []
  async function set(person: string, how: string) {
    if (!person) return
    setBusy(true); setError('')
    const { error: e } = await db().rpc('account_access', { p_person: person, p_how: how })
    setBusy(false)
    if (e) setError(e.message)
    else router.refresh()
  }
  return (
    <ModalShell title="Who can see this" onClose={onClose}>
      <p className="acc-hint">Admins see and change every account. Someone named on an account sees that one. Let others in here. This doesn’t give them the passwords: that’s done in the password manager.</p>
      {access.map(p => (
        <label key={p.id} className="acc-access"><span>{p.name}</span>
          <select className="v4-input" value={p.can_edit ? 'edit' : 'see'} disabled={busy} onChange={e => set(p.id, e.target.value)}>
            <option value="see">Can see</option><option value="edit">Can see and change</option><option value="none">Take away</option>
          </select></label>
      ))}
      <label className="acc-access"><span>Let someone in</span>
        <select className="v4-input" value="" disabled={busy} onChange={e => set(e.target.value, 'see')}>
          <option value="">Choose…</option>
          {(board.people ?? []).filter(p => !access.some(x => x.id === p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
      {error && <p className="v4-error-box" role="alert">{error}</p>}
    </ModalShell>
  )
}
