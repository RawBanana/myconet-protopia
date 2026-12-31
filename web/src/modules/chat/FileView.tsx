'use client'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '@/core/components/v4'
import BackLayer from '@/core/components/BackLayer'
import { clock } from './files'
import { outgoing } from './media'
import type { ChatFile, Message } from './lib'
import './file-view.css'

/** Only one voice note plays at a time */
let playing: HTMLAudioElement | null = null

/** A message's photo or voice note. The address asks each time whether the reader may see it */
export default function FileView({ m }: { m: Pick<Message, 'id' | 'ref' | 'name' | 'file'> }) {
  const f = m.file
  if (!f) return null
  const src = outgoing.get(m.ref)?.url ?? `/api/chat/file/${m.id}`
  if (f.gone) return <Gone kind={f.kind} />
  return f.kind === 'photo' ? <Photo key={m.ref} src={src} f={f} name={m.name} /> : <Voice key={m.ref} src={src} f={f} name={m.name} />
}

const Gone = ({ kind }: { kind: ChatFile['kind'] }) => <i className="chat-gone">{kind === 'photo' ? 'This photo isn’t kept any more' : 'This voice note isn’t kept any more'}</i>

function Photo({ src, f, name }: { src: string; f: Extract<ChatFile, { kind: 'photo' }>; name: string }) {
  const [open, setOpen] = useState(false)
  const [bad, setBad] = useState(false)
  // The address stays the same as when it opened: the one from this page gives way to the saved one without a flash
  const [from] = useState(src)
  if (bad) return <i className="chat-gone">The photo can’t be opened</i>
  return <>
    <button type="button" className="chat-photo" style={{ width: Math.round(Math.min(300, f.w, 340 * f.w / f.h)) }} onClick={() => setOpen(true)} aria-label={`Open the photo from ${name}`}>
      <img src={from} width={f.w} height={f.h} alt={`Photo from ${name}`} loading="lazy" decoding="async" onError={() => setBad(true)} />
    </button>
    {open && <Big src={from} alt={`Photo from ${name}`} onClose={() => setOpen(false)} />}
  </>
}

/** A photo over the whole screen */
function Big({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const x = useRef<HTMLButtonElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    x.current?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current() } else if (e.key === 'Tab') { e.preventDefault(); x.current?.focus() } }
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('keydown', key, true); before?.focus({ preventScroll: true }) }
  }, [])
  return createPortal(<div className="chat-big" role="dialog" aria-modal="true" aria-label={alt} onClick={onClose}>
    <BackLayer onBack={onClose} />
    <img src={src} alt={alt} />
    <button ref={x} type="button" aria-label="Close" onClick={onClose}><Icon name="x" size={24} /></button>
  </div>, document.body)
}

function Voice({ src, f, name }: { src: string; f: Extract<ChatFile, { kind: 'voice' }>; name: string }) {
  const [from] = useState(src)
  const audio = useRef<HTMLAudioElement>(null)
  const [on, setOn] = useState(false)
  const [at, setAt] = useState(0)
  const [bad, setBad] = useState(false)
  useEffect(() => { const a = audio.current; return () => { a?.pause(); if (playing === a) playing = null } }, [])
  const flip = () => {
    const a = audio.current
    if (!a) return
    if (!a.paused) { a.pause(); return }
    if (playing && playing !== a) playing.pause()
    playing = a
    a.play().catch(e => { if ((e as Error).name !== 'AbortError') setBad(true) })
  }
  const bars = [...(f.wave || '3'.repeat(40))]
  const part = Math.min(1, at / f.secs)
  if (bad) return <i className="chat-gone">This voice note can’t be played here</i>
  return (
    <div className="chat-voice">
      <button type="button" onClick={flip} aria-label={on ? 'Pause' : `Play the voice note from ${name}, ${clock(f.secs)}`}><Icon name={on ? 'pause' : 'play'} size={20} /></button>
      <span className="chat-wave" aria-hidden onClick={e => {
        const a = audio.current, box = e.currentTarget.getBoundingClientRect()
        if (!a || !a.readyState) { flip(); return }
        const to = (e.clientX - box.left) / box.width * f.secs
        a.currentTime = to; setAt(to)
      }}>{bars.map((b, i) => <i key={i} className={part > 0 && i / bars.length < part ? 'on' : undefined} style={{ height: `${12 + Number(b) / 9 * 88}%` }} />)}</span>
      <time>{clock(on || at ? at : f.secs)}</time>
      <audio ref={audio} src={from} preload="none" onPlay={() => setOn(true)} onPause={() => setOn(false)} onTimeUpdate={e => setAt(e.currentTarget.currentTime)}
        onEnded={() => { setOn(false); setAt(0) }} onError={() => setBad(true)} />
    </div>
  )
}
