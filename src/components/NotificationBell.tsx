import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { qty } from '../lib/format'
import { openProduct, PRODUCTS_CHANGED } from './ProductHost'
import { BILLS_CHANGED } from './BillModals'

interface LowItem {
  id: number
  name: string
  item_code: string | null
  stock: number
  min_stock: number
}

const SEEN_KEY = 'stockpilot.bell.seen'
const readSeen = (): number[] => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')
  } catch {
    return []
  }
}

/**
 * 🔔 Items at or below their minimum stock (only items with a minimum set).
 * The red number = items that reached the minimum since you last opened the bell.
 * Checks only item ids (tiny) every 10 minutes, after bills and when you come back to the tab.
 */
export default function NotificationBell() {
  const [ids, setIds] = useState<number[]>([])
  const [seen, setSeen] = useState<number[]>(readSeen)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<LowItem[] | null>(null)
  const [top, setTop] = useState(56)
  const btn = useRef<HTMLButtonElement>(null)

  const check = useCallback(async () => {
    const { data } = await supabase.from('product_catalog').select('id').gt('min_stock', 0).eq('is_low', true).limit(2000)
    if (data) setIds((data as { id: number }[]).map((r) => r.id))
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    check()
    const t = setInterval(check, 10 * 60 * 1000)
    const onFocus = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener(PRODUCTS_CHANGED, check)
    window.addEventListener(BILLS_CHANGED, check)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener(PRODUCTS_CHANGED, check)
      window.removeEventListener(BILLS_CHANGED, check)
    }
  }, [check])

  const seenSet = new Set(seen)
  const fresh = ids.filter((id) => !seenSet.has(id))

  const show = async () => {
    setTop((btn.current?.getBoundingClientRect().bottom ?? 50) + 6)
    setOpen(true)
    setItems(null)
    // everything now on the list counts as seen; items that recovered drop out of "seen"
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(ids))
    } catch {
      /* ignore */
    }
    const freshNow = new Set(fresh)
    setSeen(ids)
    if (!ids.length) return setItems([])
    const { data } = await supabase.from('product_catalog').select('id, name, item_code, stock, min_stock').in('id', ids.slice(0, 500))
    const rows = ((data ?? []) as LowItem[]).sort(
      (a, b) => Number(freshNow.has(b.id)) - Number(freshNow.has(a.id)) || Number(a.stock) - Number(b.stock) || a.name.localeCompare(b.name),
    )
    setItems(rows.map((r) => ({ ...r, fresh: freshNow.has(r.id) }) as LowItem & { fresh: boolean }))
  }

  return (
    <>
      <button
        ref={btn}
        onClick={() => (open ? setOpen(false) : show())}
        className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100"
        aria-label={`Stock alerts${fresh.length ? `: ${fresh.length} new` : ''}`}
        title="Items at minimum stock"
      >
        <Bell className="h-5 w-5" />
        {fresh.length > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-5 text-white">
            {fresh.length > 99 ? '99+' : fresh.length}
          </span>
        )}
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50" onMouseDown={() => setOpen(false)}>
            <div
              onMouseDown={(e) => e.stopPropagation()}
              className="absolute right-2 w-[min(24rem,calc(100vw-1rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
              style={{ top }}
              role="dialog"
              aria-label="Stock alerts"
            >
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                <div>
                  <div className="font-semibold text-slate-800">Stock alerts</div>
                  <div className="text-xs text-slate-500">{ids.length} items at or below their minimum stock</div>
                </div>
                <button onClick={() => setOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label="Close alerts">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-[60vh] overflow-y-auto">
                {items === null ? (
                  <p className="p-4 text-sm text-slate-500">Loading…</p>
                ) : items.length === 0 ? (
                  <p className="p-4 text-sm text-slate-500">No item is at its minimum stock. 🎉</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {(items as (LowItem & { fresh?: boolean })[]).map((it) => (
                      <li key={it.id}>
                        <button
                          onClick={() => {
                            setOpen(false)
                            openProduct(it.id)
                          }}
                          className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-indigo-50/60 ${it.fresh ? 'bg-red-50/60' : ''}`}
                          title="Open to correct the stock or minimum"
                        >
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5">
                              {it.fresh && <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" aria-label="New" />}
                              <span className="truncate font-medium text-slate-800">{it.name}</span>
                            </span>
                            <span className="text-xs text-slate-500">{it.item_code || 'no code'} · minimum {qty(it.min_stock)}</span>
                          </span>
                          <span className={`shrink-0 font-semibold ${Number(it.stock) <= 0 ? 'text-red-600' : 'text-amber-700'}`}>{qty(it.stock)} left</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
