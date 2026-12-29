import { NextRequest, NextResponse } from 'next/server'
import { teamUser } from '@/modules/year/gate'
import { aiReady, hearPiece, readPicture } from '@/modules/brain/ai'

// Turns one piece of a voice note (WAV) or one picture (JPEG) into text for "Tell it something". Nothing is kept here:
// the person sees the text first, and only what they then tell is saved.
const MAX = 5_000_000

export async function POST(req: NextRequest) {
  const who = await teamUser()
  if (who === 'signed-out') return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  if (who === 'not-team') return NextResponse.json({ error: 'Only the team can tell the brain things.' }, { status: 403 })
  if (!aiReady()) return NextResponse.json({ error: 'Voice notes and pictures can’t be read here yet. Type it instead.' }, { status: 503 })
  const type = req.headers.get('content-type')
  if (type !== 'audio/wav' && type !== 'image/jpeg') return NextResponse.json({ error: 'Send a WAV or a JPEG.' }, { status: 400 })
  if (Number(req.headers.get('content-length')) > MAX) return NextResponse.json({ error: 'That’s too big.' }, { status: 413 })
  const body = await req.arrayBuffer()
  if (!body.byteLength || body.byteLength > MAX) return NextResponse.json({ error: 'That’s too big.' }, { status: 413 })
  try {
    return NextResponse.json({ text: await (type === 'audio/wav' ? hearPiece(body) : readPicture(body)) })
  } catch (e) {
    console.error('[brain] not read:', (e as Error).message)
    return NextResponse.json({ error: 'It couldn’t be read just now. Try again.' }, { status: 502 })
  }
}
