'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, Result } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate } from '@/core/lib/format'
import AboutFields from './AboutFields'
import PostingPlan from './PostingPlan'
import { waits, type Post } from './postiz'
import { byName, kindOf, publicPath, sizeWords, STATUS_WORDS, USES, type Asset, type AssetStatus, type Folder } from './assets'
import { downloadAddress, removeFiles, useSigned } from './files'

/** Today where the person is, as the date field wants it */
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)

type Change = Partial<Pick<Asset, 'name' | 'caption' | 'status' | 'posted_where' | 'posted_on' | 'public_link' | 'folder_id' | 'reason' | 'uses'>>

/** One file: see it, take it, its words, and what happened to it */
export default function AssetDialog({ asset: a, folders, posts, postiz, offered, team, mine, onClose }: {
  asset: Asset; folders: Folder[]
  /** Where this one was put in the posting schedule */
  posts: Post[]; postiz: boolean; offered: string[]; team: boolean; mine: boolean; onClose: () => void
}) {
  const router = useRouter()
  const mayEdit = team || mine
  const [v, setV] = useState({ name: a.name, caption: a.caption ?? '', folder_id: a.folder_id, reason: a.reason ?? '', uses: a.uses })
  const [posted, setPosted] = useState<{ where: string; on: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [said, setSaid] = useState('')
  const kind = kindOf(a.path), src = useSigned([a.path])(a.path)
  const about = v.reason.trim() !== (a.reason ?? '') || [...v.uses].sort().join() !== [...a.uses].sort().join()
  const changed = v.name.trim() !== a.name || v.caption !== (a.caption ?? '') || v.folder_id !== a.folder_id || about
  const waiting = posts.some(waits)
  const by = [a.by?.first_name, a.by?.last_name].filter(Boolean).join(' ') || a.by?.username

  async function save(change: Change, words: string) {
    setBusy(true); setError(''); setSaid('')
    const { data, error: e } = await createClient().from('marketing_assets').update(change).eq('id', a.id).select('id')
    setBusy(false)
    if (e || !data?.length) { setError(e?.message ?? 'That can’t be changed.'); return }
    setSaid(words); setPosted(null)
    router.refresh()
  }
  async function copy(text: string, words: string) {
    try { await navigator.clipboard.writeText(text); setSaid(words) } catch { setSaid('Your browser didn’t allow copying. Try again.') }
  }
  async function download() {
    const to = await downloadAddress(a.path, a.name)
    if (to) window.location.assign(to)
    else setError('The file couldn’t be fetched. Try again.')
  }
  async function remove() {
    if (!window.confirm(`Remove “${a.name}” for everyone? This can’t be undone.`)) return
    setBusy(true)
    const { data, error: e } = await createClient().from('marketing_assets').delete().eq('id', a.id).select('id')
    if (e || !data?.length) { setBusy(false); setError(e?.message ?? 'Only whoever added it and the team remove this.'); return }
    await removeFiles(a)
    router.refresh(); onClose()
  }
  const setStatus = (s: AssetStatus) => save({ status: s }, s === 'approved' ? 'Approved.' : 'It’s a draft again.')

  return (
    <ModalShell title={a.name} onClose={onClose} maxWidth={720}>
      <div className="mkt-show">
        {kind === 'video' ? <video src={src ?? undefined} controls playsInline preload="metadata" />
          : kind === 'pdf' ? <a className="v4-btn v4-btn--secondary" href={src ?? undefined} target="_blank" rel="noopener noreferrer"><span>Open the PDF</span></a>
          : src && <img src={src} alt={a.name} />}
      </div>
      <p className="mkt-hint"><Result tone={STATUS_WORDS[a.status].tone} icon={null}>{STATUS_WORDS[a.status].label}</Result>{' '}
        {[a.status === 'posted' && [a.posted_where, a.posted_on && fmtDate(a.posted_on, 'year')].filter(Boolean).join(', '), a.width && a.height && `${a.width} × ${a.height}`, sizeWords(a.bytes), by && `added by ${by}`].filter(Boolean).join(' · ')}</p>

      <div className="mkt-do">
        <Button icon="download" onClick={download}>Download</Button>
        <Button variant="secondary" icon="link" onClick={() => copy(new URL(a.public_link ? publicPath(a) : `/marketing?asset=${a.id}`, window.location.origin).href, a.public_link ? 'Copied. Anyone with this link can open the file.' : 'Copied. People here can open it after signing in.')}>Copy link</Button>
        {a.caption && <Button variant="secondary" onClick={() => copy(a.caption!, 'Words copied.')}>Copy the words</Button>}
      </div>
      <div className="mkt-do">
        {team && a.status === 'draft' && <Button variant="secondary" icon="check" disabled={busy} onClick={() => setStatus('approved')}>Approve</Button>}
        {(a.status === 'approved' || (team && a.status === 'draft')) && !posted && <Button variant="secondary" disabled={busy} onClick={() => setPosted({ where: a.posted_where ?? '', on: a.posted_on ?? today() })}>It was posted…</Button>}
        {mayEdit && a.status !== 'draft' && !waiting && <Button variant="quiet" disabled={busy} onClick={() => setStatus('draft')}>Back to draft</Button>}
        {team && a.status !== 'draft' && <Button variant="quiet" disabled={busy} onClick={() => save({ public_link: !a.public_link }, a.public_link ? 'The public link is off.' : 'The public link is on. Copy link gives it.')}>{a.public_link ? 'Turn the public link off' : 'Make a public link'}</Button>}
      </div>
      {a.status === 'draft' && !team && <p className="mkt-hint">Someone on the team approves it before it’s posted.</p>}
      {posted && (
        <form className="v4-form mkt-posted" onSubmit={e => { e.preventDefault(); void save({ status: 'posted', posted_where: posted.where.trim() || null, posted_on: posted.on || null }, 'Written down.') }}>
          <label className="v4-field"><span>Where <small>the channel, or a link to the post</small></span><input className="v4-input" maxLength={300} value={posted.where} onChange={e => setPosted({ ...posted, where: e.target.value })} /></label>
          <label className="v4-field"><span>When</span><input className="v4-input" type="date" value={posted.on} onChange={e => setPosted({ ...posted, on: e.target.value })} /></label>
          <Button type="submit" disabled={busy}>Save</Button>
        </form>
      )}
      <PostingPlan asset={a} posts={posts} on={postiz} team={team} />
      {said && <p className="mkt-hint" role="status">{said}</p>}
      {error && <p className="v4-error-box" role="alert">{error}</p>}

      {mayEdit ? (
        <form className="v4-form v4-modal" onSubmit={e => { e.preventDefault(); void save({ name: v.name.trim(), caption: v.caption.trim() ? v.caption : null, folder_id: v.folder_id, reason: v.reason.trim() || null, uses: v.uses }, 'Saved.') }}>
          <label className="v4-field"><span>Name</span><input className="v4-input" maxLength={120} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} /></label>
          <label className="v4-field"><span>Words that go with it{waiting && <small>take it off the schedule to change them</small>}</span><textarea className="v4-input" rows={4} disabled={waiting} maxLength={3000} value={v.caption} onChange={e => setV({ ...v, caption: e.target.value })} /></label>
          <AboutFields reason={v.reason} uses={v.uses} offered={offered} onChange={x => setV({ ...v, ...x })} />
          <label className="v4-field"><span>Folder</span>
            <select className="v4-input" value={v.folder_id} onChange={e => setV({ ...v, folder_id: e.target.value })}>
              {[...folders].map(f => ({ id: f.id, name: f.parent_id ? `${folders.find(x => x.id === f.parent_id)?.name} / ${f.name}` : f.name })).sort(byName).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select></label>
          <div className="v4-modal__foot">
            <Button variant="danger" className="v4-modal__left" disabled={busy || waiting} onClick={remove}>Remove</Button>
            <Button type="submit" disabled={busy || !changed || !v.name.trim()}>Save</Button>
          </div>
        </form>
      ) : <>
        {(a.reason || a.uses.length > 0) && <p className="mkt-hint">{[a.reason, a.uses.length > 0 && `Good for: ${a.uses.map(u => USES[u]).join(', ')}`].filter(Boolean).join(' · ')}</p>}
        {a.caption && <p className="mkt-words">{a.caption}</p>}
      </>}
    </ModalShell>
  )
}
