'use client'
import { useEffect, useRef, useState } from 'react'

/**
 * Speaking instead of typing, with the browser's own listening (Chrome, Safari, Edge): the words appear in the field while
 * someone talks. Nothing is recorded or kept. Where a browser can't listen, `problem` says so and typing works the same.
 */
interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null
}

function recognition(): Recognition | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
  const R = w.SpeechRecognition ?? w.webkitSpeechRecognition
  return R ? new R() : null
}

// One microphone: starting in one field ends the other
let current: Recognition | null = null

export function useSpeech(onText: (text: string) => void) {
  const [listening, setListening] = useState(false)
  const [problem, setProblem] = useState('')
  const rec = useRef<Recognition | null>(null)
  const say = useRef(onText)
  useEffect(() => { say.current = onText })
  useEffect(() => () => { const r = rec.current; if (r) { r.onresult = null; r.onend = null; r.onerror = null; r.abort() } }, [])

  const stop = () => rec.current?.stop()
  /** Listens and adds to `text`; when already listening, stops */
  function toggle(text: string) {
    if (listening) { stop(); return }
    const r = recognition()
    if (!r) { setProblem('This browser can’t listen. Type it, or use the microphone on your phone’s keyboard.'); return }
    current?.stop()
    const before = text.trim() ? `${text.trim()} ` : ''
    r.lang = navigator.language || 'en-US'; r.interimResults = true; r.continuous = true
    r.onresult = e => say.current(before + Array.from(e.results).map(x => x[0].transcript.trim()).join(' '))
    r.onend = () => { if (current === r) current = null; setListening(false) }
    r.onerror = e => {
      setListening(false)
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setProblem('The microphone is blocked for this page. Allow it in your browser, or type it.')
      else if (e.error !== 'aborted' && e.error !== 'no-speech') setProblem('The microphone stopped. Try again, or type it.')
    }
    rec.current = r; current = r; setProblem('')
    try { r.start(); setListening(true) } catch { setProblem('The microphone stopped. Try again, or type it.') }
  }
  return { listening, problem, toggle, stop }
}
