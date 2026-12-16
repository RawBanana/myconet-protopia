'use client'

import { useCallback, useState } from 'react'
import type { Template } from './api'

/** The approved templates, asked for once per page (GET /api/admin/whatsapp/templates) when something needs them */
let cache: Promise<{ templates: Template[]; error: string }> | null = null

function load() {
  cache ??= fetch('/api/admin/whatsapp/templates', { cache: 'no-store' })
    .then(async res => {
      const body = await res.json().catch(() => ({}))
      return res.ok ? { templates: body.templates ?? [], error: '' } : { templates: [], error: body.error ?? `Could not list the templates (${res.status}).` }
    })
    .catch(() => ({ templates: [], error: 'Could not reach the portal to list the templates.' }))
  return cache
}

export function useTemplates() {
  const [state, setState] = useState<{ templates: Template[]; error: string; loading: boolean; loaded: boolean }>({ templates: [], error: '', loading: false, loaded: false })
  const ask = useCallback(() => {
    if (state.loaded || state.loading) return
    setState(s => ({ ...s, loading: true }))
    void load().then(r => setState({ ...r, loading: false, loaded: true }))
  }, [state.loaded, state.loading])
  const retry = useCallback(() => { cache = null; setState({ templates: [], error: '', loading: false, loaded: false }) }, [])
  return { ...state, ask, retry }
}

export type { Template }
