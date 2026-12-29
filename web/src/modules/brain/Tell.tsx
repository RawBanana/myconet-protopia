'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button, Icon } from '@/core/components/v4'
import { plural } from '@/core/lib/format'
import { isNote, parts } from './intake'
import { ACCEPT, hear, readFile, type Taken } from './read-file'

const MAX_RECORDING = 30 * 60
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** The microphone as a recorder: the sound stays in this page until its words are written down */
function useRecorder(onSound: (sound: Blob) => void) {
  const [seconds, setSeconds] = useState<number | null>(null)
  const rec = useRef<MediaRecorder | null>(null)
  const [starting, setStarting] = useState(false)
  const gone = useRef(false)
  const done = useRef(onSound)
  useEffect(() => { done.current = onSound })
  useEffect(() => {
    gone.current = false
    return () => { gone.current = true; const r = rec.current; if (r) { r.onstop = null; r.stream.getTracks().forEach(t => t.stop()) } }
  }, [])
  const on = seconds !== null
  useEffect(() => {
    if (!on) return
    const from = Date.now()
    const tick = setInterval(() => {
      const s = Math.floor((Date.now() - from) / 1000)
      setSeconds(s)
      if (s >= MAX_RECORDING && rec.current?.state === 'recording') rec.current.stop()
    }, 500)
    // A phone that goes to sleep stops recording, and leaving the page loses it
    let lock: WakeLockSentinel | undefined, over = false
    navigator.wakeLock?.request('screen').then(l => { if (over) void l.release(); else lock = l }).catch(() => {})
    const stay = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', stay)
    return () => { over = true; clearInterval(tick); void lock?.release(); window.removeEventListener('beforeunload', stay) }
  }, [on])

  /** Says what's wrong, or nothing when it records */
  async function start(): Promise<string | null> {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices) return 'This browser can’t record. Add a recording as a file, or type it.'
    setStarting(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (gone.current) { stream.getTracks().forEach(t => t.stop()); return null }
      const r = new MediaRecorder(stream), bits: Blob[] = []
      r.ondataavailable = e => { if (e.data.size) bits.push(e.data) }
      r.onstop = () => { stream.getTracks().forEach(t => t.stop()); rec.current = null; setSeconds(null); done.current(new Blob(bits, { type: r.mimeType })) }
      rec.current = r
      r.start(1000)
      setSeconds(0)
      return null
    } catch (e) {
      return (e as Error).name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone is blocked for this page. Allow it in your browser, or type it.'
    } finally { setStarting(false) }
  }
  return { seconds, starting, start, stop: () => { if (rec.current?.state === 'recording') rec.current.stop() } }
}

interface Item extends Taken { id: number }
interface Failed { id: number; name: string; why: string; again: () => void }
let ids = 0

