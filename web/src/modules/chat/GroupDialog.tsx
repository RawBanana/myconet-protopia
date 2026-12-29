'use client'
import { useEffect, useState } from 'react'
import { Button } from '@/core/components/v4'
import { ModalShell } from '@/core/components/ModalShell'
import { chatDb } from './live'
import { Face } from './bits'
import type { Member, Person, Topic } from './lib'

/**
 * A group of people's own: start one, or see who is in it. Anyone in it adds people; whoever looks after it changes the name,
 * takes people out and closes it (the database decides, chat_group_*). `onDone` with an address opens that chat, with null none.
 */
export default function GroupDialog({ group, me, onClose, onDone }: {
  group: Topic | null; me: string; onClose: () => void; onDone: (open?: string | null) => Promise<void>
}) {
  const [name, setName] = useState(group?.name ?? '')
  const [about, setAbout] = useState(group?.about ?? '')
  const [members, setMembers] = useState<Member[] | null>(null)
  const [all, setAll] = useState<Person[] | null>(null)
  const [chosen, setChosen] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(!group)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sure, setSure] = useState<string | null>(null)
  const id = group?.id
  const owner = !group || !!group.owner

  useEffect(() => {
    if (!id) return
    void chatDb().rpc('chat_group_people', { p_topic: id }).then(({ data, error: e }) => { if (e) setError(e.message); else setMembers(data as Member[]) })
  }, [id])
  useEffect(() => {
    if (!adding) return
    void chatDb().rpc('chat_findable').then(({ data, error: e }) => { if (e) setError(e.message); else setAll(data as Person[]) })
  }, [adding])

  const act = async (fn: string, args: Record<string, unknown>, then: (data: unknown) => Promise<void> | void) => {
    setBusy(true); setError(''); setSure(null)
    const { data, error: e } = await chatDb().rpc(fn, args)
    if (e) setError(e.message); else await then(data)
    setBusy(false)
  }
  const reread = async () => {
    const { data } = await chatDb().rpc('chat_group_people', { p_topic: id })
    if (data) setMembers(data as Member[])
  }
  const free = (all ?? []).filter(p => !members?.some(m => m.id === p.id))
  const shown = free.filter(p => chosen.includes(p.id) || p.name.toLowerCase().includes(q.trim().toLowerCase()))

  const picker = <>
    <label>Who is in it<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find someone" /></label>
    {all === null ? !error && <p className="chat-quiet">Loading…</p> : !shown.length ? <p className="chat-quiet">Nobody by that name.</p>
      : <div className="chat-pick" role="group" aria-label="People">{shown.map(p => <label key={p.id}>
        <Face {...p} /><span>{p.name}</span>
        <input type="checkbox" checked={chosen.includes(p.id)} onChange={e => setChosen(c => (e.target.checked ? [...c, p.id] : c.filter(x => x !== p.id)))} />
      </label>)}</div>}
  </>

  return (
    <ModalShell title={group ? group.name : 'Start a group'} onClose={onClose}>
      <form className="chat-form" onSubmit={e => {
        e.preventDefault()
        void act('chat_group_save', { p_id: id ?? null, p_name: name, p_about: about, ...(group ? {} : { p_people: chosen }) }, d => onDone(group ? undefined : d as string))
      }}>
        {owner && <>
          <label>Name<input value={name} onChange={e => setName(e.target.value)} maxLength={60} required autoFocus={!group} /></label>
          <label>What it’s for<input value={about} onChange={e => setAbout(e.target.value)} maxLength={200} placeholder="You can leave this empty" /></label>
        </>}
        {!group && picker}
        {group && <>
          <h3>{members ? `${members.length} ${members.length === 1 ? 'person' : 'people'}` : 'People'}</h3>
          {members === null ? !error && <p className="chat-quiet">Loading…</p> : <ul className="chat-pick">{members.map(m => <li key={m.id}>
            <Face {...m} /><span>{m.id === me ? 'You' : m.name}{m.owner && ' · looks after it'}</span>
            {owner && m.id !== me && (sure === m.id
              ? <Button size="sm" variant="danger" disabled={busy} onClick={() => void act('chat_group_remove', { p_topic: id, p_person: m.id }, reread)}>Yes, take out</Button>
              : <Button size="sm" variant="quiet" onClick={() => setSure(m.id)}>Take out</Button>)}
          </li>)}</ul>}
          {adding ? <>
            {picker}
            <small>They’ll see everything written here before.</small>
            <Button size="sm" disabled={busy || !chosen.length} onClick={() => void act('chat_group_add', { p_topic: id, p_people: chosen }, async () => { setChosen([]); setQ(''); setAdding(false); await reread() })}>Add {chosen.length || ''}</Button>
          </> : <Button size="sm" variant="secondary" icon="plus" onClick={() => setAdding(true)}>Add people</Button>}
        </>}
        <small>Only the people in the group see it, and the portal doesn’t read it. If someone reports a message, the admins see that one.</small>
        {error && <p role="alert" className="chat-form__err">{error}</p>}
        <div className="chat-form__foot">
          {owner && <Button type="submit" disabled={busy || !name.trim() || (!!group && name === group.name && about === group.about)}>{group ? 'Save' : 'Start the group'}</Button>}
          <Button variant="secondary" onClick={onClose}>{group ? 'Done' : 'Cancel'}</Button>
          {group && (sure === 'leave'
            ? <Button variant="danger" disabled={busy} onClick={() => void act('chat_group_remove', { p_topic: id, p_person: me }, () => onDone(null))}>Yes, leave</Button>
            : <Button variant="quiet" onClick={() => setSure('leave')}>Leave</Button>)}
          {group && owner && (sure === 'close'
            ? <Button variant="danger" disabled={busy} onClick={() => void act('chat_group_close', { p_topic: id }, () => onDone(null))}>Yes, close it for everyone</Button>
            : <Button variant="quiet" onClick={() => setSure('close')}>Close the group</Button>)}
        </div>
      </form>
    </ModalShell>
  )
}
