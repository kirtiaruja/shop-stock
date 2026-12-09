// StockPilot – WhatsApp webhook: delivery status of sent bills + messages customers send to the bill number.
// Deploy with "Verify JWT" OFF (Meta calls it, not a signed-in user).
//
// Secrets:
//   WA_VERIFY_TOKEN  any long random text; the same text goes into Meta → Webhooks → Verify token
//   WA_APP_SECRET    Meta app → App settings → Basic → App secret (checks that calls really come from Meta)
import { createClient } from 'npm:@supabase/supabase-js@2'

const enc = new TextEncoder()

async function validSignature(raw: string, header: string | null, secret: string): Promise<boolean> {
  if (!header?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(raw)))
  const hex = Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('')
  const given = header.slice(7)
  if (given.length !== hex.length) return false
  let diff = 0
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i)
  return diff === 0
}

const ORDER: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 }

// deno-lint-ignore no-explicit-any
function messageText(m: any): string | null {
  switch (m.type) {
    case 'text': return m.text?.body ?? null
    case 'button': return m.button?.text ?? null
    case 'interactive': return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null
    case 'image': case 'video': case 'document': return m[m.type]?.caption ?? `(${m.type})`
    case 'audio': return '(voice message)'
    case 'location': return '(location)'
    case 'sticker': return '(sticker)'
    default: return `(${m.type})`
  }
}

Deno.serve(async (req) => {
  const u = new URL(req.url)

  // Meta checks the address once when you save it
  if (req.method === 'GET') {
    const ok = u.searchParams.get('hub.mode') === 'subscribe' &&
      u.searchParams.get('hub.verify_token') === Deno.env.get('WA_VERIFY_TOKEN')
    return ok ? new Response(u.searchParams.get('hub.challenge') ?? '', { status: 200 }) : new Response('Forbidden', { status: 403 })
  }
  if (req.method !== 'POST') return new Response('POST only', { status: 405 })

  const raw = await req.text()
  const secret = Deno.env.get('WA_APP_SECRET')
  if (!secret || !(await validSignature(raw, req.headers.get('x-hub-signature-256'), secret))) {
    return new Response('Bad signature', { status: 401 })
  }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  // deno-lint-ignore no-explicit-any
  let payload: any
  try {
    payload = JSON.parse(raw)
  } catch {
    return new Response('ok')
  }

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value ?? {}
      // delivery status of bills we sent
      for (const s of v.statuses ?? []) {
        if (!s.id || !ORDER[s.status]) continue
        const { data: row } = await db.from('whatsapp_messages').select('status').eq('wa_id', s.id).maybeSingle()
        if (!row) continue
        // never go backwards (a late "delivered" must not overwrite "read")
        if (s.status !== 'failed' && (ORDER[row.status] ?? 0) >= ORDER[s.status]) continue
        await db.from('whatsapp_messages').update({
          status: s.status,
          error: s.status === 'failed'
            ? s.errors?.[0]?.code === 131042
              ? 'WhatsApp balance is low or payment failed — add money in Meta Billing (StockPilot → Usage & balance).'
              : s.errors?.[0]?.error_data?.details || s.errors?.[0]?.title || 'Failed'
            : null,
          updated_at: new Date().toISOString(),
        }).eq('wa_id', s.id)
      }
      // what customers wrote to the bill number
      const names: Record<string, string> = {}
      for (const c of v.contacts ?? []) if (c.wa_id) names[c.wa_id] = c.profile?.name ?? null
      for (const m of v.messages ?? []) {
        await db.from('whatsapp_inbox').upsert({
          wa_id: m.id,
          phone: m.from,
          name: names[m.from] ?? null,
          kind: m.type ?? 'text',
          body: messageText(m),
          received_at: m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : new Date().toISOString(),
        }, { onConflict: 'wa_id', ignoreDuplicates: true })
      }
    }
  }
  return new Response('ok')
})