/** "Tell it something": typed, pasted, spoken or from files. Everything is text the person can read before it's told */
export function Tell() {
  const router = useRouter()
  const [text, setText] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [failed, setFailed] = useState<Failed[]>([])
  const [working, setWorking] = useState('')
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const [over, setOver] = useState(false)
  const pick = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null)
  const { seconds, starting, start, stop } = useRecorder(sound => void listen(sound))
  const recording = seconds !== null

  const drop = (id: number) => { setItems(l => l.filter(i => i.id !== id)); setFailed(l => l.filter(i => i.id !== id)) }

  async function listen(sound: Blob) {
    setSaid(null); setWorking('Writing it down…')
    try {
      const words = await hear(sound, setWorking)
      setText(t => (t.trim() ? `${t.trim()}\n\n${words}` : words))
      setSaid({ ok: true, text: 'Written down. Check it, then press “Tell it”.' })
    } catch (e) {
      // The recording is still here: nobody has to say it twice
      const id = ++ids
      setFailed(l => [...l, { id, name: 'Voice note', why: why(e), again: () => { drop(id); void listen(sound) } }])
    }
    setWorking('')
  }

  async function add(files: File[]) {
    setSaid(null)
    for (const [i, f] of files.entries()) {
      const say = (t: string) => setWorking(files.length > 1 ? `${i + 1} of ${files.length}: ${t}` : t)
      try {
        const got = await readFile(f, say)
        setItems(l => [...l, ...got.map(g => ({ ...g, id: ++ids }))])
      } catch (e) {
        const id = ++ids
        setFailed(l => [...l, { id, name: f.name, why: why(e), again: () => { drop(id); void add([f]) } }])
      }
    }
    setWorking('')
  }

  async function send() {
    setSaid(null); setWorking('Sorting…')
    const many = items.length > 5
    const jobs = [
      ...parts(text).map(t => ({ text: t, file: undefined as string | undefined, id: 0, last: false })),
      ...items.flatMap(i => parts(i.text).map((t, n, all) => ({ text: t, file: all.length > 1 ? `${i.name} (${n + 1} of ${all.length})` : i.name, id: i.id, last: n === all.length - 1 }))),
    ]
    let notes = 0, proposals = 0, unsorted = 0, typed = parts(text)
    try {
      for (const [n, j] of jobs.entries()) {
        if (jobs.length > 1) setWorking(`Sorting, ${n + 1} of ${jobs.length}…`)
        const res = await fetch('/api/brain/tell', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: j.text, file: j.file, quiet: many && !!j.file }) })
        const r = await res.json() as { error?: string; sorted?: boolean; notes?: number; proposals?: number }
        if (!res.ok) throw new Error(r.error)
        notes += r.notes ?? 0; proposals += r.proposals ?? 0; if (!r.sorted) unsorted++
        // What was told goes, so trying again after a failure never tells it twice
        if (!j.file) { typed = typed.slice(1); setText(typed.join('\n\n')) } else if (j.last) drop(j.id)
      }
      const got = [notes && `${notes} to remember`, proposals && `${proposals} to answer in Order of events`].filter(Boolean).join(', ')
      setSaid({ ok: true, text: [got && `Sorted: ${got}.`, unsorted && (jobs.length === 1 ? 'Saved. It will be sorted tomorrow morning.' : `${unsorted} saved to be sorted in the coming mornings.`), !got && !unsorted && 'Read. There was nothing new in it.'].filter(Boolean).join(' ') })
    } catch (e) { setSaid({ ok: false, text: e instanceof TypeError || !(e as Error).message ? 'That didn’t send. What’s left is still here: try again.' : (e as Error).message }) }
    router.refresh()
    setWorking('')
  }

  const chosen = (e: React.ChangeEvent<HTMLInputElement>, only?: (f: File) => boolean) => {
    const files = [...(e.target.files ?? [])].filter(f => !only || only(f))
    e.target.value = ''
    if (files.length) void add(files)
    else if (only) setSaid({ ok: false, text: 'There are no notes in this folder.' })
  }
  const idle = !working && !recording && !starting
  return (
    <section className={`v4-card brn-tell${over ? ' is-over' : ''}`}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); if (idle) void add([...e.dataTransfer.files]) }}>
      <label htmlFor="brn-tell"><b>Tell it something</b><small>A decision, something that went wrong, an idea, notes from a talk. Type, paste, talk or add files. It sorts the rest. Leave out private things about people.</small></label>
      <textarea id="brn-tell" className="v4-input" rows={text.length > 300 ? 10 : 4} maxLength={60000} value={text} disabled={!!working} onChange={e => setText(e.target.value)}
        onPaste={e => { const files = [...e.clipboardData.files]; if (files.length && idle) { e.preventDefault(); void add(files) } }} />
      <div className="brn-actions">
        {recording
          ? <Button size="sm" className="brn-rec" onClick={stop}><i aria-hidden="true" />Stop <span className="brn-rec__time">{clock(seconds)}</span></Button>
          : <Button size="sm" variant="secondary" icon="mic" disabled={!idle} onClick={() => { setSaid(null); void start().then(p => { if (p) setSaid({ ok: false, text: p }) }) }}>Record a voice note</Button>}
        <Button size="sm" variant="secondary" icon="upload" disabled={!idle} onClick={() => pick.current?.click()}>Add files</Button>
        <Button size="sm" variant="quiet" className="brn-folder" disabled={!idle} onClick={() => folder.current?.click()}>Add a folder of notes</Button>
        <input ref={pick} type="file" multiple hidden accept={ACCEPT} aria-label="Add files" onChange={e => chosen(e)} />
        <input ref={folder} type="file" multiple hidden aria-label="Add a folder of notes" {...{ webkitdirectory: '' }} onChange={e => chosen(e, f => isNote(f.webkitRelativePath) && f.size > 0)} />
      </div>
      {recording && <small>Recording. Talk as long as you like, up to half an hour.</small>}
      {(items.length > 0 || failed.length > 0) && (
        <ul className="brn-files">
          {failed.map(f => (
            <li key={f.id}>
              <Icon name="alert" size={16} /><span><b translate="no">{f.name}</b><small className="brn-error" role="alert">{f.why}</small></span>
              <Button size="sm" variant="quiet" disabled={!idle} onClick={f.again}>Try again</Button>
              <Button size="sm" variant="quiet" disabled={!idle} aria-label={`Leave out: ${f.name}`} onClick={() => drop(f.id)}><Icon name="x" size={14} /></Button>
            </li>
          ))}
          {items.slice(0, 8).map(i => (
            <li key={i.id}>
              <Icon name="file" size={16} />
              <details><summary><b translate="no">{i.name.split('/').pop()}</b>{i.cut && <small>Long: only the first part is read</small>}</summary><p translate="no">{i.text.slice(0, 1500)}{i.text.length > 1500 && '…'}</p></details>
              <Button size="sm" variant="quiet" disabled={!idle} aria-label={`Leave out: ${i.name}`} onClick={() => drop(i.id)}><Icon name="x" size={14} /></Button>
            </li>
          ))}
          {items.length > 8 && <li><span>{`and ${plural(items.length - 8, 'more file')}`}</span><Button size="sm" variant="quiet" disabled={!idle} onClick={() => setItems([])}>Leave them all out</Button></li>}
        </ul>
      )}
      <div className="brn-actions">
        <Button size="sm" disabled={!idle || (!text.trim() && !items.length)} onClick={() => void send()}>Tell it</Button>
        {working ? <span className="v4-hint" role="status">{working}</span> : said && <span className={said.ok ? 'v4-hint' : 'brn-error'} role={said.ok ? 'status' : 'alert'}>{said.text}</span>}
      </div>
      {!text && !items.length && !recording && <small>Recordings and files aren’t kept, only their words.</small>}
    </section>
  )
}

const why = (e: unknown) => (e instanceof TypeError || !(e as Error)?.message ? 'The connection dropped.' : (e as Error).message)
