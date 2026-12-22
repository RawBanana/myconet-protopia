import { NextRequest, NextResponse } from 'next/server'
import { inboxAdmin } from '@/modules/inbox/gate'
import { attachmentLink, EmailError } from '@/modules/inbox/email'

/** GET /api/admin/inbox/email/attachment?m=<email row id>&a=<attachment id>: opens a file sent by email (admins only) */
export async function GET(req: NextRequest) {
  const gate = await inboxAdmin()
  if (gate instanceof NextResponse) return gate
  const m = req.nextUrl.searchParams.get('m') ?? ''
  const a = req.nextUrl.searchParams.get('a') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(m) || !/^[0-9a-zA-Z_-]{1,100}$/.test(a)) return NextResponse.json({ error: 'No such attachment.' }, { status: 404 })
  try {
    return NextResponse.redirect(await attachmentLink(gate.db, m, a), 302)
  } catch (e) {
    const status = e instanceof EmailError ? e.status : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not open the file.' }, { status })
  }
}
