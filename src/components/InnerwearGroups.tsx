import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ChevronDown, ChevronRight, ChevronUp, Flame, Settings2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { qty } from '../lib/format'
import { openProduct, PRODUCTS_CHANGED } from './ProductHost'
import { Card, Spinner } from './ui'

interface Group {
  grp: string
  items: number
  stock: number
  min_stock: number
  sold: number
  sold_week: number
  days_left: number | null
  out_items: number
  is_low: boolean
}
interface Item {
  id: number
  name: string
  category: string | null
  stock: number
  min_stock: number
  sold: number
}

const SHORT = 8
const COLS = 'grid-cols-[minmax(0,1fr)_4rem_4.5rem_4.5rem]'

/**
 * Stock added up per tracked subcategory (90 Long = OPEX LONG 90 + LEHAR LONG 90 + …),
 * lowest stock first (out of stock / negative at the top). Which subcategories: Products → Dashboard groups. Running-low groups by default; "All groups" shows every group.
 */
export default function InnerwearGroups({ reloadKey }: { reloadKey?: number }) {
  const [rows, setRows] = useState<Group[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [allGroups, setAllGroups] = useState(false)
  const [more, setMore] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [items, setItems] = useState<Item[] | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    supabase.rpc('group_stock', { p_days: 30 }).then(({ data, error }) => {
      setErr(error ? error.message : null)
      setRows((data ?? []) as Group[])
    })
  }, [reloadKey, tick])
  useEffect(() => {
    const h = () => setTick((t) => t + 1)
    window.addEventListener(PRODUCTS_CHANGED, h)
    return () => window.removeEventListener(PRODUCTS_CHANGED, h)
  }, [])
  useEffect(() => {
    if (!open) return
    supabase.rpc('group_stock_items', { p_group: open, p_days: 30 }).then(({ data }) => setItems((data ?? []) as Item[]))
  }, [open, tick])

  const byStock = useMemo(
    () => [...(rows ?? [])].sort((a, b) => Number(a.stock) - Number(b.stock) || Number(b.sold) - Number(a.sold) || a.grp.localeCompare(b.grp)),
    [rows],
  )
  // flame on the 3 best-selling groups, wherever they are
  const hot = useMemo(
    () => new Set([...(rows ?? [])].filter((g) => Number(g.sold) > 0).sort((a, b) => Number(b.sold) - Number(a.sold)).slice(0, 3).map((g) => g.grp)),
    [rows],
  )
  const low = byStock.filter((g) => g.is_low)
  const list = allGroups ? byStock : low
  const shown = more ? list : list.slice(0, SHORT)
  const toggle = (g: string) => {
    setItems(null)
    setOpen((o) => (o === g ? null : g))
  }

  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
        <span className="font-medium">Stock by group</span>
        <Link to="/groups" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600" title="Choose which subcategories to track" aria-label="Choose groups">
          <Settings2 className="h-4 w-4" />
        </Link>
        <div className="ml-auto flex overflow-hidden rounded-lg border border-slate-200 text-xs">
          <button onClick={() => (setAllGroups(false), setMore(false))} className={`px-2.5 py-1 ${!allGroups ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
            Running low{rows ? ` (${low.length})` : ''}
          </button>
          <button onClick={() => (setAllGroups(true), setMore(false))} className={`px-2.5 py-1 ${allGroups ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
            All groups{rows ? ` (${rows.length})` : ''}
          </button>
        </div>
      </div>
      <div className={`grid ${COLS} gap-2 border-b border-slate-100 bg-slate-50 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500`}>
        <span>Group · lowest stock first</span>
        <span className="text-right">Sold 30d</span>
        <span className="text-right">Stock</span>
        <span className="text-right">Days left</span>
      </div>
      {rows === null ? (
        <Spinner />
      ) : err ? (
        <p className="p-4 text-sm text-red-600">{err.includes('group_stock') ? 'Run supabase/018_categories.sql in Supabase to see this.' : err}</p>
      ) : list.length === 0 ? (
        <p className="p-4 text-sm text-slate-500">{allGroups ? 'No groups tracked yet. Pick subcategories in Products → Dashboard groups.' : 'No group is running low. 🎉'}</p>
      ) : (
        <ul className={`divide-y divide-slate-100 ${more ? 'max-h-[30rem] overflow-y-auto' : ''}`}>
          {shown.map((g) => {
            const st = Number(g.stock)
            const isOpen = open === g.grp
            return (
              <Fragment key={g.grp}>
                <li>
                  <button onClick={() => toggle(g.grp)} className={`grid w-full ${COLS} items-center gap-2 px-4 py-2 text-left text-sm hover:bg-indigo-50/60 ${isOpen ? 'bg-indigo-50/60' : ''}`} aria-expanded={isOpen}>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                      {hot.has(g.grp) && <Flame className="h-3.5 w-3.5 shrink-0 text-orange-500" aria-label="Selling fast" />}
                      <span className="truncate font-medium">{g.grp}</span>
                      <span className="shrink-0 text-xs text-slate-400">
                        {g.items} item{g.items === 1 ? '' : 's'}
                        {g.out_items > 0 && <span className="text-red-500"> · {g.out_items} out</span>}
                      </span>
                    </span>
                    <span className="text-right text-slate-700">{Number(g.sold) > 0 ? qty(g.sold) : '—'}</span>
                    <span className={`text-right font-semibold ${st <= 0 ? 'text-red-600' : g.is_low ? 'text-amber-700' : 'text-slate-800'}`}>{qty(st)} pc</span>
                    <span className={`text-right text-xs ${g.days_left !== null && Number(g.days_left) <= 3 ? 'font-semibold text-red-600' : 'text-slate-500'}`}>
                      {st <= 0 ? 'out' : g.days_left === null ? '—' : `~${Number(g.days_left)}d`}
                    </span>
                  </button>
                </li>
                {isOpen && (
                  <li className="bg-slate-50/70 px-4 py-2">
                    {items === null ? (
                      <p className="py-1 text-xs text-slate-500">Loading…</p>
                    ) : (
                      <ul className="space-y-0.5">
                        {[...items].sort((a, b) => Number(a.stock) - Number(b.stock) || a.name.localeCompare(b.name)).map((it) => (
                          <li key={it.id}>
                            <button
                              onClick={() => openProduct(it.id)}
                              className={`grid w-full ${COLS} items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-white`}
                              title="Open to correct the stock or group"
                            >
                              <span className="truncate pl-4">
                                {it.name}
                                {it.category && <span className="ml-1 text-slate-400">· {it.category}</span>}
                              </span>
                              <span className="text-right text-slate-600">{Number(it.sold) > 0 ? qty(it.sold) : '—'}</span>
                              <span className={`text-right font-semibold ${Number(it.stock) <= 0 ? 'text-red-600' : 'text-slate-700'}`}>{qty(it.stock)}</span>
                              <span />
                            </button>
                          </li>
                        ))}
                        <li className="pt-1">
                          <Link to={`/products?sub=${encodeURIComponent(g.grp)}`} className="pl-6 text-xs font-medium text-indigo-600 hover:underline">
                            See {g.items === 1 ? "this product" : `these ${g.items} products`} in Products →
                          </Link>
                        </li>
                      </ul>
                    )}
                  </li>
                )}
              </Fragment>
            )
          })}
        </ul>
      )}
      {list.length > SHORT && (
        <button onClick={() => setMore((m) => !m)} className="flex items-center justify-center gap-1 border-t border-slate-100 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50/50">
          {more ? (
            <>
              <ChevronUp className="h-4 w-4" /> Show less
            </>
          ) : (
            <>
              <ChevronDown className="h-4 w-4" /> Show all {list.length}
            </>
          )}
        </button>
      )}
    </Card>
  )
}
