// StockPilot – WhatsApp cost for the Usage & balance page.
// Reads Meta's pricing analytics (approximate charges) with the WA_TOKEN secret. Admin only.
// Meta has no API for the prepaid balance, so the app works it out: money added − cost since.
//
// Deploy: npx supabase functions deploy wa-usage --project-ref xzbwpdlvxaipazmnhuyn --use-api
import { createClient } from 'npm:@supabase/supabase-js@2'

const GRAPH = 'https://graph.facebook.com/v25.0'
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

type Point = { start: number; end: number; volume?: number; cost?: number }

async function cost(token: string, waba: string, start: number, end: number) {
  const fields = `pricing_analytics.start(${start}).end(${end}).granularity(DAILY)`
  const res = await fetch(`${GRAPH}/${waba}?fields=${encodeURIComponent(fields)}`, { headers: { Authorization: `Bearer ${token}` } })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j?.error?.message || `Meta error ${res.status}`)
  const points: Point[] = (j?.pricing_analytics?.data ?? []).flatMap((d: { data_points?: Point[] }) => d.data_points ?? [])
  let c = 0, v = 0, hasCost = false
  for (const p of points) {
    v += Number(p.volume ?? 0)
    if (p.cost !== undefined && p.cost !== null) { hasCost = true; c += Number(p.cost) }
  }
  return { cost: hasCost ? Math.round(c * 100) / 100 : null, volume: v }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const token = Deno.env.get('WA_TOKEN')
  const waba = Deno.env.get('WA_WABA_ID') || '1159687140130969'
  if (!token) return json({ error: 'WhatsApp is not set up yet (WA_TOKEN missing in Supabase secrets).' }, 500)

  const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: admin, error } = await asUser.rpc('is_admin')
  if (error || admin !== true) return json({ error: 'Not allowed' }, 403)

  let body: { since?: number; month_start?: number } = {}
  try { body = await req.json() } catch { /* defaults */ }
  const now = Math.floor(Date.now() / 1000)
  const yearAgo = now - 364 * 86400 // Meta looks back at most 1 year
  const monthStart = Math.max(Number(body.month_start) || now - 30 * 86400, yearAgo)
  const since = body.since ? Math.max(Number(body.since), yearAgo) : null

  try {
    const [month, sinceRes, info] = await Promise.all([
      cost(token, waba, monthStart, now),
      since ? cost(token, waba, since, now) : Promise.resolve(null),
      fetch(`${GRAPH}/${waba}?fields=currency,name`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()).catch(() => ({})),
    ])
    return json({ currency: info?.currency ?? 'INR', month, since: sinceRes })
  } catch (e) {
    return json({ error: (e as Error).message }, 502)
  }
})
