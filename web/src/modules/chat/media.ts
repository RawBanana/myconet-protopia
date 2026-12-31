'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { MAX_SECONDS, wave } from './files'
import type { ChatFile } from './lib'

/** A photo or voice note on its way: its bytes, what the message says about it, and an address to show it from meanwhile */
export interface Outgoing { blob: Blob; about: ChatFile; url: string }

const MOST = 1600
/**
 * A photo made anew at most 1600 pixels wide or high: quick to send and to open, and without what the phone wrote into it,
 * such as where it was taken. Null when this browser can't open it
 */
export async function shrink(file: Blob): Promise<Outgoing | null> {
  const from = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = from
    await img.decode()
    const many = Math.min(1, MOST / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * many))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * many))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    // A see-through picture gets white behind it, not black
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.8, 0.65, 0.5]) {
      const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, 'image/jpeg', quality))
      if (!blob) return null
      if (blob.size < 900_000 || quality === 0.5) return { blob, about: { kind: 'photo', w: canvas.width, h: canvas.height }, url: URL.createObjectURL(blob) }
    }
    return null
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(from)
  }
}

/** What was sent from this page, by the message's ref: shown from here, so it doesn't load again; and sent again if it failed */
export const outgoing = new Map<string, Outgoing>()

// MP4 first: every phone and browser plays it. Older browsers record only WebM
const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']

export type Recording = { secs: number; levels: number[] }
/** A voice note from the microphone. `now` is null when nothing is being recorded */
export function useVoice(onDone: (v: Outgoing) => void, onTrouble: (words: string) => void) {
  const [now, setNow] = useState<Recording | null>(null)
  const run = useRef<{ stop: (keep: boolean) => void } | null>(null)
  const asking = useRef(false), gone = useRef(false)
  const done = useRef({ onDone, onTrouble })
  useEffect(() => { done.current = { onDone, onTrouble } })
  useEffect(() => { gone.current = false; return () => { gone.current = true; run.current?.stop(false) } }, [])

  const start = useCallback(async () => {
    if (run.current || asking.current) return
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices) { done.current.onTrouble('This browser can’t record.'); return }
    asking.current = true
    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch (e) {
      done.current.onTrouble((e as Error).name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone is blocked. Allow it for the portal in the settings of your phone or browser.')
      return
    } finally { asking.current = false }
    const release = () => stream.getTracks().forEach(t => t.stop())
    if (gone.current) { release(); return }
    const type = TYPES.find(t => MediaRecorder.isTypeSupported(t))
    let rec: MediaRecorder
    try { rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 40_000 }) } catch { release(); done.current.onTrouble('This browser can’t record.'); return }
    const bits: Blob[] = [], levels: number[] = [], from = performance.now()
    let keep = false, secs = 0
    // How loud it is, for the bars; without it they stay flat
    let ctx: AudioContext | undefined, ear: AnalyserNode | undefined
    try { ctx = new AudioContext(); void ctx.resume(); ear = ctx.createAnalyser(); ear.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(ear) } catch { ear = undefined }
    const heard = new Uint8Array(1024)
    const tick = setInterval(() => {
      ear?.getByteTimeDomainData(heard)
      levels.push(ear ? Math.sqrt(heard.reduce((n, v) => n + ((v - 128) / 128) ** 2, 0) / heard.length) : 0)
      secs = (performance.now() - from) / 1000
      if (secs >= MAX_SECONDS) run.current?.stop(true)
      else setNow({ secs, levels: levels.slice(-48) })
    }, 100)
    // A phone that goes to sleep stops recording
    let lock: WakeLockSentinel | undefined, over = false
    navigator.wakeLock?.request('screen').then(l => { if (over) void l.release(); else lock = l }).catch(() => {})
    rec.ondataavailable = e => { if (e.data.size) bits.push(e.data) }
    rec.onstop = () => {
      over = true
      clearInterval(tick); void lock?.release(); release(); void ctx?.close().catch(() => {})
      run.current = null
      if (!gone.current) setNow(null)
      if (!keep || gone.current) return
      const blob = new Blob(bits, { type: (rec.mimeType || type || 'audio/mp4').split(';')[0] })
      if (secs < 0.7 || !blob.size) { done.current.onTrouble('That was too short. Press the microphone, talk, then press send.'); return }
      done.current.onDone({ blob, about: { kind: 'voice', secs: Math.max(1, Math.round(secs)), wave: wave(levels) }, url: URL.createObjectURL(blob) })
    }
    // A call or another app takes the microphone: what was said so far stays
    stream.getAudioTracks()[0]?.addEventListener('ended', () => run.current?.stop(true))
    run.current = { stop: k => { keep = k; if (rec.state !== 'inactive') rec.stop() } }
    rec.start(1000)
    setNow({ secs: 0, levels: [] })
  }, [])
  return { now, start, send: () => run.current?.stop(true), cancel: () => run.current?.stop(false) }
}
