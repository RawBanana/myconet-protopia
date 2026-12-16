import { NextRequest, NextResponse } from 'next/server'
import { laundryApi, noStore } from '@/modules/laundry/gate'
import { readSettings, saveSettings } from '@/modules/laundry/store'
import { phoneDigits } from '@/modules/laundry/parse'

/** PUT /api/admin/laundry/settings: price per kilo, currency, the laundry person's numbers, payment link, template, WhatsApp on/off (admins) */
export async function PUT(req: NextRequest) {
  const who = await laundryApi({ admin: true })
  if (who instanceof NextResponse) return who
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  const price = Number(b.price_per_kg)
  if (!(price >= 0) || price > 10000) return NextResponse.json({ error: 'The price per kilo should be a number.' }, { status: 400 })
  const currency = String(b.currency ?? 'USD').trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) return NextResponse.json({ error: 'The currency is a three-letter code, like USD or CRC.' }, { status: 400 })
  const phones = (Array.isArray(b.staff_phones) ? b.staff_phones : String(b.staff_phones ?? '').split(/[,\n]/)).map(p => phoneDigits(String(p))).filter(Boolean)
  if (phones.some(p => p.length < 6 || p.length > 20)) return NextResponse.json({ error: 'Write each laundry number with its country code, e.g. 50688887777.' }, { status: 400 })
  const link = String(b.payment_link ?? '').trim()
  if (link && !/^https:\/\/\S+$/.test(link)) return NextResponse.json({ error: 'The payment link should start with https://' }, { status: 400 })
  try {
    const current = await readSettings(who.db)
    const next = {
      price_per_kg: Math.round(price * 100) / 100,
      currency,
      staff_phones: [...new Set(phones)],
      payment_link: link,
      ready_template_name: String(b.ready_template_name ?? '').trim() || null,
      ready_template_language: String(b.ready_template_language ?? '').trim() || 'en',
      whatsapp_on: typeof b.whatsapp_on === 'boolean' ? b.whatsapp_on : current.whatsapp_on,
    }
    await saveSettings(who.db, next, who.id)
    return NextResponse.json({ settings: next }, { headers: noStore })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not save.' }, { status: 500 })
  }
}
