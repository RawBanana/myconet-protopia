import { GROWTH } from '@/modules/growth/config'
import { isRobot, perMinute, taggedUrl } from '@/modules/growth/lib'
import { follow } from '@/modules/growth/server'

const mayCount = perMinute(300)

/**
 * A tracked link, for anyone: on to its page with its tags, and one more on its count. Nothing about the person is kept, and
 * no cookie is set. A code nobody made goes to the website rather than to an error.
 */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const link = await follow((await params).code.toLowerCase(), req.method === 'GET' && !isRobot(req.headers.get('user-agent')) && mayCount())
  const to = link ? taggedUrl(link) : GROWTH?.site ?? new URL('/', req.url).toString()
  return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer-when-downgrade' } })
}
export const HEAD = GET
