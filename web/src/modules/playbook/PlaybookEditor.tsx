'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button, Icon } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import GuideText from '@/modules/m17-org/GuideText'
import { AUDIENCES, LIMITS, audienceOf, type Audience, type PlaybookPage, type PlaybookVersion } from './lib'

/**
 * Writes one page of the Playbook: title, summary, section, who reads it, its place in the order and its text
 * (markdown, with a preview). Earlier versions can be put back into the form; nothing changes until Save.
 */
export default function PlaybookEditor({ page, sections, slugs, lastSort, versions }: {
  page: PlaybookPage | null; sections: string[]; slugs: string[]; lastSort: number; versions: PlaybookVersion[]
}) {
  const router = useRouter()
  const [title, setTitle] = useState(page?.title ?? '')
  const [summary, setSummary] = useState(page?.summary ?? '')
  const [section, setSection] = useState(page?.section ?? '')
  // A new page has no reader until someone chooses one
  const [audience, setAudience] = useState<Audience | null>(page?.audience ?? null)
  const [sort, setSort] = useState(String(page?.sort ?? lastSort + 10))
  const [body, setBody] = useState(page?.body ?? '')
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  async function send(method: 'POST' | 'DELETE', payload: object, then: (slug: string) => string) {
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/playbook', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: page?.id, base: page?.updated_at, ...payload }) })
      const out = await res.json().catch(() => ({})) as { error?: string; page?: { slug: string } }
      if (!res.ok) throw new Error(out.error || 'Could not save. Try again.')
      router.push(then(out.page?.slug ?? ''))
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.')
      setBusy(false)
    }
  }
  // An existing page keeps its address when its title changes, so links to it still work
  const save = () => send('POST', { slug: page?.slug, title, summary, section, audience, sort: Number(sort), body }, slug => `/playbook/${slug}`)

  function bringBack(v: PlaybookVersion) {
    setTitle(v.title); setSummary(v.summary); setSection(v.section); setAudience(v.audience); setSort(String(v.sort)); setBody(v.body)
    setNote('The earlier version is in the form. Save to put it back.')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="cv4-editor">
      {note && <p className="v4-hint" role="status">{note}</p>}
      <label className="v4-field"><span>Title</span>
        <input className="v4-input" value={title} onChange={e => setTitle(e.target.value)} maxLength={LIMITS.title} /></label>
      <label className="v4-field"><span>Summary <small>one line, shown in the list</small></span>
        <input className="v4-input" value={summary} onChange={e => setSummary(e.target.value)} maxLength={LIMITS.summary} /></label>
      <div className="cv4-editor__grid">
        <label className="v4-field"><span>Section</span>
          <input className="v4-input" list="pb-sections" value={section} onChange={e => setSection(e.target.value)} maxLength={LIMITS.section} />
          <datalist id="pb-sections">{sections.map(s => <option key={s} value={s} />)}</datalist></label>
        <label className="v4-field"><span>Order <small>lower comes first</small></span>
          <input className="v4-input" type="number" min={0} value={sort} onChange={e => setSort(e.target.value)} /></label>
      </div>
      <div className="v4-field">
        <span>Who can read it</span>
        <div className="v4-seg cv4-seg" role="radiogroup" aria-label="Who can read it">
          {AUDIENCES.map(a => <button key={a.id} type="button" role="radio" aria-checked={audience === a.id} className={audience === a.id ? 'on' : ''} onClick={() => setAudience(a.id)}>{a.id !== 'everyone' && <Icon name="lock" size={12} />}{a.label}</button>)}
        </div>
        <small className="v4-hint">{audience ? `${audienceOf(audience).help}. ` : ''}Never put passwords or private details about people in a page.</small>
      </div>
      <div className="v4-field">
        <div className="cv4-editor__bar"><span>Text</span>
          <Button size="sm" variant="secondary" icon={preview ? 'pencil' : 'eye'} onClick={() => setPreview(!preview)}>{preview ? 'Write' : 'Preview'}</Button></div>
        {preview
          ? <div className="v4-card cv4-guide cv4-editor__preview"><GuideText text={body} linkTo={t => (slugs.includes(t) ? `/playbook/${t}` : null)} /></div>
          : <textarea className="v4-input cv4-editor__text" value={body} onChange={e => setBody(e.target.value)} rows={24} maxLength={LIMITS.body} spellCheck aria-label="Text" />}
        <small className="v4-hint">## makes a heading, - a list, **bold**. [[laundry]] links the page whose address ends in “laundry”.</small>
      </div>
      {error && <p className="cv4-editor__error" role="alert"><Icon name="alert" size={14} /> {error}</p>}
      <div className="cv4-editor__actions">
        <Button icon="check" onClick={save} disabled={busy || !title.trim() || !section.trim() || !audience}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button variant="secondary" href={page ? `/playbook/${page.slug}` : '/playbook'}>Cancel</Button>
        {page && (asking
          ? <Button variant="secondary" disabled={busy} onClick={() => send('DELETE', {}, () => '/playbook')}>Yes, delete this page</Button>
          : <Button variant="secondary" disabled={busy} onClick={() => setAsking(true)}>Delete</Button>)}
      </div>
      {versions.length > 0 && (
        <details className="pb-versions">
          <summary>Earlier versions · {versions.length}</summary>
          <div className="v4-list">
            {versions.map(v => (
              <div key={v.id} className="v4-row">
                <span className="pb-versions__t"><b>{v.title}</b><span className="v4-hint">{fmtDate(v.written_at)} · {audienceOf(v.audience).label}</span></span>
                <Button size="sm" variant="secondary" onClick={() => bringBack(v)}>Use this one</Button>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}
