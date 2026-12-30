import { openProduct, PRODUCTS_CHANGED } from './ProductHost'
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronUp, Flame } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { qty } from '../lib/format'
import { Card, Spinner } from './ui'

interface Row {
  id: number
  name: string
  item_code: string | null
  stock: number
  min_stock: number
  sold: number
  sold_week: number
  days_left: number | null
}

const SHORT = 8

/**
 * Short, view-only list of items running low, lowest stock first
 * (out of stock / negative at the top; equal stock → better seller first).
 */
export default function LowStockBoard({ innerwear, title, reloadKey }: { innerwear: boolean; title: string; reloadKey?: number }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    supabase.rpc('low_stock_board', { p_innerwear: innerwear, p_days: 30 }).then(({ data, error }) => {
      setErr(error ? error.message : null)
      setRows((data ?? []) as Row[])
    })
  }, [innerwear, reloadKey, tick])
  useEffect(() => {
    const h = () => setTick((t) => t + 1)
    window.addEventListener(PRODUCTS_CHANGED, h)
    return () => window.removeEventListener(PRODUCTS_CHANGED, h)
  }, [])

  const sorted = useMemo(
    () => [...(rows ?? [])].sort((a, b) => Number(a.stock) - Number(b.stock) || Number(b.sold) - Number(a.sold) || a.name.localeCompare(b.name)),
    [rows],
  )
  // flame on the 3 best sellers in the list, wherever they are
  const hotIds = useMemo(
    () => new Set([...(rows ?? [])].filter((r) => Number(r.sold) > 0).sort((a, b) => Number(b.sold) - Number(a.sold)).slice(0, 3).map((r) => r.id)),
    [rows],
  )
  const shown = all ? sorted : sorted.slice(0, SHORT)
  const out = (rows ?? []).filter((r) => Number(r.stock) <= 0).length

  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
        <span className="font-medium">{title}</span>
        {rows && (
          <span className="ml-auto text-xs text-slate-500">
            {rows.length} low{out > 0 && <> · <span className="font-medium text-red-600">{out} out of stock</span></>}
          </span>
        )}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_4rem_4.5rem] gap-2 border-b border-slate-100 bg-slate-50 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        <span>Item · lowest stock first</span>
        <span className="text-right">Sold 30d</span>
        <span className="text-right">Stock</span>
        <span className="text-right">Days left</span>
      </div>
      {rows === null ? (
        <Spinner />
      ) : err ? (
        <p className="p-4 text-sm text-red-600">{err.includes('low_stock_board') ? 'Run supabase/017_low_stock_board.sql in Supabase to see this.' : err}</p>
      ) : rows.length === 0 ? (
        <p className="p-4 text-sm text-slate-500">Nothing is running low. 🎉</p>
      ) : (
        <ul className={`divide-y divide-slate-100 ${all ? 'max-h-[28rem] overflow-y-auto' : ''}`}>
          {shown.map((r) => {
            const st = Number(r.stock)
            const hot = hotIds.has(r.id)
            return (
              <li key={r.id}>
                <button
                  onClick={() => openProduct(r.id)}
                  className="grid w-full grid-cols-[minmax(0,1fr)_4.5rem_4rem_4.5rem] items-center gap-2 px-4 py-2 text-left text-sm hover:bg-indigo-50/60"
                  title="Open to correct the stock or minimum"
                >
                <span className="flex min-w-0 items-center gap-1.5">
                  {hot && <Flame className="h-3.5 w-3.5 shrink-0 text-orange-500" aria-label="Selling fast" />}
                  <span className="truncate" title={r.name}>
                    {r.name}
                  </span>
                </span>
                <span className="text-right text-slate-700">{Number(r.sold) > 0 ? qty(r.sold) : '—'}</span>
                <span className={`text-right font-semibold ${st <= 0 ? 'text-red-600' : 'text-amber-700'}`}>{qty(st)}</span>
                <span className={`text-right text-xs ${r.days_left !== null && Number(r.days_left) <= 3 ? 'font-semibold text-red-600' : 'text-slate-500'}`}>
                  {st <= 0 ? 'out' : r.days_left === null ? `min ${qty(r.min_stock)}` : `~${Number(r.days_left)}d`}
                </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {rows && rows.length > SHORT && (
        <button onClick={() => setAll((a) => !a)} className="flex items-center justify-center gap-1 border-t border-slate-100 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50/50">
          {all ? (
            <>
              <ChevronUp className="h-4 w-4" /> Show less
            </>
          ) : (
            <>
              <ChevronDown className="h-4 w-4" /> Show all {rows.length}
            </>
          )}
        </button>
      )}
    </Card>
  )
}
