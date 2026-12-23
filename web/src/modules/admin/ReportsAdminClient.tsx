'use client'

import { useServerState } from '@/core/lib/use-server-state'
import { useState } from 'react'
import Link from 'next/link'
import { Button, Chip, ChipRow, EmptyState, PageHeader, Tag } from '@/core/components/v4'
import AdminTabs from '@/modules/admin/AdminTabs'
import { fmtDate } from '@/core/lib/format'

/**
 * Admin › Reports: the bugs and feature requests people send with Report a bug (the menu under their name in the
 * top bar), with the picture of their screen when they clicked. Mark one done when it's fixed or answered.
 */

export interface ReportRow {
  id: string
  created_at: string
  kind: 'bug' | 'feature'
  message: string
  page: string | null
  browser: string | null
  status: 'new' | 'done'
  from: { name: string; username: string } | null
  screenshot: string | null
}

type Filter = 'new' | 'bug' | 'feature' | 'done'

export default function ReportsAdminClient({ initial }: { initial: ReportRow[] }) {
  const [rows, setRows] = useServerState(initial)
  const [filter, setFilter] = useState<Filter>('new')
  const [error, setError] = useState('')

  const count = (f: Filter) => rows.filter(r => match(r, f)).length
  const shown = rows.filter(r => match(r, filter))

  async function setStatus(id: string, status: ReportRow['status']) {
    setError('')
    const before = rows
    setRows(rs => rs.map(r => (r.id === id ? { ...r, status } : r)))
    const res = await fetch('/api/reports', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, status }) }).catch(() => null)
    if (!res?.ok) {
      setRows(before)
      setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'It didn’t save. Try again.')
    }
  }

  return (
    <div style={{ maxWidth: 1000, margin: '0 auto', padding: '32px 20px 80px' }}>
      <PageHeader eyebrow="Admin" title="Reports" subtitle="Bugs and feature requests people sent with Report a bug, with a picture of their screen. Mark one done when it’s fixed or answered." />

      <AdminTabs active="reports" />

      <ChipRow>
        <Chip on={filter === 'new'} onClick={() => setFilter('new')} count={count('new')}>New</Chip>
        <Chip on={filter === 'bug'} onClick={() => setFilter('bug')} count={count('bug')}>Bugs</Chip>
        <Chip on={filter === 'feature'} onClick={() => setFilter('feature')} count={count('feature')}>Feature requests</Chip>
        <Chip on={filter === 'done'} onClick={() => setFilter('done')} count={count('done')}>Done</Chip>
      </ChipRow>

      {error && <p role="alert" style={{ fontSize: 13, color: 'var(--red-ink, #ae3a35)' }}>{error}</p>}

      {shown.length === 0 ? (
        <EmptyState icon="flag" title={rows.length ? 'Nothing here' : 'No reports yet'}
          text={rows.length ? 'No report matches.' : 'Report a bug was replaced by Feedback on WhatsApp (23 Dec 2026). Reports sent before then stay here.'} />
      ) : (
        <div style={{ display: 'grid', gap: 12, marginTop: 16 }}>
          {shown.map(r => (
            <article key={r.id} id={r.id} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, padding: 16, borderRadius: 14, background: 'var(--surface)', border: '1px solid var(--rule)', opacity: r.status === 'done' ? 0.7 : 1 }}>
              <div style={{ display: 'grid', gap: 8, alignContent: 'start', minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Tag icon={r.kind === 'bug' ? 'flag' : 'star'}>{r.kind === 'bug' ? 'Bug' : 'Feature request'}</Tag>
                  {r.status === 'done' && <Tag icon="check">Done</Tag>}
                </div>
                <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: 'var(--ink)' }}>{r.message}</p>
                <div style={{ fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.6 }}>
                  {r.from ? <Link href={`/u/${r.from.username}`} style={{ color: 'inherit' }}>{r.from.name}</Link> : 'Someone whose account is gone'}
                  {' · '}{fmtDate(r.created_at, 'yearTime')}
                  {r.page && <> · <Link href={r.page} style={{ color: 'inherit', fontFamily: 'var(--mono)' }}>{r.page}</Link></>}
                </div>
                {r.browser && <div style={{ fontSize: 11, color: 'var(--ink-4)', overflowWrap: 'anywhere' }}>{r.browser}</div>}
                <div>
                  {r.status === 'new'
                    ? <Button size="sm" variant="secondary" icon="check" onClick={() => setStatus(r.id, 'done')}>Mark done</Button>
                    : <Button size="sm" variant="quiet" onClick={() => setStatus(r.id, 'new')}>Mark as new</Button>}
                </div>
              </div>
              {r.screenshot && (
                <a href={r.screenshot} target="_blank" rel="noreferrer" title="Open the full picture">
                  <img src={r.screenshot} alt="Their screen when they clicked Report a bug" style={{ width: '100%', borderRadius: 10, border: '1px solid var(--rule)', display: 'block' }} />
                </a>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

function match(r: ReportRow, f: Filter) {
  if (f === 'done') return r.status === 'done'
  if (f === 'new') return r.status === 'new'
  return r.kind === f && r.status === 'new'
}
