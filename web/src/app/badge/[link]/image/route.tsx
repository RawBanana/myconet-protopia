import { ImageResponse } from 'next/og'
import { createClient } from '@/core/lib/supabase/server'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { badgeName, badgeSvg, darker } from '@/modules/m08-contributions/badge-art'
import { loadSharedBadge } from '@/modules/m08-contributions/badges'

/** A shared badge as a picture: 1200×630 for link previews, ?for=story 1080×1920 for Instagram and WhatsApp stories */
export async function GET(req: Request, { params }: { params: Promise<{ link: string }> }) {
  const b = await loadSharedBadge(await createClient(), (await params).link)
  if (!b) return new Response('Not found', { status: 404 })
  const story = new URL(req.url).searchParams.get('for') === 'story'
  const name = badgeName(b)
  const art = `data:image/svg+xml;base64,${btoa(badgeSvg(b.glyph, b.color))}`
  const big = story ? 700 : 400
  const size = (story ? 104 : 76) - Math.max(0, name.length - 22) * (story ? 1.4 : 1.1)
  return new ImageResponse(
    (
      <div style={{
        width: '100%', height: '100%', display: 'flex', flexDirection: story ? 'column' : 'row', alignItems: 'center', justifyContent: 'center',
        gap: story ? 90 : 64, padding: story ? '120px 90px' : '60px 72px', background: darker(b.color, 0.45), color: '#F3EAD7',
      }}>
        {/* eslint-disable-next-line jsx-a11y/alt-text */}
        <img src={art} width={big} height={big} />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: story ? 'center' : 'flex-start', textAlign: story ? 'center' : 'left', width: story ? 900 : 590 }}>
          <div style={{ fontSize: size, lineHeight: 1.08, letterSpacing: '-0.03em' }}>{name}</div>
          <div style={{ fontSize: story ? 48 : 34, marginTop: story ? 40 : 26, lineHeight: 1.3, opacity: 0.88 }}>{`${b.name} earned this at ${COMMUNITY_NAME}`}</div>
        </div>
      </div>
    ),
    // Short, so the picture goes soon after its person stops sharing
    { width: story ? 1080 : 1200, height: story ? 1920 : 630, headers: { 'Cache-Control': 'public, max-age=300' } },
  )
}
