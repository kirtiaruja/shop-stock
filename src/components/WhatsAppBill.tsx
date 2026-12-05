import { useEffect, useState } from 'react'
import { CheckCheck, Check, MessageCircle, X } from 'lucide-react'
import { supabase, errMsg } from '../lib/supabase'
import { billPdfBase64 } from '../lib/billPdf'
import { dateTime } from '../lib/format'
import type { SaleDetail } from './Receipt'
import { Button, Field, Input, Modal, useToast } from './ui'

interface Sent {
  id: number
  phone: string
  status: string
  error: string | null
  created_at: string
}

/** 10-digit Indian mobile (or a number with country code). */
const validPhone = (v: string) => {
  let d = v.replace(/\D/g, '')
  if (d.startsWith('0')) d = d.slice(1)
  return d.length === 10 || (d.length >= 11 && d.length <= 15)
}

export function WaStatus({ status, error }: { status: string; error?: string | null }) {
  if (status === 'read') return <span className="inline-flex items-center gap-1 text-sky-600"><CheckCheck className="h-4 w-4" /> Read</span>
  if (status === 'delivered') return <span className="inline-flex items-center gap-1 text-slate-600"><CheckCheck className="h-4 w-4" /> Delivered</span>
  if (status === 'failed') return <span className="inline-flex items-center gap-1 text-red-600" title={error ?? ''}><X className="h-4 w-4" /> Failed</span>
  return <span className="inline-flex items-center gap-1 text-slate-500"><Check className="h-4 w-4" /> Sent</span>
}

/** "WhatsApp" button on a sale bill: sends the bill as a PDF to the customer's number. */
export default function WhatsAppBill({ sale }: { sale: SaleDetail }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [phone, setPhone] = useState('')
  const [saved, setSaved] = useState<string | null>(null)
  const [sent, setSent] = useState<Sent[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    supabase
      .from('whatsapp_messages')
      .select('id, phone, status, error, created_at')
      .eq('sale_id', sale.id)
      .order('id', { ascending: false })
      .then(({ data }) => setSent((data ?? []) as Sent[]))
    if (sale.customer_id)
      supabase
        .from('customers')
        .select('contact')
        .eq('id', sale.customer_id)
        .maybeSingle()
        .then(({ data }) => {
          const c = (data?.contact as string | null) ?? null
          setSaved(c)
          setPhone((p) => p || c || '')
        })
  }, [open, sale.id, sale.customer_id])

  const send = async () => {
    setBusy(true)
    try {
      const pdf = await billPdfBase64()
      const { data, error } = await supabase.functions.invoke('whatsapp-send', {
        body: { sale_id: sale.id, phone, pdf, filename: `Bill-${sale.id}.pdf` },
      })
      if (error) {
        // the function's own message ("Enter a valid mobile number", Meta's reason…)
        let msg = errMsg(error)
        try {
          const ctx = (error as { context?: Response }).context
          const j = ctx ? await ctx.json() : null
          if (j?.error) msg = j.error
        } catch {
          /* keep generic message */
        }
        throw new Error(msg)
      }
      // remember the number on the customer for next time
      if (sale.customer_id && !saved) await supabase.from('customers').update({ contact: phone.trim() }).eq('id', sale.customer_id)
      toast(`Bill #${sale.id} sent on WhatsApp to ${(data as { to?: string })?.to ?? phone}`)
      setOpen(false)
    } catch (e) {
      toast(errMsg(e), false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="secondary" className="flex-1" onClick={() => setOpen(true)}>
        <MessageCircle className="h-4 w-4 text-green-600" /> WhatsApp
      </Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} title={`Send bill #${sale.id} on WhatsApp`}>
        <div className="space-y-4">
          <Field label="Customer's WhatsApp number" hint={sale.customer_name ? `Bill to: ${sale.customer_name}` : undefined}>
            <Input
              type="tel"
              inputMode="tel"
              autoFocus
              value={phone}
              placeholder="10-digit mobile"
              onChange={(e) => setPhone(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && validPhone(phone) && !busy && send()}
            />
          </Field>
          <p className="text-xs text-slate-500">The bill goes as a PDF from the shop's WhatsApp bill number, with the customer's name, bill number and amount.</p>
          {sent.length > 0 && (
            <div className="rounded-lg border border-slate-200 text-sm">
              <div className="border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-500">Sent before</div>
              <ul className="divide-y divide-slate-100">
                {sent.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-3 py-1.5">
                    <span className="font-mono text-xs">+{s.phone}</span>
                    <span className="text-xs text-slate-400">{dateTime(s.created_at)}</span>
                    <span className="ml-auto text-xs"><WaStatus status={s.status} error={s.error} /></span>
                  </li>
                ))}
              </ul>
              {sent.some((s) => s.status === 'failed') && (
                <p className="border-t border-slate-100 px-3 py-1.5 text-xs text-red-600">{sent.find((s) => s.status === 'failed')?.error}</p>
              )}
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button className="flex-1" onClick={send} loading={busy} disabled={!validPhone(phone)}>
              <MessageCircle className="h-4 w-4" /> Send bill
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
