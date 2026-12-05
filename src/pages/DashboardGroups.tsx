import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Button, Card, Empty, inputCls, PageHeader, Select, Spinner, useToast } from '../components/ui'
import { errMsg, supabase } from '../lib/supabase'

interface Sub {
  name: string
  products: number
  categories: string[]
  tracked: boolean
}

/** Settings: which subcategories the dashboard adds up as groups (90 Long, 100 Lining…). */
export default function DashboardGroups() {
  const toast = useToast()
  const [rows, setRows] = useState<Sub[] | null>(null)
  const [err, setErr] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () =>
    supabase.rpc('subcategory_list').then(({ data, error }) => {
      if (error) return setErr(errMsg(error))
      const r = (data ?? []) as Sub[]
      setRows(r)
      setPicked(new Set(r.filter((x) => x.tracked).map((x) => x.name)))
    })
  useEffect(() => {
    load()
  }, [])

  const cats = useMemo(() => [...new Set((rows ?? []).flatMap((r) => r.categories))].sort(), [rows])
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (rows ?? []).filter((r) => (!t || r.name.toLowerCase().includes(t)) && (!cat || r.categories.includes(cat)))
  }, [rows, q, cat])
  const saved = new Set((rows ?? []).filter((x) => x.tracked).map((x) => x.name))
  const changed = picked.size !== saved.size || [...picked].some((n) => !saved.has(n))

  const toggle = (n: string) =>
    setPicked((p) => {
      const s = new Set(p)
      if (s.has(n)) s.delete(n)
      else s.add(n)
      return s
    })
  const setAll = (on: boolean) =>
    setPicked((p) => {
      const s = new Set(p)
      for (const r of shown) {
        if (on) s.add(r.name)
        else s.delete(r.name)
      }
      return s
    })

  const save = async () => {
    setBusy(true)
    const { error } = await supabase.rpc('set_dashboard_groups', { p_names: [...picked] })
    setBusy(false)
    if (error) return toast(errMsg(error), false)
    toast(`Dashboard tracks ${picked.size} group${picked.size === 1 ? '' : 's'}`)
    load()
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Dashboard groups"
        subtitle="Tick the subcategories to track. The dashboard adds up the stock of every product that has it (90 Long = OPEX LONG 90 + LEHAR LONG 90 + …)."
        actions={
          <Button onClick={save} loading={busy} disabled={!changed || rows === null}>
            Save
          </Button>
        }
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search subcategory" className={`${inputCls} pl-9`} />
        </div>
        <Select value={cat} onChange={(e) => setCat(e.target.value)} className="sm:w-56" aria-label="Category">
          <option value="">All categories</option>
          {cats.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </div>
      <Card className="overflow-hidden">
        {err ? (
          <p className="p-4 text-sm text-red-600">{err.includes('subcategory_list') ? 'Run supabase/018_categories.sql in Supabase first.' : err}</p>
        ) : rows === null ? (
          <Spinner />
        ) : shown.length === 0 ? (
          <Empty>No subcategories{q || cat ? ' match' : ' yet'}.</Empty>
        ) : (
          <>
            <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-500">
              <span>
                {picked.size} tracked · {shown.length} shown
              </span>
              <button className="ml-auto text-indigo-600 hover:underline" onClick={() => setAll(true)}>
                Tick shown
              </button>
              <button className="text-indigo-600 hover:underline" onClick={() => setAll(false)}>
                Untick shown
              </button>
            </div>
            <ul className="divide-y divide-slate-100">
              {shown.map((r) => (
                <li key={r.name}>
                  <label className="flex cursor-pointer items-center gap-3 px-4 py-2 text-sm hover:bg-slate-50">
                    <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={picked.has(r.name)} onChange={() => toggle(r.name)} />
                    <span className="font-medium text-slate-800">{r.name}</span>
                    <span className="text-xs text-slate-400">{r.categories.join(', ')}</span>
                    <span className="ml-auto text-xs text-slate-500">
                      {r.products} product{r.products === 1 ? '' : 's'}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  )
}
