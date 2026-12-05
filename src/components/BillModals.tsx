/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Download, Pencil, Printer, Trash2 } from 'lucide-react'
import { editPurchase, editSale } from '../lib/editBill'
import { supabase, errMsg } from '../lib/supabase'
import { usePermissions } from '../lib/auth'
import { money, qty, dateTime } from '../lib/format'
import Receipt, { printReceipt, type SaleDetail } from './Receipt'
import BillPayments from './BillPayments'
import WhatsAppBill from './WhatsAppBill'
import { billPdfBase64 } from '../lib/billPdf'
import { Button, Modal, Spinner, useToast } from './ui'

export interface PurchaseItem {
  id: number
  product_id?: number | null
  product_name: string
  item_code: string | null
  qty: number
  cost: number
  line_total: number
  discount_type?: string
  discount?: number
  discount_amount?: number
  taxable?: number | null
  tax_rate?: number
  tax_amount?: number
}
export interface PurchaseRow {
  id: number
  supplier_id?: number | null
  supplier: string | null
  invoice_no: string | null
  total: number
  subtotal?: number
  discount_total?: number
  tax_total?: number
  tax_inclusive?: boolean
  items_total?: number | null
  bill_discount?: number
  bill_discount_type?: string
  bill_discount_amount?: number
  bill_tax_rate?: number
  bill_tax_amount?: number
  bill_date?: string | null
  paid_amount: number
  due_amount: number
  payment_mode: string
  note: string | null
  created_by_name: string | null
  created_at: string
  edited_at?: string | null
  is_opening?: boolean
  edited_by_name?: string | null
  purchase_items?: PurchaseItem[]
}


/** Load one bill (and again after `tick` changes). */
function useBill<T>(table: 'sales' | 'purchases', items: string, id: number | null, tick: number) {
  const toast = useToast()
  const [row, setRow] = useState<T | null>(null)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRow(null)
    if (id == null) return
    supabase
      .from(table)
      .select(`*, ${items}(*)`)
      .eq('id', id)
      .single()
      .then(({ data, error }) => {
        if (error) toast(error.message, false)
        else setRow(data as T)
      })
  }, [table, items, id, tick, toast])
  return row
}

interface BillModalProps {
  /** bill to show; null = closed */
  id: number | null
  onClose: () => void
  /** something on the bill changed (payment, delete) — reload lists */
  onChanged?: () => void
}

