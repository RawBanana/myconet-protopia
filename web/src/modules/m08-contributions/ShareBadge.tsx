'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ModalShell } from '@/core/components/ModalShell'
import { Button } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { BadgeArt } from './BadgeArt'
import { badgeName } from './badge-art'
import { badgesDb, type Award, type Badge } from './badges'

/**
 * Sharing your own badge. It's private until you make its page public here, with the name you choose; the page, its
 * link preview and the picture for stories close again with "Stop sharing". The database lets only its person do it.
 */
export function ShareBadge({ award, badge, firstName, onClose }: { award: Award; badge: Badge; firstName: string; onClose: () => void }) {
  const router = useRouter()
  const [name, setName] = useState(award.share_name ?? firstName)
  const [showReason, setShowReason] = useState(award.shared_at ? award.share_reason : false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  // Before the page has read itself again after saving
  const [isPublic, setIsPublic] = useState(!!award.shared_at)
  const [saved, setSaved] = useState({ name: award.share_name ?? '', showReason: award.share_reason })

  const title = badgeName({ title: badge.title, edition: award.edition })
  const url = `${window.location.origin}/badge/${award.link}`
  const text = `I earned a ${COMMUNITY_NAME} badge: ${title}`
  const changed = isPublic && (name.trim() !== saved.name || showReason !== saved.showReason)
  const both = encodeURIComponent(`${text} ${url}`), only = encodeURIComponent(url)

  async function run(what: () => PromiseLike<{ error: { message: string } | null }>, then: () => void) {
    setBusy(true); setError('')
    const { error: e } = await what()
    setBusy(false)
    if (e) { setError(e.message); return }
    then(); router.refresh()
  }
  const db = () => badgesDb(createClient())
  const publish = () => run(() => db().rpc('share_badge', { p_id: award.id, p_name: name, p_show_reason: showReason }),
    () => { setIsPublic(true); setSaved({ name: name.trim(), showReason }) })
  const stop = () => run(() => db().rpc('stop_sharing_badge', { p_id: award.id }), () => setIsPublic(false))

  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    catch { setError('Couldn’t copy. Select the link above and copy it.') }
  }
  // The phone's own share sheet: WhatsApp, Instagram, Messages…
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const nativeShare = () => { navigator.share({ title, text, url }).catch(() => {}) }

  return (
    <ModalShell title="Share your badge" onClose={onClose} maxWidth={460}>
      <div className="bdg-preview">
        <BadgeArt glyph={badge.glyph} color={badge.color} size={128} />
        <b>{title}</b>
        <span>{name.trim() || 'Your name'} earned this at {COMMUNITY_NAME}</span>
        {showReason && award.reason && <q>{award.reason}</q>}
      </div>

      <div className="bdg-form">
        <label className="v4-field"><span>Name to show</span>
          <input className="v4-input" value={name} maxLength={60} onChange={e => setName(e.target.value)} />
        </label>
        {award.reason && (
          <label className="bdg-check"><input type="checkbox" checked={showReason} onChange={e => setShowReason(e.target.checked)} />
            <span>Show what it was for</span></label>
        )}

        {!isPublic ? <>
          <p className="v4-hint">This makes a page anyone with the link can open. It shows only what you see above, and you can stop at any time.</p>
          <Button onClick={publish} disabled={busy || !name.trim()}>{busy ? 'One moment…' : 'Make it public'}</Button>
        </> : <>
          {changed && <Button onClick={publish} disabled={busy || !name.trim()}>Save changes</Button>}
          <div className="bdg-url"><a href={url} target="_blank" rel="noopener noreferrer">{url.replace(/^https?:\/\//, '')}</a></div>
          <div className="bdg-acts">
            {canShare && <Button onClick={nativeShare}>Share…</Button>}
            <Button variant={canShare ? 'secondary' : 'primary'} icon="link" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</Button>
          </div>
          <div className="bdg-nets">
            <a href={`https://wa.me/?text=${both}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
            <a href={`https://www.facebook.com/sharer/sharer.php?u=${only}`} target="_blank" rel="noopener noreferrer">Facebook</a>
            <a href={`https://www.linkedin.com/sharing/share-offsite/?url=${only}`} target="_blank" rel="noopener noreferrer">LinkedIn</a>
            <a href={`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${only}`} target="_blank" rel="noopener noreferrer">X</a>
            <a href={`/badge/${award.link}/image?for=story`} download={`${COMMUNITY_NAME.toLowerCase()}-badge.png`}>Picture for Instagram</a>
          </div>
          <Button variant="quiet" onClick={stop} disabled={busy}>Stop sharing</Button>
        </>}
        {error && <p className="bdg-error" role="alert">{error}</p>}
      </div>
    </ModalShell>
  )
}
