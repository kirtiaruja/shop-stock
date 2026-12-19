import { productsChanged } from '../components/ProductHost'
import { useState } from 'react'
import { MessageCircle, Printer, RotateCcw, TrendingUp } from 'lucide-react'
import { supabase, errMsg, type CatalogItem, type Customer } from '../lib/supabase'
import { useCatalog } from '../lib/catalog'
import { closeSlot, finishSlot, useDraft, useSlots, type EditInfo } from '../lib/draft'
import BillTabs from '../components/BillTabs'
import { usePermissions } from '../lib/auth'
import { money, qty, round2 } from '../lib/format'
import ScanBox from '../components/ScanBox'
import LineList, { linesTotal, type Line } from '../components/LineList'
import DiscountBox from '../components/DiscountBox'
import BillProfit from '../components/BillProfit'
import { discountAmount, noDiscount, type DiscValue } from '../lib/discount'
import CustomerPicker from '../components/CustomerPicker'
import PaymentBlock, { initialPay, paidAmount, type PayState } from '../components/PaymentBlock'
import Receipt, { printReceipt, type SaleDetail } from '../components/Receipt'
import { Button, Card, Field, Input, Modal, PageHeader, Spinner, useToast } from '../components/ui'
import { autoSendDefault, enqueueBill, setAutoSendDefault, validPhone } from '../lib/waQueue'

/** Selling price after the product's default discount (from your Excel). */
function defaultPrice(p: CatalogItem) {
  const price = Number(p.sale_price) || 0
  const d = Number(p.sale_discount) || 0
  if (!d) return price
  return round2(p.discount_type?.includes('%') ? price - (price * d) / 100 : price - d)
}

export default function NewSale() {
  const { active, rev } = useSlots('sale')
  return <SaleBill key={`${active}:${rev}`} slot={active} />
}

