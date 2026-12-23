import { after, NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/core/lib/supabase/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { EVENT_KINDS } from '@/modules/m14-events/lib/permissions'
import { INVITE_TZ, NotReady, canSendInvites, readInviteState, runInvites, sendTestInvite, whenLine } from '@/modules/m14-events/lib/invites'
import { inviteKey, planInvites, type InviteOverview, type InviteState } from '@/modules/m14-events/lib/invite-plan'
import type { EventKind } from '@/modules/m14-events/types'

type Table = { from: (t: string) => any }

/** Calendar invites' settings and what's about to go out. Admins only: it says who has no email address */
async function admin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: me } = await supabase.from('user_profiles').select('role, first_name').eq('id', user.id).maybeSingle()
  return me?.role === 'admin' ? { id: user.id, email: user.email ?? '', name: me.first_name ?? 'You' } : null
}
const refused = () => NextResponse.json({ error: 'Only admins can see calendar invites.' }, { status: 403 })
const problem = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof NotReady ? 503 : 500 })

function overview(state: InviteState): InviteOverview {
  const stopped = new Set(state.optouts)
  // What would go out now if invites were on
  const plan = planInvites(state, INVITE_TZ)
  const byKey = new Map<string, InviteOverview['next'][number]>()
  for (const a of plan) {
    const g = byKey.get(`${a.key} ${a.what}`)
    if (g) g.people++
    else byKey.set(`${a.key} ${a.what}`, { key: a.key, what: a.what, title: a.snapshot.title, when: whenLine(a.snapshot, state.now), people: 1 })
  }
  return {
    enabled: state.settings.enabled, kinds: state.settings.kinds, daysAhead: state.settings.days_ahead,
    lastRunAt: state.settings.last_run_at, lastError: state.settings.last_error, sent24h: state.sent_24h, live: canSendInvites(),
    people: state.people.map(p => ({ profileId: p.profile_id, name: p.name, state: !p.email ? 'missing' : stopped.has(p.email) ? 'stopped' : 'ok' })),
    emails: plan.length, next: [...byKey.values()],
  }
}

export async function GET(req: NextRequest) {
  if (!await admin()) return refused()
  try {
    const state = (await readInviteState())!
    const eventId = req.nextUrl.searchParams.get('event')
    if (!eventId) return NextResponse.json(overview(state))
    // One event: does it send invites, and to how many
    const e = state.events.find(x => x.id === eventId)
    if (!e) return NextResponse.json({ past: true })
    const key = inviteKey(e, INVITE_TZ)
    const choice = state.choices[key] ?? null
    return NextResponse.json({
      key, repeats: key.startsWith('series:'), enabled: state.settings.enabled, sends: choice ?? state.settings.kinds.includes(e.kind),
      invited: state.invites.filter(i => i.invite_key === key && i.state === 'sent').length,
    })
  } catch (e) { return problem(e) }
}

export async function POST(req: NextRequest) {
  const me = await admin()
  if (!me) return refused()
  let body: { enabled?: unknown; kinds?: unknown; daysAhead?: unknown; key?: unknown; send?: unknown; test?: unknown }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  try {
    if (body.test) {
      const error = await sendTestInvite(me.email, me.name)
      return error ? NextResponse.json({ error }, { status: 502 }) : NextResponse.json({ ok: true, to: me.email })
    }
    const db = createServiceClient() as unknown as Table
    if (typeof body.key === 'string' && typeof body.send === 'boolean') {
      const { error } = await db.from('calendar_invite_choices').upsert({ invite_key: body.key.slice(0, 1200), send: body.send, set_by: me.id, set_at: new Date().toISOString() }, { onConflict: 'invite_key' })
      if (error) throw new Error(error.message)
    } else {
      const patch: Record<string, unknown> = {}
      if (typeof body.enabled === 'boolean') patch.enabled = body.enabled
      if (Array.isArray(body.kinds)) patch.kinds = EVENT_KINDS.filter(k => (body.kinds as EventKind[]).includes(k))
      if (Number.isInteger(body.daysAhead) && Number(body.daysAhead) >= 1 && Number(body.daysAhead) <= 60) patch.days_ahead = body.daysAhead
      if (!Object.keys(patch).length) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 })
      const { error } = await db.from('calendar_invite_settings').update({ ...patch, updated_by: me.id, updated_at: new Date().toISOString() }).eq('id', true)
      if (error) throw new Error(error.message)
    }
    after(() => runInvites({ max: 25 }))
    return NextResponse.json(overview((await readInviteState())!))
  } catch (e) { return problem(e) }
}
