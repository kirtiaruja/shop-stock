import { useEffect, useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { supabase, errMsg } from '../lib/supabase'
import { dateTime } from '../lib/format'
import { openBill } from '../components/BillModals'
import { WaStatus } from '../components/WhatsAppBill'
import { Badge, Card, Empty, PageHeader, Spinner } from '../components/ui'

interface Reply {
  id: number
  phone: string
  name: string | null
  kind: string
  body: string | null
  received_at: string
  seen: boolean
}
interface Sent {
  id: number
  sale_id: number | null
  phone: string
  status: string
  error: string | null
  created_at: string
}

/** WhatsApp: what customers wrote back to the bill number, and every bill sent with its status. */
export default function WhatsApp() {
  const [tab, setTab] = useState<'replies' | 'sent'>('replies')
  const [replies, setReplies] = useState<Reply[] | null>(null)
  const [sent, setSent] = useState<Sent[] | null>(null)
  const [err, setErr] = useState('')

  const load = () =>
    Promise.all([
      supabase.from('whatsapp_inbox').select('*').order('received_at', { ascending: false }).limit(200),
      supabase.from('whatsapp_messages').select('id, sale_id, phone, status, error, created_at').order('id', { ascending: false }).limit(200),
    ]).then(([r, s]) => {
      if (r.error || s.error) return setErr(errMsg(r.error || s.error))
      setReplies(r.data as Reply[])
      setSent(s.data as Sent[])
      const unseen = (r.data as Reply[]).filter((x) => !x.seen).map((x) => x.id)
      if (unseen.length) supabase.rpc('whatsapp_inbox_seen', { p_ids: unseen }).then(() => {})
    })
  useEffect(() => {
    load()
    const t = setInterval(load, 30_000)
    return () => clearInterval(t)
  }, [])

  const newCount = (replies ?? []).filter((r) => !r.seen).length
  const tabCls = (on: boolean) => `rounded-md px-3 py-1.5 text-sm font-medium ${on ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`

  return (
    <div className="space-y-4">
      <PageHeader
        title="WhatsApp"
        subtitle="Bills sent from the shop's WhatsApp bill number, and messages customers send back to it."
      />
      <div className="flex gap-1">
        <button className={tabCls(tab === 'replies')} onClick={() => setTab('replies')}>
          Customer replies {newCount > 0 && <Badge tone="green">{newCount} new</Badge>}
        </button>
        <button className={tabCls(tab === 'sent')} onClick={() => setTab('sent')}>
          Sent bills
        </button>
      </div>
      <Card className="overflow-hidden">
        {err ? (
          <p className="p-4 text-sm text-red-600">{err.includes('whatsapp_') ? 'Run supabase/019_whatsapp.sql in Supabase first.' : err}</p>
        ) : replies === null || sent === null ? (
          <Spinner />
        ) : tab === 'replies' ? (
          replies.length === 0 ? (
            <Empty>No messages yet. When a customer replies to a bill, it shows here.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {replies.map((r) => (
                <li key={r.id} className={`flex gap-3 px-4 py-3 ${r.seen ? '' : 'bg-green-50/60'}`}>
                  <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                      <span className="font-medium text-slate-800">{r.name || 'Customer'}</span>
                      <a href={`tel:+${r.phone}`} className="font-mono text-xs text-indigo-600">+{r.phone}</a>
                      <span className="ml-auto text-xs text-slate-400">{dateTime(r.received_at)}</span>
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-slate-700">{r.body || `(${r.kind})`}</p>
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : sent.length === 0 ? (
          <Empty>No bills sent on WhatsApp yet. Open a bill and tap WhatsApp.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {sent.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                {s.sale_id ? (
                  <button className="font-medium text-indigo-600 hover:underline" onClick={() => openBill('sale', s.sale_id!)}>
                    Bill #{s.sale_id}
                  </button>
                ) : (
                  <span className="text-slate-400">Bill deleted</span>
                )}
                <span className="font-mono text-xs text-slate-600">+{s.phone}</span>
                <span className="text-xs text-slate-400">{dateTime(s.created_at)}</span>
                <span className="ml-auto text-xs"><WaStatus status={s.status} error={s.error} /></span>
                {s.status === 'failed' && s.error && <p className="w-full text-xs text-red-600">{s.error}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