/** A sale bill in a window over the current page: receipt, payments, print, edit, delete. */
export function SaleBillModal({ id, onClose, onChanged }: BillModalProps) {
  const { isAdmin, isManager } = usePermissions()
  const toast = useToast()
  const nav = useNavigate()
  const [tick, setTick] = useState(0)
  const [pdfBusy, setPdfBusy] = useState(false)
  const detail = useBill<SaleDetail>('sales', 'sale_items', id, tick)

  const remove = async () => {
    if (!detail) return
    if (!confirm(`Delete bill #${detail.id}? The items will be added back to stock.`)) return
    const { error } = await supabase.rpc('delete_sale', { p_id: detail.id })
    if (error) return toast(errMsg(error), false)
    toast(`Bill #${detail.id} deleted`)
    onChanged?.()
    onClose()
  }

  return (
    <Modal open={id != null} onClose={onClose} title={detail ? `Bill #${detail.id}` : 'Bill'} wide>
      {!detail ? (
        <Spinner />
      ) : (
        <div className="space-y-4">
          <Receipt sale={detail} />
          {detail.note && <p className="text-sm text-slate-600 print:hidden">Note: {detail.note}</p>}
          {detail.edited_at && (
            <p className="text-xs text-slate-500 print:hidden">
              Edited {dateTime(detail.edited_at)}
              {detail.edited_by_name ? ` by ${detail.edited_by_name}` : ''}
            </p>
          )}
          <BillPayments
            kind="sale"
            billId={detail.id}
            total={detail.total}
            paid={detail.paid_amount}
            party={detail.customer_name}
            onChanged={() => {
              setTick((t) => t + 1)
              onChanged?.()
            }}
          />
          <div className="flex gap-2 print:hidden">
            {isAdmin && (
              <Button variant="danger" onClick={remove}>
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
            {isManager && !detail.is_opening && (
              <Button
                variant="secondary"
                className="flex-1"
                onClick={async () => {
                  const missing = await editSale(detail)
                  if (missing) toast('Some products on this bill were deleted — they are left out', false)
                  onClose()
                  nav('/sale/new')
                }}
              >
                <Pencil className="h-4 w-4" /> Edit
              </Button>
            )}
            <Button variant="secondary" className="flex-1" onClick={printReceipt}>
              <Printer className="h-4 w-4" /> Print
            </Button>
            <Button
              variant="secondary"
              title="Download PDF"
              aria-label="Download PDF"
              loading={pdfBusy}
              onClick={async () => {
                setPdfBusy(true)
                try {
                  const b64 = await billPdfBase64()
                  const a = document.createElement('a')
                  a.href = `data:application/pdf;base64,${b64}`
                  a.download = `Bill-${detail.id}.pdf`
                  a.click()
                } catch (e) {
                  toast(errMsg(e), false)
                } finally {
                  setPdfBusy(false)
                }
              }}
            >
              {!pdfBusy && <Download className="h-4 w-4" />}
              <span className="hidden sm:inline">PDF</span>
            </Button>
            {!detail.is_opening && <WhatsAppBill sale={detail} />}
            <Button className="flex-1" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

/** A purchase in a window over the current page: items, totals, payments, edit, delete. */
export function PurchaseBillModal({ id, onClose, onChanged }: BillModalProps) {
  const { isAdmin, isManager } = usePermissions()
  const toast = useToast()
  const nav = useNavigate()
  const [tick, setTick] = useState(0)
  const detail = useBill<PurchaseRow>('purchases', 'purchase_items', id, tick)

  const remove = async () => {
    if (!detail) return
    if (!confirm(`Delete purchase #${detail.id}? Its quantities will be taken back out of stock.`)) return
    const { error } = await supabase.rpc('delete_purchase', { p_id: detail.id })
    if (error) return toast(errMsg(error), false)
    toast('Purchase deleted')
    onChanged?.()
    onClose()
  }

  return (
    <Modal open={id != null} onClose={onClose} title={detail ? `Purchase #${detail.id}` : 'Purchase'} wide>
      {!detail ? (
        <Spinner />
      ) : (
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-2 text-slate-600">
            <div>Supplier: <b className="text-slate-800">{detail.supplier || '—'}</b></div>
            {detail.is_opening && (
              <div className="col-span-2 rounded-md bg-amber-50 px-2 py-1 text-amber-800">
                Opening balance carried over (no items). To change the amount, use Import opening balances on the Dues page.
              </div>
            )}
            <div>Invoice: <b className="text-slate-800">{detail.invoice_no || '—'}</b></div>
            <div>
              Bill date: {detail.bill_date ? new Date(`${detail.bill_date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : dateTime(detail.created_at)}
            </div>
            <div>By: {detail.created_by_name || '—'}</div>
            {detail.edited_at && (
              <div className="col-span-2 text-xs text-slate-500">
                Edited {dateTime(detail.edited_at)}
                {detail.edited_by_name ? ` by ${detail.edited_by_name}` : ''}
              </div>
            )}
          </div>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {(detail.purchase_items ?? []).map((it) => (
              <li key={it.id} className="flex justify-between gap-3 px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate">{it.product_name}</span>
                  <span className="text-xs text-slate-500">
                    {qty(it.qty)} × {money(it.cost)}
                    {Number(it.discount_amount) > 0 &&
                      ` · disc ${it.discount_type === '₹' ? money(it.discount) : `${Number(it.discount)}%`} (−${money(it.discount_amount)})`}
                    {Number(it.tax_rate) > 0 && ` · GST ${Number(it.tax_rate)}% ${money(it.tax_amount)}`}
                  </span>
                </span>
                <span className="font-medium">{money(it.line_total)}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between text-slate-600">
            <span>Items · Total qty</span>
            <span>
              {detail.purchase_items?.length ?? 0} · <b className="text-slate-900">{qty((detail.purchase_items ?? []).reduce((s, it) => s + Number(it.qty), 0))}</b>
            </span>
          </div>
          {(Number(detail.discount_total) > 0 || Number(detail.tax_total) > 0 || Number(detail.bill_discount_amount) > 0 || Number(detail.bill_tax_amount) > 0) && (
            <div className="space-y-0.5 text-slate-600">
              <div className="flex justify-between">
                <span>Items total</span>
                <span>{money(detail.subtotal)}</span>
              </div>
              {Number(detail.discount_total) > 0 && (
                <div className="flex justify-between">
                  <span>Item discounts</span>
                  <span>−{money(detail.discount_total)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Item GST{detail.tax_inclusive ? ' (included)' : ''}</span>
                <span>{money(detail.tax_total)}</span>
              </div>
              {Number(detail.bill_discount_amount) > 0 && (
                <div className="flex justify-between">
                  <span>
                    Bill discount{detail.bill_discount_type === '%' ? ` (${Number(detail.bill_discount)}%)` : ''}
                  </span>
                  <span>−{money(detail.bill_discount_amount)}</span>
                </div>
              )}
              {Number(detail.bill_tax_amount) > 0 && (
                <div className="flex justify-between">
                  <span>GST on bill ({Number(detail.bill_tax_rate)}%)</span>
                  <span>+{money(detail.bill_tax_amount)}</span>
                </div>
              )}
            </div>
          )}
          <div className="flex justify-between text-base font-bold">
            <span>Total</span>
            <span>{money(detail.total)}</span>
          </div>
          {detail.note && <p className="text-slate-600">Note: {detail.note}</p>}
          <BillPayments
            kind="purchase"
            billId={detail.id}
            total={detail.total}
            paid={detail.paid_amount}
            party={detail.supplier}
            onChanged={() => {
              setTick((t) => t + 1)
              onChanged?.()
            }}
          />
          <div className="flex gap-2">
            {isAdmin && (
              <Button variant="danger" onClick={remove}>
                <Trash2 className="h-4 w-4" /> Delete
              </Button>
            )}
            {isManager && !detail.is_opening && (
              <Button
                variant="secondary"
                className="flex-1"
                onClick={async () => {
                  const missing = await editPurchase(detail)
                  if (missing) toast('Some products on this purchase were deleted — they are left out', false)
                  onClose()
                  nav('/purchase/new')
                }}
              >
                <Pencil className="h-4 w-4" /> Edit
              </Button>
            )}
            <Button className="flex-1" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

// ---------- open a bill from anywhere, without leaving the page ----------

const OPEN_EVENT = 'stockpilot-open-bill'
/** Pages that show bills or dues listen for this to reload. */
export const BILLS_CHANGED = 'stockpilot-payment'

export function openBill(kind: 'sale' | 'purchase', id: number) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { kind, id } }))
}

/** Mounted once (in the layout): shows the bill windows that openBill() asks for. */
export function BillHost() {
  const [open, setOpen] = useState<{ kind: 'sale' | 'purchase'; id: number } | null>(null)
  useEffect(() => {
    const h = (e: Event) => setOpen((e as CustomEvent).detail)
    window.addEventListener(OPEN_EVENT, h)
    return () => window.removeEventListener(OPEN_EVENT, h)
  }, [])
  const close = () => setOpen(null)
  const changed = () => window.dispatchEvent(new Event(BILLS_CHANGED))
  return createPortal(
    <>
      <SaleBillModal id={open?.kind === 'sale' ? open.id : null} onClose={close} onChanged={changed} />
      <PurchaseBillModal id={open?.kind === 'purchase' ? open.id : null} onClose={close} onChanged={changed} />
    </>,
    document.body,
  )
}
