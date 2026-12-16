import { NextResponse } from 'next/server'
import { MEDIA_BUCKET } from '@/modules/whatsapp/api'
import { whatsappAdmin } from '@/modules/whatsapp/gate'

/**
 * GET /api/admin/whatsapp/media/<message id>: the voice note, photo, video, sticker or file a WhatsApp message carried
 * (admins only), so Admin › WhatsApp can play or show it. The Lovable site copies each file into the private Storage
 * bucket `whatsapp-media` and records where in whatsapp_messages.media_storage_path; the portal only reads it from there.
 */

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await whatsappAdmin()
  if (gate instanceof NextResponse) return gate
  const { db } = gate

  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('No such message.', 404)

  // '*': media_storage_path may not exist yet
  const { data: row } = await db.from('whatsapp_messages').select('*').eq('id', id).maybeSingle()
  if (!row) return fail('No such message.', 404)
  const path: string | null = row.media_storage_path ?? null
  const noun = row.message_type === 'audio' || row.message_type === 'voice' ? 'Voice note' : 'File'
  if (!path) return fail(`${noun} not saved yet.`, 404)

  const { data: file, error } = await db.storage.from(MEDIA_BUCKET).download(path)
  if (error || !file) return fail(`${noun} not saved yet.`, 404)
  return new NextResponse(file, {
    headers: { 'Content-Type': row.media_mime_type || file.type || 'application/octet-stream', 'Cache-Control': 'private, max-age=86400' },
  })
}
