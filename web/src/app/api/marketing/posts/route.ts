import { NextResponse, type NextRequest } from 'next/server'
import { fromWall } from '@/modules/m14-events/lib/calendar'
import { cancel, channels, check, postizOn, Said, schedule, schedulePlanned, whoAsks } from '@/modules/marketing/postiz-server'

const noStore = { 'Cache-Control': 'no-store' }
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore })

async function run(may: 'in' | 'team', act: (id: string) => Promise<unknown>) {
  if (!postizOn()) return fail('Postiz isn’t connected to the portal yet.', 404)
  const who = await whoAsks()
  if (!who) return fail('Sign in first.', 401)
  if (may === 'team' && !who.team) return fail('Admins and circle leads do this.', 403)
  try {
    return NextResponse.json(await act(who.id) ?? { ok: true }, { headers: noStore })
  } catch (e) {
    if (e instanceof Said) return fail(e.message, 400)
    console.error('marketing posts', e instanceof Error ? e.message : e)
    return fail('Postiz didn’t answer. Try again.', 502)
  }
}

/** GET: the community's channels in Postiz, for the team */
export const GET = () => run('team', channels)

/**
 * POST { action: 'schedule', asset, channel, at: "2027-01-06T08:00" (the community's clock), story?, ai? } | { action: 'cancel', id }
 * | { action: 'plan', id } (a post of the posting plan, to all its places)
 * for the team; { action: 'check' } asks Postiz what became of what waits, for anyone in the community.
 */
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null) as Record<string, unknown> | null
  const text = (k: string) => (typeof b?.[k] === 'string' ? b[k] as string : '')
  if (b?.action === 'check') return run('in', check)
  if (b?.action === 'cancel') return run('team', () => cancel(text('id')))
  if (b?.action === 'plan') return run('team', by => schedulePlanned(by, text('id')))
  if (b?.action === 'schedule') return run('team', by => {
    const at = fromWall(text('at'))
    if (Number.isNaN(at.getTime())) throw new Said('Choose a day and a time.')
    return schedule(by, text('asset'), text('channel'), at, { story: b.story === true, ai: b.ai === true })
  })
  return fail('Unknown action.', 400)
}
