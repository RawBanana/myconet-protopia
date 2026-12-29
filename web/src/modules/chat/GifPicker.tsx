'use client'
import { useEffect, useRef, useState } from 'react'
import { Button, Icon } from '@/core/components/v4'
import { chatDb } from './live'
import { gifLink, klipyGifs, type FoundGif, type Gif } from './lib'

/** Asked for once: undefined not yet, null none set */
let key: string | null | undefined

/** A GIF's size, by loading it; null when it doesn't load */
export function measureGif(url: string): Promise<Gif | null> {
  return new Promise(ok => {
    const img = new Image()
    const stop = setTimeout(() => ok(null), 8000)
    img.referrerPolicy = 'no-referrer'
    img.onload = () => { clearTimeout(stop); ok(img.naturalWidth && img.naturalWidth < 10_000 && img.naturalHeight < 10_000 ? { url, w: img.naturalWidth, h: img.naturalHeight, alt: '' } : null) }
    img.onerror = () => { clearTimeout(stop); ok(null) }
    img.src = url
  })
}

/**
 * GIFs from KLIPY, asked for by the browser itself and shown in their order, as KLIPY asks (docs.klipy.com). Without a key
 * people can still send one by its link, and an admin can add the key here.
 */
export default function GifPicker({ admin, onPick, onClose }: { admin: boolean; onPick: (g: Gif) => void; onClose: () => void }) {
  const [has, setHas] = useState(key)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<FoundGif[] | null>(null)
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (key !== undefined) return
    void chatDb().rpc('chat_gif_key').then(({ data, error: e }) => { if (e) setHas(null); else { key = (data as string | null) ?? null; setHas(key) } })
  }, [])
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) close.current() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [])

  useEffect(() => {
    if (!has) return
    const stop = new AbortController()
    const wait = setTimeout(async () => {
      try {
        const [lang, land] = navigator.language.split('-')
        const args = new URLSearchParams({ page: String(page), per_page: '24', content_filter: 'high', ...(land?.length === 2 ? { locale: `${lang}_${land.toUpperCase()}` } : {}), ...(q.trim() ? { q: q.trim() } : {}) })
        const res = await fetch(`https://api.klipy.com/api/v1/${encodeURIComponent(has)}/gifs/${q.trim() ? 'search' : 'trending'}?${args}`, { signal: stop.signal })
        if (!res.ok) throw new Error()
        const got = klipyGifs(await res.json())
        setFound(old => (page === 1 ? got.gifs : [...(old ?? []), ...got.gifs.filter(g => !old?.some(o => o.id === g.id))]))
        setMore(got.more); setError('')
      } catch { if (!stop.signal.aborted) setError('GIFs can’t be reached right now.') }
    }, q && page === 1 ? 300 : 0)
    return () => { clearTimeout(wait); stop.abort() }
  }, [has, q, page])

  return (
    <div className="chat-gifs" ref={box} role="dialog" aria-label="GIFs">
      {has === undefined ? <p className="chat-quiet">Loading…</p> : has === null ? <NoKey admin={admin} onPick={onPick} onKey={k => { key = k; setHas(k) }} /> : <>
        <label className="chat-gifs__find"><Icon name="search" size={16} />
          <input autoFocus value={q} onChange={e => { setQ(e.target.value); setPage(1) }} placeholder="Search KLIPY" aria-label="Search KLIPY" enterKeyHint="search" /></label>
        <div className="chat-gifs__grid">
          {error ? <p className="chat-quiet" role="alert">{error}</p>
            : found === null ? Array.from({ length: 8 }, (_, i) => <span key={i} className="chat-gifs__wait" />)
            : !found.length ? <p className="chat-quiet">Nothing found. Try another word.</p>
            : found.map(g => <button key={g.id} type="button" onClick={() => onPick(g.send)} aria-label={g.small.alt || 'GIF'}>
              <img src={g.small.url} width={g.small.w} height={g.small.h} alt="" loading="lazy" decoding="async" /></button>)}
          {more && !error && <Button size="sm" variant="secondary" onClick={() => setPage(p => p + 1)}>More</Button>}
        </div>
        <small className="chat-gifs__by">Powered by KLIPY</small>
      </>}
    </div>
  )
}

function NoKey({ admin, onPick, onKey }: { admin: boolean; onPick: (g: Gif) => void; onKey: (k: string) => void }) {
  const [text, setText] = useState('')
  const [k, setK] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const link = async () => {
    const url = gifLink(text)
    if (!url) { setError('Paste a link from giphy.com.'); return }
    setBusy(true)
    const gif = await measureGif(url)
    setBusy(false)
    if (gif) onPick(gif); else setError('That GIF didn’t load. Try another one.')
  }
  const save = async () => {
    setBusy(true)
    const { error: e } = await chatDb().rpc('chat_gif_key_save', { p_key: k })
    setBusy(false)
    if (e) setError(e.message); else onKey(k.trim())
  }
  return (
    <div className="chat-gifs__none">
      <form onSubmit={e => { e.preventDefault(); void link() }}>
        <label>Send a GIF by its link<input autoFocus value={text} onChange={e => { setText(e.target.value); setError('') }} placeholder="https://giphy.com/gifs/…" inputMode="url" /></label>
        <Button type="submit" size="sm" disabled={busy || !text.trim()}>{busy ? 'One moment…' : 'Send'}</Button>
      </form>
      {admin && <form onSubmit={e => { e.preventDefault(); void save() }}>
        <label>Turn on GIF search for everyone<small>Make a free key at <a href="https://partner.klipy.com" target="_blank" rel="noopener noreferrer">partner.klipy.com</a>, then paste it here. Only admins see this.</small>
          <input value={k} onChange={e => { setK(e.target.value); setError('') }} placeholder="KLIPY key" autoComplete="off" /></label>
        <Button type="submit" size="sm" variant="secondary" disabled={busy || !k.trim()}>Save</Button>
      </form>}
      {error && <p role="alert" className="chat-form__err">{error}</p>}
    </div>
  )
}
