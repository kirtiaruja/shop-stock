/* eslint-disable react-refresh/only-export-components */
import { money, qty } from '../lib/format'
import { rupeesInWords, useShop } from '../lib/shop'

export interface SaleDetail {
  id: number
  customer_name: string | null
  subtotal: number
  discount: number
  total: number
  paid_amount: number
  due_amount: number
  payment_mode: string
  note: string | null
  created_by_name: string | null
  created_at: string
  customer_id?: number | null
  edited_at?: string | null
  is_opening?: boolean
  edited_by_name?: string | null
  sale_items: { id: number; product_id?: number | null; product_name: string; item_code: string | null; qty: number; price: number; line_total: number }[]
}

/** "₹ 1,250.00" — rupee sign, space, amount (Vyapar style). */
const rs = (v: number | string) => money(Number(v)).replace('₹', '₹ ')

/** Sale bill in the Vyapar invoice layout: separate boxes for title, shop, bill-to, items, totals, terms + signature. */
export default function Receipt({ sale, domId = 'receipt' }: { sale: SaleDetail; domId?: string }) {
  const shop = useShop()
  const totalQty = sale.sale_items.reduce((s, it) => s + Number(it.qty), 0)
  const d = new Date(sale.created_at)
  const box = 'border border-slate-800'
  const cell = 'border border-slate-800 px-1.5 py-1'
  const tint = 'bg-[#eef2f8]'
  return (
    <div id={domId} className="receipt mx-auto w-full max-w-[210mm] space-y-1.5 bg-white text-[11px] leading-snug text-black">
      <div className={`${box} py-1 text-center text-[12px] font-semibold`}>Invoice</div>

      {/* shop + date */}
      <div className={`${box} grid grid-cols-[1fr_13rem]`}>
        <div className="flex items-center gap-3 p-2">
          {shop.logo && <img src={shop.logo} alt="" className="h-16 w-auto max-w-28 object-contain" />}
          <div className="space-y-1">
            <div className="text-[15px] font-bold uppercase">{shop.name}</div>
            {shop.address && <div>{shop.address}{shop.pincode ? ` - ${shop.pincode}` : ''}</div>}
            {(shop.phone || shop.email) && (
              <div>
                {shop.phone && <>Phone: <b>{shop.phone}</b></>}
                {shop.phone && shop.email && ' · '}
                {shop.email && <>Email: {shop.email}</>}
              </div>
            )}
          </div>
        </div>
        <div className="space-y-1 border-l border-slate-800 p-2">
          <div>Bill no: <b>{sale.id}</b></div>
          <div>Date: <b>{d.toLocaleDateString('en-GB')}</b></div>
          <div>Time: <b>{d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }).toUpperCase()}</b></div>
        </div>
      </div>

      {/* bill to */}
      <div className={`${box} p-1.5`}>
        <div className="text-[10px] font-semibold">Bill To:</div>
        <div className="mt-0.5 text-[12px] font-semibold">{sale.customer_name || 'Cash Sale'}</div>
      </div>

      {/* items */}
      <table className={`${box} w-full border-collapse`}>
        <thead>
          <tr className={`${tint} font-semibold`}>
            <th className={`${cell} w-12 text-left`}>Sl No.</th>
            <th className={`${cell} text-left`}>Item name</th>
            <th className={`${cell} w-24 text-right`}>Quantity</th>
            <th className={`${cell} w-28 text-right`}>Price/ Unit(₹)</th>
            <th className={`${cell} w-28 text-right`}>Amount(₹)</th>
          </tr>
        </thead>
        <tbody>
          {sale.sale_items.map((it, i) => (
            <tr key={it.id}>
              <td className={cell}>{i + 1}</td>
              <td className={`${cell} font-semibold`}>{it.product_name}</td>
              <td className={`${cell} text-right`}>{qty(it.qty)}</td>
              <td className={`${cell} text-right`}>{rs(it.price)}</td>
              <td className={`${cell} text-right`}>{rs(it.line_total)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className={cell} />
            <td className={cell}>Total</td>
            <td className={`${cell} text-right`}>{qty(totalQty)}</td>
            <td className={cell} />
            <td className={`${cell} text-right`}>{rs(sale.subtotal)}</td>
          </tr>
        </tbody>
      </table>

      {/* totals */}
      <div className={box}>
        <div className="grid grid-cols-[14rem_1fr] border-b border-slate-800">
          <div className="space-y-0.5 border-r border-slate-800 px-1.5 py-1">
            <div>Sub Total: <b>{rs(sale.subtotal)}</b></div>
            {Number(sale.discount) > 0 && <div>Discount: <b>− {rs(sale.discount)}</b></div>}
          </div>
          <div className={`${tint} px-1.5 py-1 font-semibold`}>
            Total: {rs(sale.total)}({rupeesInWords(Number(sale.total))})
          </div>
        </div>
        <div className="grid grid-cols-2">
          <div className="border-r border-slate-800 px-1.5 py-1">
            Received: <b>{rs(sale.paid_amount)}</b>
            {Number(sale.paid_amount) > 0 && sale.payment_mode !== 'Credit' && <span className="text-slate-600"> ({sale.payment_mode})</span>}
          </div>
          <div className="px-1.5 py-1">Balance: <b>{rs(sale.due_amount)}</b></div>
        </div>
      </div>

      {/* terms + signature */}
      <div className={`${box} grid grid-cols-2`}>
        <div className="min-h-24 border-r border-slate-800 p-1.5">
          <div className="font-semibold">Terms &amp; Conditions:</div>
          <div className="whitespace-pre-line">{shop.terms || 'Thank you for shopping with us!'}</div>
        </div>
        <div className="flex flex-col p-1.5">
          <div className="font-semibold">For {shop.name}:</div>
          <div className="flex flex-1 items-center justify-center py-1">
            {shop.signature && <img src={shop.signature} alt="" className="h-12 w-auto max-w-40 object-contain" />}
          </div>
          <div className="text-center">Authorized Signatory</div>
        </div>
      </div>
    </div>
  )
}

/**
 * The bill for printing and for the WhatsApp PDF (top of an A4 page, like Vyapar): a copy of the bill on screen,
 * drawn at a fixed width (see .receipt-a4 in index.css) so it fills the page with readable text.
 */
export function a4Copy(from?: HTMLElement | null): HTMLElement | null {
  const src = from ?? document.getElementById('receipt')
  if (!src) return null
  const copy = src.cloneNode(true) as HTMLElement
  copy.removeAttribute('id')
  const box = document.createElement('div')
  box.className = 'receipt-a4'
  box.appendChild(copy)
  return box
}

export function printReceipt() {
  const box = a4Copy()
  if (!box) return
  box.id = 'receipt-print'
  document.getElementById('receipt-print')?.remove()
  document.body.appendChild(box)
  document.body.classList.add('printing-receipt')
  const done = () => {
    document.body.classList.remove('printing-receipt')
    box.remove()
    window.removeEventListener('afterprint', done)
  }
  window.addEventListener('afterprint', done)
  window.print()
  // some phones don't fire afterprint
  setTimeout(() => document.body.classList.contains('printing-receipt') && done(), 60_000)
}
