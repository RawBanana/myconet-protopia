'use client'
import Link from 'next/link'
import { useState } from 'react'
import { Button } from '@/core/components/v4'
import { ModalShell } from '@/core/components/ModalShell'
import { chatDb } from './live'
import { AUDIENCES, type Audience, type Topic } from './lib'

/** Admins: a new topic, or change one: its name, who is in it, whether the portal may read it, archive it */
export default function TopicDialog({ topic, onClose, onSaved }: { topic: Topic | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(topic?.name ?? '')
  const [about, setAbout] = useState(topic?.about ?? '')
  const [audience, setAudience] = useState<Audience>(topic?.audience ?? 'community')
  const [reads, setReads] = useState(topic?.portalReads ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sure, setSure] = useState(false)
  const [found, setFound] = useState('')

  const save = async (archive = false) => {
    setBusy(true); setError('')
    const { error: e } = await chatDb().rpc('chat_topic_save', {
      p_id: topic?.id ?? null, p_name: name, p_about: about, p_audience: audience, p_reads: reads && audience !== 'team', p_archived: archive,
    })
    setBusy(false)
    if (e) setError(e.message); else onSaved()
  }
  const readNow = async () => {
    setBusy(true); setError(''); setFound('')
    try {
      const res = await fetch('/api/chat/read', { method: 'POST' })
      const got = await res.json() as { topics?: number; ideas?: number; important?: number; error?: string }
      if (!res.ok) throw new Error(got.error)
      setFound(!got.topics ? 'Nothing new to read.' : !got.ideas && !got.important ? 'Read. Nothing that needs the team, and no new ideas.'
        : `Read. New in the inbox: ${got.important ?? 0}. New ideas in Reports: ${got.ideas ?? 0}.`)
    } catch (e) { setError(e instanceof Error && e.message ? e.message : 'The portal couldn’t read the chat.') }
    setBusy(false)
  }

  return (
    <ModalShell title={topic ? `Change ${topic.name}` : 'Add a topic'} onClose={onClose}>
      <form className="chat-form" onSubmit={e => { e.preventDefault(); void save() }}>
        <label>Name<input value={name} onChange={e => setName(e.target.value)} maxLength={60} required autoFocus /></label>
        <label>What it’s for<input value={about} onChange={e => setAbout(e.target.value)} maxLength={200} /></label>
        <fieldset>
          <legend>Who is in it</legend>
          {AUDIENCES.map(a => <label key={a.key}><input type="radio" name="audience" checked={audience === a.key} onChange={() => setAudience(a.key)} /><span><b>{a.label}</b><small>{a.line}</small></span></label>)}
        </fieldset>
        {audience !== 'team' && <fieldset>
          <legend>The portal</legend>
          <label><input type="checkbox" checked={reads} onChange={e => setReads(e.target.checked)} /><span><b>May read this topic</b>
            <small>Every hour, from the moment you turn it on. Everyone in the topic sees that it does. Ideas arrive without names in <Link href="/admin/reports">Reports</Link>; unanswered questions, problems and requests in the <Link href="/admin/inbox">Inbox</Link>.</small></span></label>
          {topic?.portalReads && <Button size="sm" variant="secondary" onClick={() => void readNow()} disabled={busy}>Read now</Button>}
          {found && <p role="status">{found}</p>}
        </fieldset>}
        {error && <p role="alert" className="chat-form__err">{error}</p>}
        <div className="chat-form__foot">
          <Button type="submit" disabled={busy || !name.trim()}>{topic ? 'Save' : 'Add the topic'}</Button>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          {topic && (sure ? <Button variant="danger" disabled={busy} onClick={() => void save(true)}>Yes, close it for everyone</Button>
            : <Button variant="quiet" onClick={() => setSure(true)}>Archive</Button>)}
        </div>
      </form>
    </ModalShell>
  )
}
