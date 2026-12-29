import { createServiceClient } from '@/core/lib/supabase/service'
import { endingOf, idFromPublic, MIME } from '@/modules/marketing/assets'

const gone = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })

/**
 * A marketing asset for anyone with its address, so a posting tool can fetch it: only while its public link is on, which
 * the team decides (the page says so). The bucket itself is private; turning the link off closes this within minutes.
 */
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const id = idFromPublic((await params).file)
  if (!id) return gone()
  const db = createServiceClient()
  const { data: a } = await db.from('marketing_assets').select('path').eq('id', id).eq('public_link', true).neq('status', 'draft').maybeSingle()
  if (!a) return gone()
  const { data: signed } = await db.storage.from('marketing').createSignedUrl(a.path, 60)
  if (!signed) return gone()
  // Passed on in pieces, never held in memory; a video player asks for a part of the file
  const range = req.headers.get('range')
  const file = await fetch(signed.signedUrl, { headers: range ? { Range: range } : {}, cache: 'no-store' })
  if (!file.ok || !file.body) return gone()
  const headers = new Headers({
    'Content-Type': MIME[endingOf(a.path)] ?? 'application/octet-stream',
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  })
  // An SVG can carry a script: it may not run on this site's address
  if (endingOf(a.path) === 'svg') headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox")
  for (const h of ['content-length', 'content-range']) { const v = file.headers.get(h); if (v) headers.set(h, v) }
  return new Response(file.body, { status: file.status, headers })
}
