import { NextRequest } from 'next/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { esc } from '@/core/lib/format'

/**
 * "Stop calendar invites", the link in every invite: works without signing in (guests have no account). Opening it only
 * asks, since mail scanners open links; the button does it. The id is the invite's own, unguessable, and says nothing
 * about whose it is.
 */
type Table = { from: (t: string) => any }
const db = () => createServiceClient() as unknown as Table
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const page = (title: string, body: string, status = 200) => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;background:#F3F1EC;color:#1D2420;font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}main{background:#fff;border-radius:18px;padding:28px;max-width:420px;margin:16px}h1{font-size:22px;margin:0 0 8px}button{font:inherit;font-weight:600;color:#fff;background:#2E6B45;border:0;border-radius:999px;padding:12px 24px;cursor:pointer}</style></head>
<body><main><h1>${esc(title)}</h1>${body}</main></body></html>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } })

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('i') ?? ''
  if (!UUID.test(id)) return page('That link isn’t complete', '<p>Open it from the invite again, or reply to that email.</p>', 400)
  return page('Stop calendar invites?', `<p>You won’t get any more event invites from ${esc(COMMUNITY_NAME)}. The ones in your calendar stay there, but they won’t follow changes any more.</p><form method="post" action="?i=${id}"><button type="submit">Stop invites</button></form>`)
}

export async function POST(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('i') ?? ''
  if (!UUID.test(id)) return page('That link isn’t complete', '<p>Open it from the invite again, or reply to that email.</p>', 400)
  const { data } = await db().from('calendar_invites').select('email').eq('id', id).maybeSingle()
  if (!data) return page('That link has run out', '<p>Reply to the invite’s email and the team will stop them for you.</p>', 404)
  const { error } = await db().from('calendar_invite_optouts').upsert({ email: data.email }, { onConflict: 'email' })
  if (error) return page('That didn’t work', '<p>Try again in a minute, or reply to the invite’s email.</p>', 500)
  return page('No more calendar invites', '<p>Changed your mind? Reply to any invite and the team will turn them on again.</p>')
}
