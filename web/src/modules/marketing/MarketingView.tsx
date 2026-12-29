'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button, Chip, ChipRow, EmptyState, Icon, PageHeader, Result } from '@/core/components/v4'
import { plural } from '@/core/lib/format'
import AddFiles from './AddFiles'
import AssetDialog from './AssetDialog'
import FolderDialog from './FolderDialog'
import { ALL_BYTES, byName, finds, kindOf, sizeWords, STATUS_WORDS, within, type Asset, type AssetStatus, type Folder } from './assets'
import { tileIcon, useSigned } from './files'
import './marketing.css'

export interface Props { folders: Folder[]; assets: Asset[]; team: boolean; userId: string; openFolder: string | null; openAsset: string | null }

/** Folders, what is in them, and one search over everything. Which folder is open is in the address, so Back works */
export default function MarketingView({ folders, assets, team, userId, openFolder, openAsset }: Props) {
  const router = useRouter()
  const params = useSearchParams()
  const [typed, setTyped] = useState('')
  const [status, setStatus] = useState<AssetStatus | null>(null)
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

  const searching = typed.trim() !== '' || status !== null
  const here = folder ? within(folders, folder.id) : null
  const inside = [...folders].filter(f => f.parent_id === (folder?.id ?? null)).sort(byName)
  const shown = [...assets].sort(byName).filter(a => searching
    ? (!here || here.has(a.folder_id)) && (!status || a.status === status) && finds(a, folders, typed)
    : a.folder_id === folder?.id)
  const cover = (f: Folder) => { const ids = within(folders, f.id); return assets.find(a => ids.has(a.folder_id) && a.small_path) ?? null }
  const covers = searching ? [] : inside.map(cover)
  const url = useSigned([...shown, ...covers].flatMap(a => (a?.small_path ? [a.small_path] : [])))
  const used = assets.reduce((n, a) => n + a.bytes, 0)
  const count = (s: AssetStatus) => assets.filter(a => a.status === s && (!here || here.has(a.folder_id))).length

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

      <div className="mkt-bar">
        <input className="v4-input" type="search" aria-label="Find a file" placeholder={folder ? `Find in ${folder.name}` : 'Find a file'} value={typed} onChange={e => setTyped(e.target.value)} />
        <ChipRow>
          {(Object.keys(STATUS_WORDS) as AssetStatus[]).map(s => <Chip key={s} on={status === s} count={count(s)} onClick={() => setStatus(status === s ? null : s)}>{STATUS_WORDS[s].label}</Chip>)}
        </ChipRow>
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
                <small><Result tone={STATUS_WORDS[a.status].tone} icon={null}>{STATUS_WORDS[a.status].label}</Result>{searching && folders.find(f => f.id === a.folder_id)?.name}</small>
              </button></li>
            )
          })}
        </ul>
      )}
      {!shown.length && (searching || !inside.length) && (
        <EmptyState icon={searching ? 'search' : 'image'} title={searching ? 'Nothing found' : folder ? 'This folder is empty' : 'No folders yet'}
          text={searching ? 'Try another word, or take the filter off.' : folder ? 'Add files, or drop them on this page.' : 'Make the first folder, then add files to it.'} />
      )}
      {assets.length > 0 && <p className="mkt-hint">{plural(assets.length, 'file')} · {sizeWords(used)} of {sizeWords(ALL_BYTES)}</p>}

      {adding && <AddFiles first={adding} folders={folders} folder={folder} userId={userId} onClose={to => { setAdding(null); if (to) { setTyped(''); setStatus(null); go({ folder: to }); router.refresh() } }} />}
      {folderForm && <FolderDialog folder={folderForm === 'edit' ? folder : null} inside={folderForm === 'new' ? (folder?.parent_id ? up : folder) : null}
        empty={!!folder && !inside.length && !assets.some(a => a.folder_id === folder.id)}
        onClose={to => { setFolderForm(null); if (to !== undefined) { go({ folder: to }); router.refresh() } }} />}
      {asset && <AssetDialog key={asset.id} asset={asset} folders={folders} team={team} mine={asset.created_by === userId}
        onClose={() => go({ asset: null, folder: folder?.id ?? (openAsset === asset.id ? asset.folder_id : null) }, true)} />}
    </div>
  )
}
