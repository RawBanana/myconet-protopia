'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Icon } from '@/core/components/v4'
import type { Stage } from '../lib/stages'
import { stc } from './status-ui'
import '../status.css'

export interface PipelineCard {
  id: string
  stage: Stage
  title: string
  meta: string
  next: string | null
  late: boolean
  clash: boolean
}

/**
 * A column per stage, like the Task board. Waiting list and Not coming come last, folded. On a phone one stage at a
 * time: a row of stages to pick from, then that stage's stays as a list.
 */
export function PipelineBoard({ cards, columns, labels }: { cards: PipelineCard[]; columns: Stage[]; labels: Record<Stage, string> }) {
  const counts = new Map(columns.map(c => [c, cards.filter(x => x.stage === c).length]))
  const [active, setActive] = useState<Stage>(() => columns.find(c => (counts.get(c) ?? 0) > 0) ?? columns[0])
  const [showFolded, setShowFolded] = useState(false)
  const folded = (c: Stage) => c === 'waiting_list' || c === 'not_coming'

  return (
    <div className="sty-pipe">
      <div className="sty-pipe__pick" role="tablist" aria-label="Status">
        {columns.map(c => (
          <button key={c} type="button" role="tab" aria-selected={c === active} className={c === active ? 'on' : undefined} onClick={() => setActive(c)}>
            <i className={`stc-dot ${stc(c)}`} aria-hidden="true" />{labels[c]} <span>{counts.get(c)}</span>
          </button>
        ))}
      </div>
      <div className="sty-pipe__cols">
        {columns.filter(c => !folded(c) || showFolded).map(c => (
          <section key={c} className={`sty-col ${stc(c)}${c === active ? ' is-active' : ''}`} aria-label={labels[c]}>
            <h3><i className="stc-dot" aria-hidden="true" />{labels[c]} <span>{counts.get(c)}</span></h3>
            {cards.filter(x => x.stage === c).map(x => (
              <Link prefetch={false} key={x.id} href={`/admin/stays/${x.id}`} className="sty-card">
                <b>{x.title}</b>
                <small>{x.meta}</small>
                {x.next && <small className={x.late ? 'sty-late' : undefined}><Icon name="clock" size={12} /> {x.next}</small>}
                {x.clash && <small className="sty-late"><Icon name="alert" size={12} /> Same room and nights as another request</small>}
              </Link>
            ))}
          </section>
        ))}
        <button type="button" className="sty-fold" onClick={() => setShowFolded(v => !v)}>
          {showFolded ? 'Hide Waitlist and Cancelled' : `Waitlist ${counts.get('waiting_list') ?? 0} · Cancelled or declined ${counts.get('not_coming') ?? 0}`}
        </button>
      </div>
    </div>
  )
}
