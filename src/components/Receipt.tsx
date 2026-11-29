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

/** Sale bill in invoice layout: shop header, bill-to, items table, totals in words, terms and signature. */
export default function Receipt({ sale }: { sale: SaleDetail }) {
  const shop = useShop()
  const totalQty = sale.sale_items.reduce((s, it) => s + Number(it.qty), 0)
  const d = new Date(sale.created_at)
  const cell = 'border border-slate-700 px-1.5 py-1'
  return (
    <div id="receipt" className="mx-auto w-full max-w-[210mm] bg-white text-[11px] leading-snug text-black">
      <div className="border border-slate-700">
        <div className="border-b border-slate-700 py-1 text-center text-[12px] font-semibold">Invoice</div>

        {/* shop + date */}
        <div className="grid grid-cols-[1fr_12rem] border-b border-slate-700">
          <div className="flex items-center gap-3 border-r border-slate-700 p-2">
            {shop.logo && <img src={shop.logo} alt="" className="h-14 w-auto max-w-24 object-contain" />}
            <div>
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
          <div className="space-y-0.5 p-2">
            <div>Bill no: <b>#{sale.id}</b></div>
            <div>Date: <b>{d.toLocaleDateString('en-GB')}</b></div>
            <div>Time: <b>{d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }).toUpperCase()}</b></div>
          </div>
        </div>

        {/* bill to */}
        <div className="border-b border-slate-700 p-2">
          <div className="text-[10px] font-semibold">Bill To:</div>
          <div className="text-[12px] font-semibold">{sale.customer_name || 'Cash Sale'}</div>
        </div>

        {/* items */}
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-slate-100 font-semibold">
              <th className={`${cell} w-12 border-l-0 text-left`}>Sl No.</th>
              <th className={`${cell} text-left`}>Item name</th>
              <th className={`${cell} w-20 text-right`}>Quantity</th>
              <th className={`${cell} w-28 text-right`}>Price/ Unit(₹)</th>
              <th className={`${cell} w-28 border-r-0 text-right`}>Amount(₹)</th>
            </tr>
          </thead>
          <tbody>
            {sale.sale_items.map((it, i) => (
              <tr key={it.id}>
                <td className={`${cell} border-l-0`}>{i + 1}</td>
                <td className={cell}>{it.product_name}</td>
                <td className={`${cell} text-right`}>{qty(it.qty)}</td>
                <td className={`${cell} text-right`}>{money(it.price)}</td>
                <td className={`${cell} border-r-0 text-right`}>{money(it.line_total)}</td>
              </tr>
            ))}
            <tr className="font-bold">
              <td className={`${cell} border-l-0`} />
              <td className={cell}>Total</td>
              <td className={`${cell} text-right`}>{qty(totalQty)}</td>
              <td className={cell} />
              <td className={`${cell} border-r-0 text-right`}>{money(sale.subtotal)}</td>
            </tr>
          </tbody>
        </table>

        {/* totals */}
        <div className="grid grid-cols-[14rem_1fr] border-b border-slate-700">
          <div className="space-y-0.5 border-r border-slate-700 p-1.5">
            <div>Sub Total: {money(sale.subtotal)}</div>
            {Number(sale.discount) > 0 && <div>Discount: −{money(sale.discount)}</div>}
          </div>
          <div className="p-1.5 font-semibold">
            Total: {money(sale.total)} <span className="font-normal">({rupeesInWords(Number(sale.total))})</span>
          </div>
        </div>
        <div className="grid grid-cols-2 border-b border-slate-700">
          <div className="border-r border-slate-700 p-1.5">
            Received: {money(sale.paid_amount)}
            {Number(sale.paid_amount) > 0 && sale.payment_mode !== 'Credit' && <span className="text-slate-600"> ({sale.payment_mode})</span>}
          </div>
          <div className={`p-1.5 ${Number(sale.due_amount) > 0 ? 'font-bold' : ''}`}>Balance: {money(sale.due_amount)}</div>
        </div>

        {/* terms + signature */}
        <div className="grid grid-cols-2">
          <div className="min-h-24 border-r border-slate-700 p-1.5">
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
    </div>
  )
}

export function printReceipt() {
  document.body.classList.add('printing-receipt')
  window.print()
  setTimeout(() => document.body.classList.remove('printing-receipt'), 500)
}
