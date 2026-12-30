'use client'
import { useEffect, useState } from 'react'
import { Button } from '@/core/components/v4'
import { ModalShell } from '@/core/components/ModalShell'
import { chatDb } from './live'
import { Face } from './bits'
import { KINDS, type GroupKind, type Member, type Person, type Topic } from './lib'

/**
 * A group of people's own: start one, or see who is in it. Anyone in it adds people; whoever looks after it changes the name,
 * takes people out, shares the group's link and closes it (the database decides, chat_group_* and chat_invite). `kind` says who
 * gets in; it's chosen when the group starts, since what was written for a few never opens to more. `onDone` with an address opens that chat, with null none.
 */
export default function GroupDialog({ group, kind, me, community = true, blocked = false, onBlock, onClose, onDone }: {
  group: Topic | null; kind: GroupKind; me: string; community?: boolean; blocked?: boolean; onBlock?: (person: string, on: boolean) => Promise<string | null>; onClose: () => void; onDone: (open?: string | null) => Promise<void>
}) {
  const [name, setName] = useState(group?.name ?? '')
  const [about, setAbout] = useState(group?.about ?? '')
  const [leadsWrite, setLeadsWrite] = useState(!!group?.leadsWrite)
  // undefined: not asked yet; null: this group has no link
  const [invite, setInvite] = useState<string | null | undefined>(undefined)
  const [copied, setCopied] = useState(false)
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
  const direct = kind === 'direct', shared = kind === 'open' || kind === 'outside'

  useEffect(() => {
    if (!id) return
    void chatDb().rpc('chat_group_people', { p_topic: id }).then(({ data, error: e }) => { if (e) setError(e.message); else setMembers(data as Member[]) })
  }, [id])
  useEffect(() => {
    if (id && owner && shared) void chatDb().rpc('chat_invite', { p_topic: id }).then(({ data, error: e }) => { if (!e) setInvite(data as string | null) })
  }, [id, owner, shared])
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
  const link = invite ? `${window.location.origin}/chat/invite/${invite}` : ''
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2500) } catch { window.prompt('The group’s link', link) } }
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

  if (group && direct) return (
    <ModalShell title={group.name} onClose={onClose}>
      <div className="chat-form">
        <p>Only the two of you see this chat, and the portal doesn’t read it. If someone reports a message, the admins see that one.</p>
        <small>If you leave, {group.name.split(' ')[0]} can’t write to you here until you open the chat again.</small>
        <small>{blocked ? 'You blocked this person.' : 'If you block someone, they can’t write to you or add you to a group, and you don’t see what they write anywhere. They aren’t told.'}</small>
        {error && <p role="alert" className="chat-form__err">{error}</p>}
        <div className="chat-form__foot">
          <Button variant="secondary" onClick={onClose}>Done</Button>
          {group.face && onBlock && (sure === 'block' || blocked
            ? <Button variant={blocked ? 'secondary' : 'danger'} disabled={busy} onClick={async () => { setBusy(true); setError((await onBlock(group.face!.id, !blocked)) ?? ''); setBusy(false); setSure(null) }}>{blocked ? 'Unblock' : 'Yes, block'}</Button>
            : <Button variant="quiet" onClick={() => setSure('block')}>Block</Button>)}
          {sure === 'leave' ? <Button variant="danger" disabled={busy} onClick={() => void act('chat_group_remove', { p_topic: id, p_person: me }, () => onDone(null))}>Yes, leave</Button>
            : <Button variant="quiet" onClick={() => setSure('leave')}>Leave</Button>}
        </div>
      </div>
    </ModalShell>
  )

  return (
    <ModalShell title={group ? group.name : KINDS.find(k => k.key === kind)!.label} onClose={onClose}>
      <form className="chat-form" onSubmit={e => {
        e.preventDefault()
        void act('chat_group_save', { p_id: id ?? null, p_name: name, p_about: about, p_leads_write: leadsWrite, ...(group ? {} : { p_people: chosen, p_kind: kind }) }, d => onDone(group ? undefined : d as string))
      }}>
        {owner && <>
          <label>Name<input value={name} onChange={e => setName(e.target.value)} maxLength={60} required autoFocus={!group} /></label>
          <label>What it’s for<input value={about} onChange={e => setAbout(e.target.value)} maxLength={200} placeholder="You can leave this empty" /></label>
          <fieldset><label><input type="checkbox" checked={leadsWrite} onChange={e => setLeadsWrite(e.target.checked)} /><span><b>For announcements</b><small>Only the people who look after it write. Everyone else reads.</small></span></label></fieldset>
        </>}
        {!group && picker}
        {group && owner && shared && invite !== undefined && <section className="chat-link">
          <h3>The group’s link</h3>
          {invite ? <>
            <input readOnly value={link} onFocus={e => e.target.select()} aria-label="The group’s link" translate="no" />
            <small>{kind === 'outside' ? 'Anyone who has it can join, also without being in the community. Share it only with people you want here.' : 'Anyone in the community who has it can join.'}</small>
            <div className="chat-form__foot">
              <Button size="sm" icon="link" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy the link'}</Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act('chat_invite', { p_topic: id, p_do: 'new' }, d => setInvite(d as string))}>Make a new one</Button>
              <Button size="sm" variant="quiet" disabled={busy} onClick={() => void act('chat_invite', { p_topic: id, p_do: 'off' }, () => setInvite(null))}>Turn it off</Button>
            </div>
          </> : <>
            <small>{kind === 'outside' ? 'People from outside come in by a link.' : 'A link that opens this group, to share anywhere.'}</small>
            <Button size="sm" variant="secondary" icon="link" disabled={busy} onClick={() => void act('chat_invite', { p_topic: id, p_do: 'new' }, d => setInvite(d as string))}>Make a link</Button>
          </>}
        </section>}
        {group && <>
          <h3>{members ? `${members.length} ${members.length === 1 ? 'person' : 'people'}` : 'People'}</h3>
          {members === null ? !error && <p className="chat-quiet">Loading…</p> : <ul className="chat-pick">{members.map(m => <li key={m.id}>
            <Face {...m} /><span><span translate={m.id === me ? undefined : 'no'}>{m.id === me ? 'You' : m.name}</span>{(m.owner || m.outside) && <small>{m.owner ? 'Looks after it' : 'From outside'}</small>}</span>
            {owner && (m.id !== me || members.filter(x => x.owner).length > 1) && (sure === m.id ? <span className="chat-pick__do">
              {!m.outside && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act('chat_group_lead', { p_topic: id, p_person: m.id, p_on: !m.owner }, m.id === me ? () => onDone() : reread)}>{m.owner ? 'No longer looks after it' : 'Looks after it too'}</Button>}
              {m.id !== me && <Button size="sm" variant="danger" disabled={busy} onClick={() => void act('chat_group_remove', { p_topic: id, p_person: m.id }, async () => { if (invite) setInvite((await chatDb().rpc('chat_invite', { p_topic: id })).data as string | null); await reread() })}>Take out</Button>}
            </span> : <Button size="sm" variant="quiet" aria-label={`Change ${m.name}`} onClick={() => setSure(m.id)}>Change</Button>)}
          </li>)}</ul>}
          {community && (adding ? <>
            {picker}
            <small>They’ll see everything written here before.</small>
            <Button size="sm" disabled={busy || !chosen.length} onClick={() => void act('chat_group_add', { p_topic: id, p_people: chosen }, async () => { setChosen([]); setQ(''); setAdding(false); await reread() })}>Add {chosen.length || ''}</Button>
          </> : <Button size="sm" variant="secondary" icon="plus" onClick={() => setAdding(true)}>Add people</Button>)}
        </>}
        <small>{kind === 'open' ? 'Everyone in the community sees that this group is there. Only people in it read it, and the portal doesn’t.'
          : 'Only the people in the group see it, and the portal doesn’t read it.'} If someone reports a message, the admins see that one.</small>
        {!group && shared && <small>You get its link once the group is there.</small>}
        {error && <p role="alert" className="chat-form__err">{error}</p>}
        <div className="chat-form__foot">
          {owner && <Button type="submit" disabled={busy || !name.trim() || (!!group && name === group.name && about === group.about && leadsWrite === !!group.leadsWrite)}>{group ? 'Save' : 'Start the group'}</Button>}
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
