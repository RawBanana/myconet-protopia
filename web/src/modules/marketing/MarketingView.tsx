'use client'

import { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button, EmptyState, Icon, PageHeader, Result } from '@/core/components/v4'
import { plural } from '@/core/lib/format'
import AddFiles from './AddFiles'
import AssetDialog from './AssetDialog'
import FolderDialog from './FolderDialog'
import { posting, when } from './PostingPlan'
import { dueCheck, nextPost, type Post } from './postiz'
import { ALL_BYTES, byName, finds, kindOf, reasons, sizeWords, STATUS_WORDS, USES, within, type Asset, type AssetStatus, type Folder } from './assets'
import { tileIcon, useSigned } from './files'
import PlanTabs from './plan/PlanTabs'
import './marketing.css'

export interface Props { folders: Folder[]; assets: Asset[]; posts: Post[]; postiz: boolean; team: boolean; userId: string; openFolder: string | null; openAsset: string | null }

/** Folders, what is in them, and one search over everything. Which folder is open is in the address, so Back works */
export default function MarketingView({ folders, assets, posts, postiz, team, userId, openFolder, openAsset }: Props) {
  const router = useRouter()
  const params = useSearchParams()
  const [typed, setTyped] = useState('')
  const [status, setStatus] = useState<AssetStatus | 'scheduled' | null>(null)
  const [reason, setReason] = useState('')
  const [use, setUse] = useState('')
  const [adding, setAdding] = useState<File[] | null>(null)
  const [folderForm, setFolderForm] = useState<'new' | 'edit' | null>(null)
  const [over, setOver] = useState(false)

  const asset = assets.find(a => a.id === (params ? params.get('asset') : openAsset)) ?? null
  const folder = folders.find(f => f.id === (params ? params.get('folder') : openFolder)) ?? null
  const up = folder?.parent_id ? folders.find(f => f.id === folder.parent_id) ?? null : null
  // The browser's own history: everything is here already, so no trip to the server
  const go = (to: { folder?: string | null; asset?: string | null }, replace = false) => {
    const q = new URLSearchParams()
    const f = to.folder === undefined ? folder?.id : to.folder
    if (f) q.set('folder', f)
    if (to.asset) q.set('asset', to.asset)
    window.history[replace ? 'replaceState' : 'pushState'](null, '', `/marketing${q.size ? `?${q}` : ''}`)
  }

  // What became of what waits in Postiz: asked when someone looks, a few times an hour at most
  const due = postiz && dueCheck(posts, Date.now())
  useEffect(() => { if (due) void posting({ action: 'check' }).then(() => router.refresh()) }, [due, router])

  const searching = typed.trim() !== '' || status !== null || reason !== '' || use !== ''
  const planned = new Map(assets.flatMap(a => { const p = nextPost(posts, a.id); return p ? [[a.id, p] as const] : [] }))
  const is = (a: Asset, s: AssetStatus | 'scheduled') => s === 'scheduled' ? planned.has(a.id) : a.status === s
  const here = folder ? within(folders, folder.id) : null
  const inside = [...folders].filter(f => f.parent_id === (folder?.id ?? null)).sort(byName)
  const shown = [...assets].sort(byName).filter(a => searching
    ? (!here || here.has(a.folder_id)) && (!status || is(a, status)) && (!reason || a.reason?.toLowerCase() === reason.toLowerCase()) && (!use || a.uses.includes(use)) && finds(a, folders, typed)
    : a.folder_id === folder?.id)
  const cover = (f: Folder) => { const ids = within(folders, f.id); return assets.find(a => ids.has(a.folder_id) && a.small_path) ?? null }
  const covers = searching ? [] : inside.map(cover)
  const url = useSigned([...shown, ...covers].flatMap(a => (a?.small_path ? [a.small_path] : [])))
  const used = assets.reduce((n, a) => n + a.bytes, 0)
  const count = (s: AssetStatus | 'scheduled') => assets.filter(a => is(a, s) && (!here || here.has(a.folder_id))).length

  return (
    <div className={`v4-page mkt${over ? ' mkt--over' : ''}`}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); setAdding([...e.dataTransfer.files]) } }}>
      <PageHeader title="Marketing assets" subtitle="Posters, photos, clips and logos, with their words and where they were posted."
        actions={<>
          <Button size="sm" variant="secondary" icon="folder" onClick={() => setFolderForm('new')}>New folder</Button>
          <Button size="sm" icon="upload" onClick={() => setAdding([])}>Add files</Button>
        </>} />
      <PlanTabs at="assets" />

      <div className="mkt-bar">
        <input className="v4-input" type="search" aria-label="Find a file" placeholder={folder ? `Find in ${folder.name}` : 'Find a file'} value={typed} onChange={e => setTyped(e.target.value)} />
        <div className="mkt-picks">
          <select className="v4-input" aria-label="Status" value={status ?? ''} onChange={e => setStatus((e.target.value || null) as typeof status)}><option value="">Any status</option>
            {(Object.keys(STATUS_WORDS) as AssetStatus[]).map(s => <option key={s} value={s}>{STATUS_WORDS[s].label} ({count(s)})</option>)}
            {planned.size > 0 && <option value="scheduled">Scheduled ({count('scheduled')})</option>}</select>
          <select className="v4-input" aria-label="Reason" value={reason} onChange={e => setReason(e.target.value)}><option value="">Any reason</option>{reasons(assets).map(r => <option key={r} value={r}>{r}</option>)}</select>
          <select className="v4-input" aria-label="Good for" value={use} onChange={e => setUse(e.target.value)}><option value="">Any use</option>{Object.entries(USES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>
      </div>

      {folder && (
        <nav className="mkt-path" aria-label="Where you are">
          <button type="button" onClick={() => go({ folder: null })}>All folders</button>
          {up && <><span aria-hidden="true">/</span><button type="button" onClick={() => go({ folder: up.id })}>{up.name}</button></>}
          <span aria-hidden="true">/</span><b aria-current="page">{folder.name}</b>
          {(team || folder.created_by === userId) && <Button size="sm" variant="quiet" icon="pencil" onClick={() => setFolderForm('edit')}>Change folder</Button>}
        </nav>
      )}

      {!searching && inside.length > 0 && (
        <ul className="mkt-grid" aria-label="Folders">
          {inside.map((f, i) => {
            const ids = within(folders, f.id), n = assets.filter(a => ids.has(a.folder_id)).length, c = url(covers[i]?.small_path ?? null)
            return (
              <li key={f.id}><button type="button" className="mkt-tile mkt-tile--folder" onClick={() => go({ folder: f.id })}>
                <span className="mkt-pic">{c ? <img src={c} alt="" loading="lazy" /> : <Icon name="folder" size={28} />}</span>
                <b><Icon name="folder" size={16} />{f.name}</b>
                <small>{n ? plural(n, 'file') : 'Empty'}</small>
              </button></li>
            )
          })}
        </ul>
      )}

      {shown.length > 0 && (
        <ul className="mkt-grid" aria-label="Files">
          {shown.map(a => {
            const src = url(a.small_path)
            return (
              <li key={a.id}><button type="button" className="mkt-tile" onClick={() => go({ asset: a.id })}>
                <span className="mkt-pic">
                  {src ? <img src={src} alt="" loading="lazy" /> : <Icon name={tileIcon(a.path)} size={28} />}
                  {kindOf(a.path) !== 'picture' && <i>{kindOf(a.path) === 'pdf' ? 'PDF' : 'Video'}</i>}
                </span>
                <b>{a.name}</b>
                <small><Result tone={STATUS_WORDS[a.status].tone} icon={null}>{STATUS_WORDS[a.status].label}</Result>{planned.has(a.id) && when(planned.get(a.id)!.post_at)}{searching && folders.find(f => f.id === a.folder_id)?.name}</small>
              </button></li>
            )
          })}
        </ul>
      )}
      {!shown.length && (searching || !inside.length) && (
        <EmptyState icon={searching ? 'search' : 'image'} title={searching ? 'Nothing found' : folder ? 'This folder is empty' : 'No folders yet'}
          text={searching ? 'Try another word, or take a filter off.' : folder ? 'Add files, or drop them on this page.' : 'Make the first folder, then add files to it.'} />
      )}
      {assets.length > 0 && <p className="mkt-hint">{plural(assets.length, 'file')} · {sizeWords(used)} of {sizeWords(ALL_BYTES)}</p>}

      {adding && <AddFiles first={adding} folders={folders} folder={folder} userId={userId} offered={reasons(assets, true)} onClose={to => { setAdding(null); if (to) { setTyped(''); setStatus(null); setReason(''); setUse(''); go({ folder: to }); router.refresh() } }} />}
      {folderForm && <FolderDialog folder={folderForm === 'edit' ? folder : null} inside={folderForm === 'new' ? (folder?.parent_id ? up : folder) : null}
        empty={!!folder && !inside.length && !assets.some(a => a.folder_id === folder.id)}
        onClose={to => { setFolderForm(null); if (to !== undefined) { go({ folder: to }); router.refresh() } }} />}
      {asset && <AssetDialog key={asset.id} asset={asset} folders={folders} posts={posts.filter(p => p.asset_id === asset.id)} postiz={postiz} offered={reasons(assets, true)} team={team} mine={asset.created_by === userId}
        onClose={() => go({ asset: null, folder: folder?.id ?? (openAsset === asset.id ? asset.folder_id : null) }, true)} />}
    </div>
  )
}
