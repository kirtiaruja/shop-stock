import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { supabase, errMsg } from '../lib/supabase'
import { money, qty as fmtQty, round2 } from '../lib/format'
import { Modal, Spinner } from './ui'
import type { Line } from './LineList'

interface Props {
  open: boolean
  onClose: () => void
  lines: Line[]
  subtotal: number
  discount: number
}

/**
 * Profit on the bill being made (managers only).
 * Purchase prices are fetched only for the items on this bill, only when opened,
 * so salesmen's product list never carries purchase prices.
 */
export default function BillProfit({ open, onClose, lines, subtotal, discount }: Props) {
  const [cost, setCost] = useState<Map<number, number> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const ids = lines.map((l) => l.product_id).join(',')

  useEffect(() => {
    if (!open) return
    let gone = false
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCost(null)
    setError(null)
    supabase
      .from('products')
      .select('id,purchase_price')
      .in('id', ids ? ids.split(',').map(Number) : [])
      .then(({ data, error }) => {
        if (gone) return
        if (error) return setError(errMsg(error))
        setCost(new Map((data ?? []).map((r: { id: number; purchase_price: number | null }) => [r.id, Number(r.purchase_price) || 0])))
      })
    return () => {
      gone = true
    }
  }, [open, ids])

  const rows = lines.map((l) => {
    const unit = cost?.get(l.product_id) ?? 0
    const sale = round2(l.qty * l.rate)
    const buy = round2(l.qty * unit)
    return { ...l, unit, sale, buy, profit: round2(sale - buy) }
  })
  const totalCost = round2(rows.reduce((s, r) => s + r.buy, 0))
  const total = round2(subtotal - discount)
  const profit = round2(total - totalCost)
  const margin = total > 0 ? round2((profit / total) * 100) : 0
  const missing = rows.filter((r) => !(r.unit > 0)).length
  const tone = (v: number) => (v < 0 ? 'text-red-600' : 'text-emerald-700')

  return (
    <Modal open={open} onClose={onClose} title="Profit on this bill" wide>
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : !cost ? (
        <Spinner label="Getting purchase prices…" />
      ) : (
        <div className="space-y-4">
          {/* headline */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Bill total</div>
              <div className="text-lg font-semibold text-slate-900">{money(total)}</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Purchase cost</div>
              <div className="text-lg font-semibold text-slate-900">{money(totalCost)}</div>
            </div>
            <div className={`rounded-xl p-3 ${profit < 0 ? 'bg-red-50' : 'bg-emerald-50'}`}>
              <div className="text-xs text-slate-500">Profit</div>
              <div className={`text-lg font-bold ${tone(profit)}`}>{money(profit)}</div>
              <div className={`text-xs font-medium ${tone(profit)}`}>{margin}% margin</div>
            </div>
          </div>

          {missing > 0 && (
            <div className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {missing} item{missing > 1 ? 's have' : ' has'} no purchase price, so {missing > 1 ? 'they count' : 'it counts'} as full profit. Add it in Products for a correct figure.
              </span>
            </div>
          )}

          {/* per item */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Item</th>
                  <th className="px-3 py-2 text-right font-medium">Qty</th>
                  <th className="px-3 py-2 text-right font-medium">Sell</th>
                  <th className="px-3 py-2 text-right font-medium">Cost</th>
                  <th className="px-3 py-2 text-right font-medium">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.product_id}>
                    <td className="px-3 py-2">
                      <div className="line-clamp-1 font-medium text-slate-800">{r.name}</div>
                      <div className="text-xs text-slate-500">{r.item_code || 'no code'}</div>
                    </td>
                    <td className="px-3 py-2 text-right">{fmtQty(r.qty)}</td>
                    <td className="px-3 py-2 text-right">{money(r.rate)}</td>
                    <td className="px-3 py-2 text-right">{r.unit > 0 ? money(r.unit) : <span className="text-amber-600">—</span>}</td>
                    <td className={`px-3 py-2 text-right font-semibold ${tone(r.profit)}`}>{money(r.profit)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-slate-200 text-slate-600">
                <tr>
                  <td colSpan={4} className="px-3 py-2 text-right">Items profit</td>
                  <td className={`px-3 py-2 text-right font-semibold ${tone(subtotal - totalCost)}`}>{money(round2(subtotal - totalCost))}</td>
                </tr>
                {discount > 0 && (
                  <tr>
                    <td colSpan={4} className="px-3 py-1 text-right">Bill discount</td>
                    <td className="px-3 py-1 text-right text-red-600">−{money(discount)}</td>
                  </tr>
                )}
                <tr className="text-base">
                  <td colSpan={4} className="px-3 py-2 text-right font-semibold text-slate-800">Profit</td>
                  <td className={`px-3 py-2 text-right font-bold ${tone(profit)}`}>{money(profit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-xs text-slate-400">Uses each product's current purchase price. Only admins can see this.</p>
        </div>
      )}
    </Modal>
  )
}
