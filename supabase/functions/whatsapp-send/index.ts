// StockPilot – send a sale bill (PDF) to the customer on WhatsApp.
// Called from the app with the signed-in user's token. The WhatsApp key stays here, on the server.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   WA_TOKEN          permanent access token of the "StockPilot" system user
//   WA_PHONE_ID       optional: phone number ID of the bill number (found automatically from WA_WABA_ID if not set)
//   WA_WABA_ID        optional: WhatsApp Business Account ID (default: Shreeram Dresses' account)
//   WA_TEMPLATE       template name (default: shop_bill)
//   WA_TEMPLATE_LANG  template language (default: en)
import { createClient } from 'npm:@supabase/supabase-js@2'

const GRAPH = 'https://graph.facebook.com/v25.0'
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/** Indian mobile → 91XXXXXXXXXX; anything else with a country code is kept. */
export function toWaNumber(raw: string): string | null {
  let d = (raw || '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  if (d.length === 10) d = '91' + d
  return d.length >= 11 && d.length <= 15 ? d : null
}

// the bill number's phone number ID: WA_PHONE_ID, or looked up once from the WhatsApp account
let cachedPhoneId: string | null = null
async function phoneIdFor(token: string): Promise<string | null> {
  const fixed = Deno.env.get('WA_PHONE_ID')
  if (fixed) return fixed
  if (cachedPhoneId) return cachedPhoneId
  const waba = Deno.env.get('WA_WABA_ID') || '1159687140130969'
  const res = await fetch(`${GRAPH}/${waba}/phone_numbers?fields=id,display_phone_number`, { headers: { Authorization: `Bearer ${token}` } })
  const j = await res.json().catch(() => ({}))
  const list: { id: string; display_phone_number: string }[] = j?.data ?? []
  const want = Deno.env.get('WA_BILL_NUMBER') || '8208371636'
  const hit = list.find((p) => p.display_phone_number.replace(/\D/g, '').endsWith(want)) ?? list[0]
  cachedPhoneId = hit?.id ?? null
  return cachedPhoneId
}

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64.replace(/^data:[^,]*,/, ''))
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const token = Deno.env.get('WA_TOKEN')
  const template = Deno.env.get('WA_TEMPLATE') || 'shop_bill'
  const lang = Deno.env.get('WA_TEMPLATE_LANG') || 'en'
  if (!token) return json({ error: 'WhatsApp is not set up yet (WA_TOKEN missing in Supabase secrets).' }, 500)

  // who is asking? must be signed-in staff
  const asUser = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: staff, error: staffErr } = await asUser.rpc('is_staff')
  if (staffErr || staff !== true) return json({ error: 'Not allowed' }, 403)
  const { data: who } = await asUser.auth.getUser()

  let body: { sale_id?: number; phone?: string; pdf?: string; filename?: string; auto?: boolean }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Bad request' }, 400)
  }
  const saleId = Number(body.sale_id)
  const to = toWaNumber(body.phone ?? '')
  if (!saleId) return json({ error: 'Bill number missing' }, 400)
  if (!to) return json({ error: 'Enter a valid mobile number (10 digits).' }, 400)
  if (!body.pdf) return json({ error: 'Bill PDF missing' }, 400)
  const phoneId = await phoneIdFor(token)
  if (!phoneId) return json({ error: 'Could not find the WhatsApp bill number. Check WA_TOKEN has access to the WhatsApp account.' }, 500)
  const pdf = b64ToBytes(body.pdf)
  if (pdf.length > 5_000_000) return json({ error: 'Bill PDF is too big' }, 400)

  // bill details come from the database, not from the app
  const db = createClient(url, service)
  const { data: sale, error: saleErr } = await db.from('sales').select('id, customer_name, total').eq('id', saleId).single()
  if (saleErr || !sale) return json({ error: 'Bill not found' }, 404)

  // automatic sending: never the same bill to the same number twice (a retry after a lost connection, two tabs…)
  if (body.auto) {
    const { data: already } = await db.from('whatsapp_messages').select('id').eq('sale_id', saleId).eq('phone', to)
      .neq('status', 'failed').limit(1)
    if (already?.length) return json({ ok: true, duplicate: true, to })
  }

  const log = async (row: Record<string, unknown>) => {
    await db.from('whatsapp_messages').insert({ sale_id: saleId, phone: to, sent_by: who?.user?.id ?? null, ...row })
  }

  // 1. upload the PDF to WhatsApp
  const form = new FormData()
  form.append('messaging_product', 'whatsapp')
  form.append('type', 'application/pdf')
  const filename = (body.filename || `Bill-${saleId}.pdf`).replace(/[^\w.\- ]/g, '')
  form.append('file', new Blob([pdf], { type: 'application/pdf' }), filename)
  const up = await fetch(`${GRAPH}/${phoneId}/media`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form })
  const upJson = await up.json().catch(() => ({}))
  if (!up.ok || !upJson.id) {
    const msg = upJson?.error?.message || `Upload failed (${up.status})`
    await log({ status: 'failed', error: msg })
    return json({ error: msg }, 502)
  }

  // 2. send the bill template: header = PDF, body = name, bill no, amount
  const amount = Number(sale.total).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const name = (sale.customer_name || '').trim() || 'Customer'
  const send = await fetch(`${GRAPH}/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: template,
        language: { code: lang },
        components: [
          { type: 'header', parameters: [{ type: 'document', document: { id: upJson.id, filename } }] },
          {
            type: 'body',
            parameters: [
              { type: 'text', text: name.slice(0, 60) },
              { type: 'text', text: String(saleId) },
              { type: 'text', text: amount },
            ],
          },
        ],
      },
    }),
  })
  const sendJson = await send.json().catch(() => ({}))
  const waId = sendJson?.messages?.[0]?.id
  if (!send.ok || !waId) {
    const msg = sendJson?.error?.code === 131042
      ? 'WhatsApp balance is low or payment failed — add money in Meta Billing (StockPilot → Usage & balance).'
      : sendJson?.error?.error_data?.details || sendJson?.error?.message || `Send failed (${send.status})`
    await log({ status: 'failed', error: msg })
    return json({ error: msg }, 502)
  }
  await log({ wa_id: waId, status: 'sent' })
  return json({ ok: true, wa_id: waId, to })
})
