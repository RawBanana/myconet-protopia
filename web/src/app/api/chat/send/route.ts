import { after, NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import { chatError, service, tellDevices } from '@/modules/chat/server'
import { audioType, cleanJpeg, MAX_BYTES } from '@/modules/chat/files'

type Asked = { topic?: string; body?: string; ref?: string; reply?: number | null; mentions?: string[]; gif?: unknown; secs?: number; wave?: string }
const say = (error: string, status = 400) => NextResponse.json({ error }, { status })

/**
 * Posts a message as the person signed in (the database checks the topic is theirs), then tells phones once it's saved. With
 * a photo or a voice note it comes as a form: `message` (the same JSON) and `file`.
 */
export async function POST(req: NextRequest) {
  if (!moduleOn('chat')) return say('Not found', 404)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return say('Sign in first.', 401)
  let b: Asked | null = null, file: File | null = null
  try {
    if (req.headers.get('content-type')?.startsWith('multipart/form-data')) {
      if (Number(req.headers.get('content-length')) > MAX_BYTES + 100_000) return say('That’s too big to send here.', 413)
      const form = await req.formData(), f = form.get('file')
      b = JSON.parse(String(form.get('message'))) as Asked
      if (!(f instanceof File)) return say('That file didn’t arrive. Send it again.')
      file = f
    } else b = await req.json() as Asked
  } catch { b = null }
  if (!b?.topic || !b.ref || typeof b.body !== 'string') return say('Write something first.')
  const db = supabase as unknown as SupabaseClient
  let saved: string | null = null
  if (file) {
    const got = await keep(db, b, file)
    if (got instanceof NextResponse) return got
    if ('message' in got) return NextResponse.json({ message: got.message }, { headers: { 'Cache-Control': 'no-store' } })
    saved = got.id
  }
  const { data, error } = await db.rpc('chat_post', {
    p_topic: b.topic, p_body: b.body, p_ref: b.ref, p_reply: b.reply ?? null, p_mentions: Array.isArray(b.mentions) ? b.mentions : [],
    // Left out without one, so a plain message also goes through before the database knows GIFs and files
    ...(b.gif && typeof b.gif === 'object' && !saved ? { p_gif: b.gif } : {}),
    ...(saved ? { p_file: saved } : {}),
  })
  // A file without its message is deleted within an hour or two (chat_files_sweep)
  if (error) return say(chatError(error), error.code === '42501' ? 403 : 400)
  after(async () => {
    try { await tellDevices((data as { id: number }).id) } catch (e) { console.error('[chat] notifications:', e instanceof Error ? e.message : e) }
  })
  return NextResponse.json({ message: data }, { headers: { 'Cache-Control': 'no-store' } })
}

/** Checks what the file really is, asks the database for its place, and stores it there */
async function keep(db: SupabaseClient, b: Asked, file: File): Promise<NextResponse | { id: string } | { message: unknown }> {
  if (!file.size || file.size > MAX_BYTES) return say('That’s too big to send here.', 413)
  const raw = new Uint8Array(await file.arrayBuffer())
  const photo = cleanJpeg(raw), sound = photo ? null : audioType(raw)
  if (!photo && !sound) return say('Only photos and voice notes can be sent here.')
  const bytes = photo?.bytes ?? raw, type = photo ? 'image/jpeg' : sound!
  const { data, error } = await db.rpc('chat_file_start', {
    p_topic: b.topic, p_ref: b.ref, p_type: type, p_bytes: bytes.length,
    ...(photo ? { p_w: photo.w, p_h: photo.h } : { p_secs: Math.round(Number(b.secs) || 0), p_wave: String(b.wave ?? '') }),
  })
  if (error) return say(chatError(error), error.code === '42501' ? 403 : 400)
  const place = data as { id: string; path: string } | { message: unknown }
  // An earlier try did arrive
  if ('message' in place) return place
  const { error: e } = await service().storage.from('chat').upload(place.path, bytes, { contentType: type, cacheControl: '60' })
  if (e) { console.error('[chat] file:', e.message); return say('The file couldn’t be saved. Try again.', 502) }
  return { id: place.id }
}
