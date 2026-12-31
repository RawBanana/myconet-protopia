import type { NextRequest } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import { service } from '@/modules/chat/server'
import { range } from '@/modules/chat/files'

const no = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })

/**
 * A message's photo or voice note, for who may read that message. The database is asked every time (chat_file_open), also
 * when the browser still has the file: it then hears "unchanged" instead of getting it again. The bucket is private, and
 * the address of a file in it never leaves the server.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!moduleOn('chat') || !/^\d{1,15}$/.test(id)) return no()
  const { data } = await (await createClient() as unknown as SupabaseClient).rpc('chat_file_open', { p_id: Number(id) })
  const f = data as { path: string; type: string } | null
  if (!f) return no()
  const headers = new Headers({ 'Cache-Control': 'private, no-cache', ETag: `"${id}"`, Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' })
  if (req.headers.get('if-none-match')?.includes(`"${id}"`)) return new Response(null, { status: 304, headers })
  const { data: signed } = await service().storage.from('chat').createSignedUrl(f.path, 60)
  if (!signed) return no()
  const part = range(req.headers.get('range'))
  const file = await fetch(signed.signedUrl, { headers: part ? { Range: part } : {}, cache: 'no-store' })
  if (!file.ok || !file.body) return no()
  headers.set('Content-Type', f.type)
  for (const h of ['content-length', 'content-range']) { const v = file.headers.get(h); if (v) headers.set(h, v) }
  return new Response(file.body, { status: file.status, headers })
}
