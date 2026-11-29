import { Minus, Plus, Trash2 } from 'lucide-react'
import { money, qty as fmtQty, round2 } from '../lib/format'
import { purchaseLine } from '../lib/purchaseMath'
import DiscountBox from './DiscountBox'
import type { Line } from './LineList'

const box = 'rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-indigo-500'
// #, item, qty, cost, discount % and ₹, amount, remove
const cols = 'lg:grid-cols-[2rem_minmax(0,1fr)_7.5rem_6.5rem_12rem_7rem_2rem]'

/** Purchase items like a supplier bill: qty, cost per piece, discount (type % or ₹) and amount. */
export default function PurchaseLines({ lines, onChange, taxInclusive }: { lines: Line[]; onChange: (l: Line[]) => void; taxInclusive: boolean }) {
  const set = (i: number, patch: Partial<Line>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const remove = (i: number) => onChange(lines.filter((_, j) => j !== i))

  if (lines.length === 0)
    return (
      <div className="rounded-xl border-2 border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Use <b>Generate barcodes</b> for new stock, or scan / search items you received.
      </div>
    )

  const rows = lines.map((l) => purchaseLine(l, taxInclusive))
  const totQty = round2(lines.reduce((s, l) => s + (Number(l.qty) || 0), 0))
  const totDisc = round2(rows.reduce((s, x) => s + x.disc, 0))
  const totAmt = round2(rows.reduce((s, x) => s + x.total, 0))

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className={`hidden gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 lg:grid ${cols}`}>
        <span className="text-center">#</span>
        <span>Item</span>
        <span className="text-center">Qty</span>
        <span className="text-right">Price / unit</span>
        <span className="text-center">Discount (% · ₹)</span>
        <span className="text-right">Amount</span>
        <span />
      </div>
      <ul className="divide-y divide-slate-100">
        {lines.map((l, i) => {
          const x = rows[i]
          return (
            <li key={l.product_id} className={`grid grid-cols-2 items-center gap-2 px-3 py-2.5 odd:bg-white even:bg-slate-50/60 ${cols}`}>
              <span className="hidden text-center text-sm text-slate-400 lg:block">{i + 1}</span>

              {/* item */}
              <div className="col-span-2 flex min-w-0 items-start justify-between gap-2 lg:col-span-1">
                <div className="min-w-0">
                  <div className="line-clamp-2 text-sm font-medium text-slate-800">
                    <span className="mr-1 text-slate-400 lg:hidden">{i + 1}.</span>
                    {l.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {l.item_code || 'no code'} · in stock {fmtQty(l.stock)}
                  </div>
                </div>
                <button onClick={() => remove(i)} className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 lg:hidden" aria-label="Remove item">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              {/* qty */}
              <label className="flex flex-col gap-0.5 lg:block">
                <span className="text-[11px] text-slate-500 lg:hidden">Qty</span>
                <div className="flex items-center justify-center rounded-lg border border-slate-300 bg-white">
                  <button className="p-1.5 text-slate-500" onClick={() => set(i, { qty: Math.max(1, l.qty - 1) })} aria-label="Less">
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={l.qty || ''}
                    placeholder="0"
                    onChange={(e) => set(i, { qty: Number(e.target.value) })}
                    className="w-10 bg-transparent text-center text-sm outline-none"
                    aria-label="Quantity"
                  />
                  <button className="p-1.5 text-slate-500" onClick={() => set(i, { qty: l.qty + 1 })} aria-label="More">
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </label>

              {/* price per unit */}
              <label className="flex flex-col gap-0.5 lg:block">
                <span className="text-[11px] text-slate-500 lg:hidden">Price / unit</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={l.rate || ''}
                  placeholder="0"
                  onChange={(e) => set(i, { rate: Number(e.target.value) })}
                  className={`${box} w-full bg-white text-right`}
                  aria-label="Cost per piece"
                />
              </label>

              {/* discount: % and ₹, either one */}
              <div className="col-span-2 flex flex-col gap-0.5 lg:col-span-1">
                <span className="text-[11px] text-slate-500 lg:hidden">Discount (% or ₹)</span>
                <DiscountBox
                  compact
                  base={x.gross}
                  value={{ value: l.disc ? String(l.disc) : '', type: l.discType ?? '%' }}
                  onChange={(v) => set(i, { disc: Number(v.value) || 0, discType: v.type })}
                  invalid={x.tooMuchDiscount}
                  name="Item discount"
                />
              </div>

              {/* amount */}
              <div className="col-span-2 flex items-baseline justify-between lg:col-span-1 lg:block lg:text-right">
                <span className="text-[11px] text-slate-500 lg:hidden">Amount</span>
                <span className="text-sm font-semibold">{money(x.total)}</span>
                {/* only purchases saved earlier with GST on the item */}
                {x.tax > 0 && <div className="text-[11px] text-slate-500">incl. GST {money(x.tax)}</div>}
              </div>

              <button onClick={() => remove(i)} className="hidden justify-self-end rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 lg:block" aria-label="Remove item">
                <Trash2 className="h-4 w-4" />
              </button>
              {x.tooMuchDiscount && <p className="col-span-2 text-xs text-red-600 lg:col-span-7">Discount is more than this item's amount.</p>}
            </li>
          )
        })}
      </ul>
      {/* total row */}
      <div className={`grid grid-cols-3 gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 ${cols}`}>
        <span className="hidden lg:block" />
        <span className="uppercase tracking-wide text-slate-500 lg:text-right">Total</span>
        <span className="text-center" aria-label="Total qty">
          <span className="font-normal text-slate-500 lg:hidden">Qty </span>
          {fmtQty(totQty)}
        </span>
        <span className="hidden lg:block" />
        <span className="hidden text-center lg:block">{totDisc > 0 ? money(totDisc) : '—'}</span>
        <span className="text-right" aria-label="Items amount">
          {money(totAmt)}
        </span>
        <span className="hidden lg:block" />
      </div>
    </div>
  )
}
