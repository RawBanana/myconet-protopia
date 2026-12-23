import { NextRequest, NextResponse } from 'next/server'
import { PAGE_COLUMNS, playbookViewer, storeError, type PlaybookViewer } from '@/modules/playbook/store'
import { readInput } from '@/modules/playbook/lib'

/** An admin, or the response to send back. The database checks again (row security: only admins write). */
async function editor(): Promise<PlaybookViewer | NextResponse> {
  const who = await playbookViewer()
  if (!who) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!who.signedIn) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  if (!who.admin) return NextResponse.json({ error: 'Only admins change the Playbook.' }, { status: 403 })
  return who
}

const CHANGED = 'Someone changed this page since you opened it. Copy your text, reload, and add it again.'

/** POST /api/playbook: a new page, or with { id, base } a change to one (base: its updated_at when it was opened) */
export async function POST(req: NextRequest) {
  const who = await editor()
  if (who instanceof NextResponse) return who
  const raw = await req.json().catch(() => null) as { id?: unknown; base?: unknown } | null
  const input = readInput(raw)
  if (typeof input === 'string') return NextResponse.json({ error: input }, { status: 400 })
  const id = typeof raw?.id === 'string' ? raw.id : null
  if (!id) {
    const { data, error } = await who.db.from('playbook_pages').insert(input).select(PAGE_COLUMNS).single()
    return error ? NextResponse.json({ error: storeError(error) }, { status: 400 }) : NextResponse.json({ page: data })
  }
  const { data, error } = await who.db.from('playbook_pages').update(input).eq('id', id).eq('updated_at', String(raw?.base ?? '')).select(PAGE_COLUMNS)
  if (error) return NextResponse.json({ error: storeError(error) }, { status: 400 })
  if (!data?.length) return NextResponse.json({ error: CHANGED }, { status: 409 })
  return NextResponse.json({ page: data[0] })
}

/** DELETE /api/playbook { id, base }: the page goes; its text stays in playbook_versions */
export async function DELETE(req: NextRequest) {
  const who = await editor()
  if (who instanceof NextResponse) return who
  const raw = await req.json().catch(() => null) as { id?: unknown; base?: unknown } | null
  if (typeof raw?.id !== 'string') return NextResponse.json({ error: 'Which page?' }, { status: 400 })
  const { data, error } = await who.db.from('playbook_pages').delete().eq('id', raw.id).eq('updated_at', String(raw.base ?? '')).select('id')
  if (error) return NextResponse.json({ error: storeError(error) }, { status: 400 })
  if (!data?.length) return NextResponse.json({ error: CHANGED }, { status: 409 })
  return NextResponse.json({ ok: true })
}
