'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button, Result, type Tone } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { COMMUNITY_TZ, communityPlace } from '@/modules/m14-events/lib/calendar'
import { canPress } from '@/modules/growth/lib'
import { endingOf, kindOf, type Asset } from './assets'
import { hasAiLabel, hasStory, platformLabel, UNSURE, waits, whyNot, wordsFor, type Channel, type Post, type PostState } from './postiz'

const WORDS: Record<PostState, { label: string; tone: Tone }> = {
  sending: { label: 'On its way', tone: 'neutral' }, scheduled: { label: 'Scheduled', tone: 'good' }, held: { label: 'Draft in Postiz', tone: 'attention' },
  published: { label: 'Posted', tone: 'neutral' }, error: { label: 'Didn’t go', tone: 'bad' }, cancelled: { label: 'Taken off', tone: 'neutral' },
}
export const when = (iso: string) => `${fmtDate(iso, 'weekday', { timeZone: COMMUNITY_TZ })}, ${fmtDate(iso, 'time', { timeZone: COMMUNITY_TZ })}`

export async function posting(body: Record<string, unknown>): Promise<string | null> {
  const res = await fetch('/api/marketing/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  if (res?.ok) return null
  return ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'The connection dropped. Look again before you try once more.'
}

/** Where this file goes and went, and, for the team, putting an approved one in the Postiz schedule */
export default function PostingPlan({ asset, posts, on, team }: { asset: Asset; posts: Post[]; on: boolean; team: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const may = on && team && asset.status !== 'draft'

  async function takeOff(p: Post) {
    if (!window.confirm(`Take it off the schedule for ${p.channel_name}?`)) return
    setBusy(true); setError('')
    const e = await posting({ action: 'cancel', id: p.id })
    setBusy(false)
    if (e) setError(e)
    router.refresh()
  }
  if (!posts.length && !may) return null
  return (
    <section className="mkt-plan" aria-label="Posting schedule">
      {posts.length > 0 && <ul>{posts.map(p => (
        <li key={p.id}>
          <span><b>{platformLabel(p.platform)}</b> {p.channel_name}<small>{when(p.post_at)}{p.error && ` · ${p.error}`}</small></span>
          {p.error === UNSURE ? <Result tone="attention" icon={null}>Not sure</Result> : <Result tone={WORDS[p.state].tone} icon={null}>{WORDS[p.state].label}</Result>}
          {p.url && <a href={p.url} target="_blank" rel="noopener noreferrer">See it</a>}
          {may && waits(p) && p.state !== 'sending' && <Button size="sm" variant="quiet" disabled={busy} onClick={() => takeOff(p)}>Take off</Button>}
        </li>
      ))}</ul>}
      {may && !open && <Button variant="secondary" icon="calendar" onClick={() => setOpen(true)}>Schedule a post</Button>}
      {may && open && <PlanForm asset={asset} onDone={() => { setOpen(false); router.refresh() }} onCancel={() => setOpen(false)} />}
      {error && <p className="v4-error-box" role="alert">{error}</p>}
    </section>
  )
}

function PlanForm({ asset: a, onDone, onCancel }: { asset: Asset; onDone: () => void; onCancel: () => void }) {
  const router = useRouter()
  const [list, setList] = useState<Channel[] | null>(null)
  const [v, setV] = useState({ channel: '', day: '', time: '08:00', story: a.uses.includes('story') && !a.uses.includes('post'), ai: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let off = false
    void fetch('/api/marketing/posts', { cache: 'no-store' }).then(async r => {
      const got = await r.json()
      if (off) return
      if (!r.ok) setError(got.error)
      else { setList(got); if (got.length === 1) setV(x => ({ ...x, channel: got[0].id })) }
    }).catch(() => { if (!off) setError('Postiz didn’t answer. Try again.') })
    return () => { off = true }
  }, [])

  const channel = list?.find(c => c.id === v.channel), video = kindOf(a.path) === 'video'
  const story = v.story && !!channel && hasStory(channel.platform)
  const words = wordsFor(channel?.platform ?? '', a.caption)
  const no = channel && (channel.ready ? whyNot(channel.platform, { ending: endingOf(a.path), bytes: a.bytes, caption: a.caption }, story) : 'It has to be connected again in Postiz first.')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const err = await posting({ action: 'schedule', asset: a.id, channel: v.channel, at: `${v.day}T${v.time}`, story, ai: v.ai })
    setBusy(false)
    if (err) { setError(err); router.refresh() } else onDone()
  }
  if (list && !list.length) return <p className="mkt-hint">No channel is ready yet. Connect ours in Postiz and put them in a group with the community’s name.</p>
  return (
    <form className="v4-form mkt-posted" onSubmit={save}>
      <label className="v4-field"><span>Channel</span>
        <select className="v4-input" required disabled={!list} value={v.channel} onChange={e => setV({ ...v, channel: e.target.value })}>
          <option value="" disabled>{list || error ? 'Choose…' : 'Asking Postiz…'}</option>
          {list?.map(c => <option key={c.id} value={c.id}>{platformLabel(c.platform)}: {c.name}</option>)}
        </select></label>
      <div className="mkt-two">
        <label className="v4-field"><span>Day</span><input className="v4-input" type="date" required value={v.day} onChange={e => setV({ ...v, day: e.target.value })} /></label>
        <label className="v4-field"><span>What time <small>in {communityPlace()}</small></span><input className="v4-input" type="time" required value={v.time} onChange={e => setV({ ...v, time: e.target.value })} /></label>
      </div>
      {channel && hasStory(channel.platform) && <label className="mkt-check"><input type="checkbox" checked={v.story} onChange={e => setV({ ...v, story: e.target.checked })} /><span>As a story<small>Without its words. A poll or a question sticker is added in Instagram itself.</small></span></label>}
      {channel && hasAiLabel(channel.platform, video) && <label className="mkt-check"><input type="checkbox" checked={v.ai} onChange={e => setV({ ...v, ai: e.target.checked })} /><span>Say it was made with AI</span></label>}
      {!story && <p className="mkt-hint">{words ? `Goes out with its words: “${words.length > 140 ? `${words.slice(0, 140)}…` : words}”` : 'It has no words yet, so it goes out without any.'}</p>}
      {!story && words !== (a.caption ?? '') && <p className="mkt-hint">LinkedIn gets it without the hashtags.</p>}
      {channel && !no && <p className="mkt-hint">{canPress(channel.platform) && !story ? 'It goes out with a link of its own, so Growth shows who came by it.' : 'It gets a link of its own in Growth. A link in the words can’t be pressed here, so put it in a link sticker or the bio.'}</p>}
      {(no || error) && <p className="v4-error-box" role="alert">{no || error}</p>}
      <div className="mkt-do"><Button type="submit" disabled={busy || !v.channel || !v.day || !!no}>{busy ? 'Sending to Postiz…' : 'Put it in the schedule'}</Button><Button variant="quiet" disabled={busy} onClick={onCancel}>Cancel</Button></div>
    </form>
  )
}
