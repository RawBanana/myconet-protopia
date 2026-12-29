'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/core/components/v4'

interface State { on: boolean; all: number; left: number }

/** The community's own notes (the folder people open in Obsidian): how many the brain hasn't read, and reading them one by one */
export function Vault() {
  const router = useRouter()
  const [state, setState] = useState<State | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')
  const stop = useRef(false)
  useEffect(() => {
    let gone = false
    fetch('/api/brain/vault').then(r => r.json()).then((s: State) => { if (!gone) setState(s) }).catch(() => {})
    return () => { gone = true; stop.current = true }
  }, [])

  async function bring() {
    stop.current = false; setBusy(true); setSaid('')
    const skip: string[] = []
    let kept = 0, failed = 0
    while (!stop.current && failed < 3) {
      const res = await fetch('/api/brain/vault', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ skip }) }).catch(() => null)
      const r = await res?.json().catch(() => null) as { left?: number; notes?: number; done?: boolean; sha?: string | null } | null
      if (!res?.ok || !r) { failed++; if (r?.sha) skip.push(r.sha); continue }
      failed = 0; kept += r.notes ?? 0
      setState(s => s && { ...s, left: r.left ?? s.left })
      if (r.done) break
    }
    setBusy(false)
    setSaid(failed >= 3 ? 'It stopped, because notes couldn’t be read just now. The ones it read are kept: go on later.' : kept ? `Kept ${kept} things worth remembering.` : 'There was nothing new to remember.')
    router.refresh()
  }

  if (!state?.on || (!state.left && !said)) return null
  return (
    <section className="v4-card brn-tell">
      <div><b>The community’s Obsidian notes</b><small>{state.left ? `${state.left} of ${state.all} aren’t in here yet. It reads each one and keeps what still holds. The notes stay where they are.` : 'All of them are in here.'}</small></div>
      <div className="brn-actions">
        {busy ? <Button size="sm" variant="secondary" onClick={() => { stop.current = true }}>Stop</Button>
          : state.left > 0 && <Button size="sm" variant="secondary" onClick={() => void bring()}>Bring them in</Button>}
        <span className="v4-hint" role="status">{busy ? 'Reading, one after another. Keep this page open.' : said}</span>
      </div>
    </section>
  )
}
