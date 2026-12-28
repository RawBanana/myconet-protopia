import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { moduleOn } from '@/core/lib/modules'
import { createServiceClient } from '@/core/lib/supabase/service'
import { answerMcp } from '@/modules/whatsapp/team/mcp'

/**
 * The central tools for Claude and other AI apps (MCP over HTTP). "Authorization: Bearer prot_…" is a key an admin made in
 * Admin › WhatsApp › Team; everything runs with that person's rights (public.hub_call), and stops when the key is
 * stopped or they are no longer an admin.
 */
const noStore = { 'Cache-Control': 'no-store' }
const MAX_BODY = 200_000

export async function POST(req: NextRequest) {
  if (!moduleOn('whatsapp')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // AI apps call from their servers. A web page elsewhere has no business here, with or without a key
  const origin = req.headers.get('origin')
  if (origin && origin !== req.nextUrl.origin && !/^https:\/\/(claude\.ai|claude\.com|chatgpt\.com)$/.test(origin)) return NextResponse.json({ error: 'Not allowed from this page' }, { status: 403, headers: noStore })

  const key = /^Bearer\s+(prot_[0-9a-f]{64})$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  const refused = () => NextResponse.json({ error: 'Add the key from Admin › WhatsApp › Team as the header "Authorization: Bearer <key>".' }, { status: 401, headers: { ...noStore, 'WWW-Authenticate': 'Bearer' } })
  if (!key) return refused()
  const db = createServiceClient() as unknown as SupabaseClient
  const { data: user, error } = await db.rpc('hub_key_user', { p_key: key })
  if (error) { console.error('MCP key not checked', error.message); return NextResponse.json({ error: 'Not available right now' }, { status: 503, headers: noStore }) }
  if (typeof user !== 'string') return refused()

  const raw = await req.text()
  if (raw.length > MAX_BODY) return NextResponse.json({ error: 'Too large' }, { status: 413, headers: noStore })
  let body: unknown
  try { body = JSON.parse(raw) } catch { return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON' } }, { status: 400, headers: noStore }) }
  const out = await answerMcp(body, req.headers.get('mcp-protocol-version'), async (tool, args) => {
    const r = await db.rpc('hub_call', { p_user: user, p_surface: 'mcp', p_tool: tool, p_args: args })
    if (r.error) throw new Error(r.error.message)
    return (r.data ?? {}) as Record<string, unknown>
  })
  return out.body ? NextResponse.json(out.body, { status: out.status, headers: noStore }) : new NextResponse(null, { status: out.status, headers: noStore })
}

/** No stream to listen to */
export const GET = () => new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