function SaleBill({ slot }: { slot: string }) {
  const { isManager } = usePermissions()
  const cat = useCatalog(false)
  const toast = useToast()
  const [lines, setLines] = useDraft<Line[]>(slot, 'lines', [])
  const [customer, setCustomer] = useDraft<Customer | null>(slot, 'customer', null)
  const [discount, setDiscount] = useDraft<DiscValue>(slot, 'discount', noDiscount)
  const [pay, setPay] = useDraft<PayState>(slot, 'pay', initialPay)
  const [note, setNote] = useDraft(slot, 'note', '')
  /** set when this tab is editing a saved bill */
  const [edit, setEdit] = useDraft<EditInfo | null>(slot, 'edit', null)
  /** send the bill on WhatsApp after saving (in the background) */
  const [waOn, setWaOn] = useDraft<boolean>(slot, 'waOn', autoSendDefault())
  const [waPhone, setWaPhone] = useDraft(slot, 'waPhone', '')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<SaleDetail | null>(null)
  const [profitOpen, setProfitOpen] = useState(false)

  const add = (p: CatalogItem) =>
    setLines((ls) => {
      const i = ls.findIndex((l) => l.product_id === p.id)
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l))
      return [...ls, { product_id: p.id, name: p.name, item_code: p.item_code, qty: 1, rate: defaultPrice(p), stock: Number(p.stock) }]
    })

  const subtotal = linesTotal(lines)
  const rawDiscount = discountAmount(subtotal, discount)
  const tooMuch = rawDiscount > subtotal
  const discountAmt = Math.min(subtotal, rawDiscount)
  const total = round2(subtotal - discountAmt)
  const alreadyPaid = edit ? edit.paid : 0
  // new bill: paid now · editing: paid on the bill in all (can be more or less than before)
  const paid = paidAmount(pay, total)
  /** editing: paid less than before (items returned, or marked unpaid) → given back / payments reduced */
  const giveBack = edit ? round2(Math.max(0, alreadyPaid - paid)) : 0
  /** editing: paid more than before → recorded as a payment now */
  const extra = edit ? round2(Math.max(0, paid - alreadyPaid)) : 0
  const itemCount = lines.reduce((s, l) => s + l.qty, 0)

  const reset = () => {
    setLines([])
    setCustomer(null)
    setDiscount(noDiscount)
    setNote('')
    setPay(initialPay)
    setEdit(null)
    setWaOn(autoSendDefault())
    setWaPhone('')
  }
  const waReady = waOn && !edit && validPhone(waPhone)

  const save = async () => {
    if (!lines.length) return toast('Add at least one item', false)
    if (lines.some((l) => !(l.qty > 0))) return toast('Every item needs a quantity above 0', false)
    if (lines.some((l) => !(l.rate > 0)) && !confirm('Some items have price 0. Save the bill anyway?')) return
    if (tooMuch) return toast('Discount is more than the bill amount', false)
    if (paid < total && !customer) return toast('Select a customer for a credit (udhaar) bill', false)
    if (waOn && !edit && waPhone.trim() && !validPhone(waPhone)) return toast('WhatsApp number looks wrong — enter 10 digits, or turn WhatsApp off', false)
    setBusy(true)
    const body = {
        customer_id: customer?.id ?? null,
        customer_name: customer?.name ?? null,
        discount: discountAmt,
        payment_mode: pay.mode,
        ...(edit ? { paid_total: paid } : { paid_amount: paid }),
        note,
        items: lines.map((l) => ({ product_id: l.product_id, qty: l.qty, price: l.rate })),
    }
    const { data, error } = edit
      ? await supabase.rpc('update_sale', { p_id: edit.id, p: body })
      : await supabase.rpc('create_sale', { p: body })
    if (error) {
      setBusy(false)
      return toast(errMsg(error), false)
    }
    const { data: sale } = await supabase.from('sales').select('*, sale_items(*)').eq('id', data).single()
    setBusy(false)
    const due = round2(total - paid)
    // WhatsApp: queue it; it goes out in the background while you carry on billing
    if (waReady) {
      enqueueBill(data as number, waPhone)
      if (customer && !customer.contact) supabase.from('customers').update({ contact: waPhone.trim() }).eq('id', customer.id).then(() => {})
    }
    toast(
      `Bill #${data} ${edit ? 'updated' : 'saved'}${giveBack > 0 ? ` — give back ${money(giveBack)}` : due > 0 ? ` — ${money(due)} due` : ''}` +
        (waReady ? ' · sending on WhatsApp' : ''),
    )
    setDone(sale as SaleDetail)
    const soldIds = [...lines.map((l) => l.product_id), ...(edit?.ids ?? [])]
    reset()
    cat.refresh(soldIds) // only the products on this bill, not the whole list
    productsChanged(soldIds) // stock alerts / dashboard lists
  }

  /** receipt closed → close this bill's tab if other bills are waiting */
  const closeReceipt = () => {
    setDone(null)
    finishSlot('sale', slot)
  }

  if (cat.loading && !cat.items.length) return <Spinner label="Loading products…" />

  return (
    <div className="space-y-4">
      <PageHeader title={edit ? `Edit bill #${edit.id}` : 'New sale'} subtitle="Scan items with the barcode scanner, or search by name" />
      <BillTabs page="sale" partyField="customer" />
      {edit && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>
            Editing <b>bill #{edit.id}</b>. Change items, prices, customer or discount, then tap <b>Save changes</b>.
            {alreadyPaid > 0 && <> Already paid: {money(alreadyPaid)}.</>}
          </span>
          <Button variant="secondary" className="py-1" onClick={() => closeSlot('sale', slot)}>
            Cancel edit
          </Button>
        </div>
      )}
      {cat.error && <p className="text-sm text-red-600">{cat.error}</p>}

      {/* customer and WhatsApp */}
      <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,22rem)_1fr]">
        <Field label="Customer">
          <CustomerPicker
            value={customer}
            onChange={(c) => {
              setCustomer(c)
              if (c?.contact) setWaPhone(c.contact)
              else if (!c) setWaPhone('')
            }}
          />
        </Field>
        {!edit && (
          <div className="space-y-1 sm:ml-auto sm:w-80">
            <div className="flex items-center justify-between gap-3">
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-green-600"
                  checked={waOn}
                  onChange={(e) => {
                    setWaOn(e.target.checked)
                    setAutoSendDefault(e.target.checked)
                  }}
                />
                <MessageCircle className="h-4 w-4 text-green-600" /> WhatsApp
              </label>
              <Input
                type="tel"
                inputMode="tel"
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
                placeholder="Mobile (10 digits)"
                aria-label="WhatsApp number"
                className="w-44"
                disabled={!waOn}
              />
            </div>
            <p className="text-right text-xs text-slate-500">
              {!waOn
                ? 'Bill will not be sent on WhatsApp.'
                : validPhone(waPhone)
                  ? 'Sends in the background after you save.'
                  : waPhone.trim()
                    ? 'Enter a 10-digit mobile number.'
                    : 'No number → bill is just saved, not sent.'}
            </p>
          </div>
        )}
      </Card>

      {/* items */}
      <div className="space-y-3">
        <ScanBox lookup={cat.lookup} search={cat.search} onPick={add} fetchMissing={cat.fetchMissing} disabled={!!done} />
        <LineList lines={lines} onChange={setLines} rateLabel="Price" warnStock canEditRate />
      </div>

      {/* payment · totals */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="h-fit space-y-3 p-4">
          <PaymentBlock pay={pay} onChange={setPay} total={total} partyLabel="customer" hasParty={!!customer} editing={!!edit} />
          {edit && (giveBack > 0 || extra > 0 || alreadyPaid > 0) && (
            <div className="space-y-1 text-sm text-slate-600">
              <div className="flex justify-between">
                <span>Paid before editing</span>
                <span>{money(alreadyPaid)}</span>
              </div>
              {giveBack > 0 && (
                <div className="flex justify-between rounded-md bg-amber-100 px-2 py-1 font-semibold text-amber-900">
                  <span>{alreadyPaid > total ? 'Give back to customer' : 'Payment removed'}</span>
                  <span>{money(giveBack)}</span>
                </div>
              )}
              {extra > 0 && (
                <div className="flex justify-between rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-800">
                  <span>Paid now ({pay.mode})</span>
                  <span>{money(extra)}</span>
                </div>
              )}
            </div>
          )}
          <label className="flex items-center justify-between gap-3 text-sm text-slate-600">
            <span className="shrink-0">Note</span>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" aria-label="Note" />
          </label>
        </Card>

        <Card className="h-fit space-y-3 p-4">
          <div className="flex justify-between text-sm text-slate-600">
            <span>Subtotal</span>
            <span>{money(subtotal)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 text-sm text-slate-600">
            <span className="shrink-0">Discount</span>
            <div className="w-56">
              <DiscountBox base={subtotal} value={discount} onChange={setDiscount} invalid={tooMuch} name="Discount" />
            </div>
          </div>
          {discountAmt > 0 && (
            <div className="flex justify-between text-xs text-slate-500">
              <span>Discount ({discount.type === '%' ? Number(discount.value) : round2((discountAmt / subtotal) * 100)}%)</span>
              <span>−{money(discountAmt)}</span>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-slate-100 pt-3">
            <span className="text-base font-semibold text-slate-700">Total</span>
            <span className="text-2xl font-bold text-slate-900">{money(total)}</span>
          </div>
          {!isManager && <p className="text-xs text-slate-400">Stock is reduced as soon as the bill is saved.</p>}
        </Card>
      </div>

      {/* save */}
      <div className="sticky bottom-16 z-10 -mx-1 flex justify-end gap-2 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur lg:bottom-3">
        <div className="mr-auto self-center text-sm text-slate-600">
          {lines.length} items · qty {qty(itemCount)} · <b className="text-slate-900">{money(total)}</b>
        </div>
        <Button variant="secondary" onClick={reset} disabled={!lines.length || busy} title="Clear bill">
          <RotateCcw className="h-4 w-4" />
        </Button>
        {isManager && (
          <Button
            variant="secondary"
            className="text-emerald-700"
            onClick={() => setProfitOpen(true)}
            disabled={!lines.length || busy}
            title="See profit on this bill"
            aria-label="See profit on this bill"
          >
            <TrendingUp className="h-4 w-4" />
          </Button>
        )}
        <Button className="whitespace-nowrap px-5 py-2.5 text-base sm:px-8" loading={busy} onClick={save} disabled={!lines.length}>
          {edit ? 'Save changes' : 'Save bill'}
        </Button>
      </div>

      {isManager && (
        <BillProfit open={profitOpen} onClose={() => setProfitOpen(false)} lines={lines} subtotal={subtotal} discount={discountAmt} />
      )}

      <Modal open={!!done} onClose={closeReceipt} title={done ? `Bill #${done.id} ${done.edited_at ? 'updated' : 'saved'}` : ''} wide>
        {done && (
          <div className="space-y-4">
            <Receipt sale={done} />
            <div className="flex gap-2 print:hidden">
              <Button variant="secondary" className="flex-1" onClick={printReceipt}>
                <Printer className="h-4 w-4" /> Print
              </Button>
              <Button className="flex-1" onClick={closeReceipt} autoFocus>
                Next bill
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
