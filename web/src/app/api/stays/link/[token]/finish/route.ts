import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { STAY_SETTINGS, STAYS_ON } from '@/modules/m20-stays/lib/config'
import { cleanPhone } from '@/modules/m20-stays/lib/input'
import { appUrl, sendStayMessage } from '@/modules/m20-stays/lib/mail'
import { toTeam } from '@/modules/m20-stays/lib/messages'
import { logStay, openByToken } from '@/modules/m20-stays/lib/server'
import type { StayAnswers } from '@/modules/m20-stays/lib/types'
import { loadAgreements, versionLabel } from '@/modules/m20-stays/lib/agreements'

/**
 * Finish booking, on the private link, after an admin said yes (the booker only):
 *   answers   their answers checked (and edited: about, what brings them, WhatsApp), and "Create your account?"
 *   stay      "Your stay" (room, dates, hours, money) is right, or "changes wanted" (the team is told; the hold stays)
 *   room      the room and dates are right, or "changes wanted" (older screens; kept for links already open)
 *   hours     the volunteer hours are right, or not quite (older screens)
 *   agree     one "I agree" to the values, the Community Agreements and the stay agreement, signed: their full name
 *             typed and their signature drawn (a PNG, into the private stay-signatures bucket: only admins and the
 *             hospitality lead see it). Both notes' versions (as the second brain has them now, lib/agreements.ts),
 *             the name, the signature and the time are kept
 *   posted    "Keep me posted", on or off (any time, also after the stay)
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!STAYS_ON) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { token } = await params
  const service = createServiceClient()
  const opened = await openByToken(service, token)
  if (!opened || !opened.person.is_booker) return NextResponse.json({ error: 'Only the person who booked can do this.' }, { status: 403 })
  const { stay, person } = opened
  const b = await req.json().catch(() => ({})) as { action?: string; ok?: boolean; note?: string; about?: string; whatBrings?: string; phone?: string; noWhatsapp?: boolean; wantAccount?: boolean; on?: boolean; name?: string; signature?: string }
  const now = new Date().toISOString()
  const answers: StayAnswers = { ...stay.answers, finish: { ...(stay.answers.finish ?? {}) } }
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) : ''
  const toStay = `${appUrl()}/admin/stays/${stay.id}`

  if (b.action === 'posted') {
    answers.keep_posted = !!b.on
    await service.from('stays').update({ answers }).eq('id', stay.id)
    return NextResponse.json({ ok: true })
  }
  // Approved, or brought in with the payment skipped (Booked before: a walk-in, cash, WhatsApp only; Roux, 21 Dec 2026)
  // and not signed yet: then only their answers and the agreements, never a payment
  const signingUp = !!stay.booked_before && !stay.agreed_at && ['fully_paid', 'arriving', 'on_site'].includes(stay.stage)
  if (stay.stage !== 'confirmed' && !signingUp) return NextResponse.json({ error: 'There is nothing to finish on this stay right now.' }, { status: 409 })

  switch (b.action) {
    case 'answers': {
      if (typeof b.about === 'string') answers.about = b.about.trim().slice(0, 1000)
      if (typeof b.whatBrings === 'string') answers.what_brings_you = b.whatBrings.trim().slice(0, 1000)
      answers.want_account = !!b.wantAccount
      if (typeof b.noWhatsapp === 'boolean') answers.no_whatsapp = b.noWhatsapp
      answers.finish!.answers_at = now
      if (typeof b.phone === 'string' && b.phone.trim()) {
        const phone = cleanPhone(b.phone)
        if (!phone) return NextResponse.json({ error: `Your ${b.noWhatsapp ? 'phone' : 'WhatsApp'} number needs its country code, like +506 8888 7777.` }, { status: 400 })
        await service.from('stay_contacts').upsert({ person_id: person.id, phone })
      }
      break
    }
    case 'stay': {
      if (b.ok) { answers.finish!.room_at = now; if (stay.hours_per_week) answers.finish!.hours_at = now; break }
      if (!note) return NextResponse.json({ error: 'Tell us in a line what you would like.' }, { status: 400 })
      await logStay(service, stay.id, 'changed', { body: `Wants changes to their stay: ${note}` })
      await sendStayMessage(service, stay.id, 'team', toTeam.wantsChanges(person.first_name, 'changes to their stay', toStay), 'team')
      return NextResponse.json({ ok: true, told: true })
    }
    case 'room':
    case 'hours': {
      if (b.ok) { answers.finish![b.action === 'room' ? 'room_at' : 'hours_at'] = now; break }
      if (!note) return NextResponse.json({ error: 'Tell us in a line what you would like.' }, { status: 400 })
      const what = b.action === 'room' ? 'a different room or dates' : 'different hours'
      await logStay(service, stay.id, 'changed', { body: `Wants ${what}: ${note}` })
      await sendStayMessage(service, stay.id, 'team', toTeam.wantsChanges(person.first_name, what, toStay), 'team')
      return NextResponse.json({ ok: true, told: true })
    }
    case 'agree': {
      if (stay.agreed_at) return NextResponse.json({ ok: true, already: true })
      const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ').slice(0, 200) : ''
      if (name.split(' ').length < 2) return NextResponse.json({ error: 'Type your first and last name to sign.' }, { status: 400 })
      const png = signaturePng(b.signature)
      if (!png) return NextResponse.json({ error: 'Sign in the box with your finger or mouse.' }, { status: 400 })
      const path = `${stay.id}/${crypto.randomUUID()}.png`
      const { error: upErr } = await service.storage.from('stay-signatures').upload(path, png, { contentType: 'image/png' })
      if (upErr) return NextResponse.json({ error: 'Could not keep your signature. Please try again.' }, { status: 500 })
      const docs = await loadAgreements()
      const version = versionLabel(docs)
      const what = docs.stay ? `the ${STAY_SETTINGS?.agreements.title ?? 'agreements'} and the stay agreement` : `the ${STAY_SETTINGS?.agreements.title ?? 'agreements'}`
      const { error } = await service.from('stays').update({ agreements_version: version, agreed_at: now, signed_name: name, signature_path: path, answers }).eq('id', stay.id)
      if (error) return NextResponse.json({ error: 'Could not save it. Please try again.' }, { status: 500 })
      await logStay(service, stay.id, 'agreed', { body: `Agreed to the values, ${what} (${version}), signed as ${name}` })
      return NextResponse.json({ ok: true })
    }
    default:
      return NextResponse.json({ error: 'Unknown step.' }, { status: 400 })
  }
  await service.from('stays').update({ answers }).eq('id', stay.id)
  return NextResponse.json({ ok: true })
}

/** A drawn signature as the box sends it (a PNG data URL), as bytes; null when it isn't one or is too big (256 KB) */
function signaturePng(v: unknown): Uint8Array | null {
  if (typeof v !== 'string') return null
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(v)
  if (!m || m[1].length > 350_000) return null
  let bytes: Uint8Array
  try { bytes = Uint8Array.from(atob(m[1]), c => c.charCodeAt(0)) } catch { return null }
  // The PNG signature: 89 50 4E 47
  if (bytes.length < 100 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return null
  return bytes.length <= 262_144 ? bytes : null
}
