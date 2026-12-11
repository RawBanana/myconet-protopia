import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sameSecret } from '@/core/lib/secret'
import { moduleOn } from '@/core/lib/modules'
import { createServiceClient } from '@/core/lib/supabase/service'
import { runRules } from '@/modules/whatsapp/runner'

/**
 * POST /api/whatsapp/rules/run: checks new WhatsApp messages against the automatic-reply rules and sends the replies
 * that are due (web/src/modules/whatsapp/runner.ts). The database calls it when a message arrives and every minute
 * while something waits (private.whatsapp_rules_poke(), pg_net, key WHATSAPP_RULES_KEY in Vault as
 * "whatsapp_rules_key" and as a Worker secret). Safe to call again: each message and each reply is claimed first.
 */
export async function POST(req: NextRequest) {
  const key = process.env.WHATSAPP_RULES_KEY
  if (!moduleOn('whatsapp') || !key || !sameSecret(req.headers.get('x-rules-key'), key)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  try {
    const result = await runRules(createServiceClient() as unknown as SupabaseClient)
    if (result.sent || result.laundry || result.failed || result.errors.length) console.log('[whatsapp rules]', JSON.stringify(result))
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not run the rules.' }, { status: 500 })
  }
}
