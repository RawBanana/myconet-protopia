'use client'

import BackLayer from '@/core/components/BackLayer'
import { useEffect, useState } from 'react'
import { Icon } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { CalendarPicker } from './CalendarPicker'
import { PersonPicker } from './PersonPicker'
import type { TaskPerson } from './TaskModal'
import { INITIATIVE_STATUSES, type Initiative, type InitiativeStatus } from './lib/initiatives'
import { INITIATIVE_SELECT } from './lib/initiatives-data'
import './task-window.css'

/** Start a project, or change one: its name, what it's for, status, lead and dates. In a window, like a task. */
export function InitiativeModal({ initiative, people, userId, onClose, onSaved, onDeleted }: {
  /** null: a new project */
  initiative: Initiative | null
  people: TaskPerson[]
  userId: string | null
  onClose: () => void
  onSaved: (initiative: Initiative) => void
  onDeleted?: () => void
}) {
  const [title, setTitle] = useState(initiative?.title ?? '')
  const [description, setDescription] = useState(initiative?.description ?? '')
  const [status, setStatus] = useState<InitiativeStatus>(initiative?.status ?? 'active')
  const [lead, setLead] = useState(initiative ? initiative.lead_user_id ?? '' : userId ?? '')
  const [start, setStart] = useState<string | null>(initiative?.start_date ?? null)
  const [target, setTarget] = useState<string | null>(initiative?.target_date ?? null)
  const [saving, setSaving] = useState(false)
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  async function save() {
    if (!title.trim()) return
    if (start && target && start > target) { setError('The start date is after the target date.'); return }
    setSaving(true); setError('')
    const fields = { title: title.trim(), description: description.trim() || null, status, lead_user_id: lead || null, start_date: start, target_date: target }
    const table = createClient().from('initiatives')
    const { data, error: e } = initiative
      ? await table.update(fields).eq('id', initiative.id).select(INITIATIVE_SELECT)
      : await table.insert({ ...fields, created_by: userId }).select(INITIATIVE_SELECT)
    setSaving(false)
    // RLS rejects an update silently (0 rows, no error)
    if (e || !data.length) { setError(e?.message ?? 'Only this project’s lead or an admin can change it.'); return }
    onSaved(data[0] as Initiative)
  }

  async function remove() {
    if (!initiative) return
    setSaving(true); setError('')
    const { data, error: e } = await createClient().from('initiatives').delete().eq('id', initiative.id).select('id')
    setSaving(false)
    if (e || !data.length) { setError(e?.message ?? 'Only this project’s lead or an admin can delete it.'); return }
    onDeleted?.()
  }

  return (
    <div className="pm-back" onClick={onClose}><BackLayer onBack={onClose} />
      <div role="dialog" aria-modal="true" aria-label={initiative ? `Edit ${initiative.title}` : 'New project'} className="pm-dialog" onClick={e => e.stopPropagation()}>
        <div className="pm-head">
          <div className="pj5-label">{initiative ? 'Edit project' : 'New project'}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="tm5-close"><Icon name="x" size={20} /></button>
        </div>
        <div className="pm-body">
          <input aria-label="Name" value={title} onChange={e => setTitle(e.target.value)} maxLength={120} autoFocus={!initiative}
            placeholder="Name, e.g. Website" className="v4-input pj5-field pm-title" />
          <div className="pm-grid">
            <div>
              <label className="pm-label" htmlFor="in-status">Status</label>
              <select id="in-status" value={status} onChange={e => setStatus(e.target.value as InitiativeStatus)} className="v4-input pj5-field">
                {INITIATIVE_STATUSES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
            <div>
              <label className="pm-label" htmlFor="in-lead">Lead</label>
              <PersonPicker id="in-lead" value={lead} onChange={setLead} people={people} userId={userId} allowNameTag={false} />
            </div>
            <div>
              <span className="pm-label">Starts</span>
              <CalendarPicker value={start} onChange={setStart} placeholder="No start date" />
            </div>
            <div>
              <span className="pm-label">Target date</span>
              <CalendarPicker value={target} onChange={setTarget} placeholder="No target date" />
            </div>
          </div>
          <div className="pm-field">
            <label className="pm-label" htmlFor="in-desc">What it’s for</label>
            <textarea id="in-desc" value={description} onChange={e => setDescription(e.target.value)} rows={4} maxLength={5000}
              placeholder="What this project is for, and what done looks like" className="v4-input pj5-field" />
          </div>
        </div>
        {error && <div className="pj5-error tm5-error" role="alert">{error}</div>}
        <div className="pm-foot">
          {initiative ? (sure
            ? <span className="in-sure">Its tasks stay on the board. <button type="button" onClick={remove} disabled={saving} className="v4-btn v4-btn--secondary v4-btn--sm tm5-delete">Delete it</button></span>
            : <button type="button" onClick={() => setSure(true)} className="v4-btn v4-btn--secondary v4-btn--sm tm5-delete">Delete project</button>) : <span />}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={onClose} className="v4-btn v4-btn--secondary v4-btn--sm">Cancel</button>
            <button type="button" onClick={save} disabled={saving || !title.trim()} className="v4-btn v4-btn--primary v4-btn--sm">{saving ? 'Saving…' : initiative ? 'Save' : 'Start project'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
