'use client'

import { useState } from 'react'
import { Button } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { useSpeech } from '@/core/lib/use-speech'
import type { Duty } from './store'
import type { VoiceChange } from './voice'

/**
 * "Say what to change": the team speaks (or types) feedback on this week's board, the assistant proposes small
 * changes to the board as it is, and they apply the ones they want with one tap. Speech is the browser's own
 * (Chrome, Safari, Edge); where there is none, typing works the same.
 */

export function VoiceBox({ duties, busy, propose, apply }: {
  duties: Duty[]; busy: boolean
  propose: (text: string) => Promise<{ summary: string; changes: VoiceChange[] } | null>
  apply: (changes: VoiceChange[]) => Promise<void>
}) {
  const [text, setText] = useState('')
  const { listening, problem, toggle, stop } = useSpeech(setText)
  const [working, setWorking] = useState('')
  const [result, setResult] = useState<{ summary: string; changes: VoiceChange[] } | null>(null)
  const [skip, setSkip] = useState<Set<number>>(new Set())
  const dutyName = (id: string) => duties.find(d => d.id === id)?.name ?? 'a duty'

  function listen() {
    if (!listening) { setWorking(''); setResult(null) }
    toggle(text)
  }

  async function ask() {
    stop()
    setWorking('Reading it…'); setResult(null); setSkip(new Set())
    const out = await propose(text)
    setWorking(''); setResult(out)
  }

  async function applyChosen() {
    if (!result) return
    setWorking('Changing the board…')
    await apply(result.changes.filter((_, i) => !skip.has(i)))
    setWorking(''); setResult(null); setText('')
  }

  const line = (c: VoiceChange) => c.kind === 'cell'
    ? <><b>{dutyName(c.duty_id)}</b>, {fmtDate(c.day, 'day')}: {c.names.length ? c.names.join(', ') : 'nobody'}</>
    : c.kind === 'away'
      ? <><b>{c.name}</b> away {c.starts_on === c.ends_on ? fmtDate(c.starts_on, 'day') : `${fmtDate(c.starts_on, 'day')} – ${fmtDate(c.ends_on, 'day')}`} (off every duty those days)</>
      : <><b>{c.name}</b>: {c.hours} h a week</>

  return (
    <div className="sched-voice">
      <div className="sched-voice-row">
        <Button size="sm" variant={listening ? 'primary' : 'secondary'} disabled={busy || !!working && !listening} onClick={listen}
          aria-pressed={listening}>{listening ? 'Stop' : '\u{1F3A4} Say what to change'}</Button>
        <textarea rows={listening || text ? 3 : 1} value={text} onChange={e => setText(e.target.value)} disabled={busy}
          placeholder="e.g. Mira can’t clean on Tuesday, she’s cooking. Lena and Roux are on an excursion Thursday. Lena does 5 hours."
          aria-label="Feedback on this week’s board" />
        <Button size="sm" disabled={busy || !!working || !text.trim()} onClick={ask}>Suggest changes</Button>
      </div>
      {!working && problem && <p className="v4-hint" role="alert">{problem}</p>}
      {working && <p className="v4-hint">{working}</p>}
      {result && (
        <div className="sched-voice-result">
          {result.summary && <p className="v4-hint">{result.summary}</p>}
          {!result.changes.length ? <p className="v4-hint">No change to the board in that. Change a cell by hand if needed.</p> : (
            <>
              <ul>
                {result.changes.map((c, i) => (
                  <li key={i}><label>
                    <input type="checkbox" checked={!skip.has(i)} onChange={() => setSkip(s => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })} />{' '}
                    {line(c)}{c.why && <span className="sched-muted"> · {c.why}</span>}
                  </label></li>
                ))}
              </ul>
              <Button size="sm" disabled={busy || !!working || skip.size === result.changes.length} onClick={applyChosen}>Apply {result.changes.length - skip.size} change{result.changes.length - skip.size === 1 ? '' : 's'}</Button>{' '}
              <Button size="sm" variant="secondary" disabled={!!working} onClick={() => setResult(null)}>Not these</Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
