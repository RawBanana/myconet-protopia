'use client'
import { useEffect, useState } from 'react'
import { Button, type IconName } from '@/core/components/v4'
import { ModalShell } from '@/core/components/ModalShell'
import { chatDb } from './live'
import { Face, Tile } from './bits'
import GroupDialog from './GroupDialog'
import { KINDS, type GroupKind, type OpenGroup, type Person } from './lib'

const ICONS: Record<Exclude<GroupKind, 'direct'>, IconName> = { private: 'lock', open: 'users', outside: 'globe' }

/** Something new in the chat: write to one person, start a group of any kind, or join an open one */
export default function StartDialog({ me, open, onUnblock, onClose, onDone }: { me: string; open: number; onUnblock: (person: string) => Promise<string | null>; onClose: () => void; onDone: (open?: string | null) => Promise<void> }) {
  const [step, setStep] = useState<GroupKind | null>(null)
  const [groups, setGroups] = useState<OpenGroup[] | null>(null)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [blocked, setBlocked] = useState<Person[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) void chatDb().rpc('chat_open_groups').then(({ data, error: e }) => { if (e) setError(e.message); else setGroups(data as OpenGroup[]) })
  }, [open])
  useEffect(() => {
    if (step === 'direct') void chatDb().rpc('chat_findable').then(({ data, error: e }) => { if (e) setError(e.message); else setPeople(data as Person[]) })
  }, [step])
  useEffect(() => { void chatDb().rpc('chat_blocked').then(({ data }) => { if (data) setBlocked(data as Person[]) }) }, [])
  const go = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true); setError('')
    const { data, error: e } = await chatDb().rpc(fn, args)
    if (e) { setError(e.message); setBusy(false) } else await onDone(data as string)
  }

  if (step && step !== 'direct') return <GroupDialog group={null} kind={step} me={me} onClose={onClose} onDone={onDone} />
  const found = (people ?? []).filter(p => p.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <ModalShell title={step ? 'Write to someone' : 'Start a chat'} onClose={onClose}>
      <div className="chat-form">
        {!step ? <>
          <div className="chat-kinds">
            <button type="button" onClick={() => setStep('direct')}><Tile icon="chat" /><span><b>Write to someone</b><small>Only the two of you</small></span></button>
            {KINDS.map(k => <button key={k.key} type="button" onClick={() => setStep(k.key)}><Tile icon={ICONS[k.key]} /><span><b>{k.label}</b><small>{k.line}</small></span></button>)}
          </div>
          {open > 0 && <>
            <h3>Open groups</h3>
            {groups === null ? !error && <p className="chat-quiet">Loading…</p> : <ul className="chat-pick chat-pick--open">{groups.map(g => <li key={g.id}>
              <span translate="no"><b>{g.name}</b>{g.about && <small>{g.about}</small>}</span>
              <small>{g.people} {g.people === 1 ? 'person' : 'people'}</small>
              <Button size="sm" disabled={busy} onClick={() => void go('chat_group_enter', { p_topic: g.id })} aria-label={`Join ${g.name}`}>Join</Button>
            </li>)}</ul>}
          </>}
          {blocked.length > 0 && <>
            <h3>People you blocked</h3>
            <ul className="chat-pick">{blocked.map(p => <li key={p.id}><Face {...p} /><span translate="no">{p.name}</span>
              <Button size="sm" variant="secondary" disabled={busy} aria-label={`Unblock ${p.name}`} onClick={() => { setBusy(true); void onUnblock(p.id).then(e => { if (e) setError(e); else setBlocked(b => b.filter(x => x.id !== p.id)); setBusy(false) }) }}>Unblock</Button></li>)}</ul>
          </>}
        </> : <>
          <label>Who<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find someone" autoFocus /></label>
          {people === null ? !error && <p className="chat-quiet">Loading…</p> : !found.length ? <p className="chat-quiet">Nobody by that name.</p>
            : <div className="chat-kinds chat-kinds--people">{found.map(p => <button key={p.id} type="button" disabled={busy} onClick={() => void go('chat_direct', { p_person: p.id })}><Face {...p} /><span translate="no">{p.name}</span></button>)}</div>}
          <small>Only the two of you see it, and the portal doesn’t read it. If someone reports a message, the admins see that one.</small>
        </>}
        {error && <p role="alert" className="chat-form__err">{error}</p>}
        <div className="chat-form__foot">{step && <Button variant="secondary" onClick={() => { setStep(null); setError('') }}>Back</Button>}<Button variant="quiet" onClick={onClose}>Cancel</Button></div>
      </div>
    </ModalShell>
  )
}
