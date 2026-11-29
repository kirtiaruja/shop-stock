import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronRight, Download, Plus, Printer, Search } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { usePermissions } from '../lib/auth'
import { money, dateTime } from '../lib/format'
import { downloadSheet } from '../lib/excel'
import { PurchaseBillModal, type PurchaseRow } from '../components/BillModals'
import { Button, Card, Empty, PageHeader, Select, Spinner, useToast } from '../components/ui'

const monthStart = () => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA')
}
const today = () => new Date().toLocaleDateString('en-CA')
const ymd = (d: Date) => d.toLocaleDateString('en-CA')

type Period = 'today' | 'week' | 'month' | 'lastmonth' | 'quarter' | 'year' | 'custom'
const PERIODS: [Period, string][] = [
  ['today', 'Today'],
  ['week', 'This week'],
  ['month', 'This month'],
  ['lastmonth', 'Last month'],
  ['quarter', 'This quarter'],
  ['year', 'This year (Apr–Mar)'],
  ['custom', 'Custom'],
]
/** From / to dates of a period. The year is the Indian financial year (April to March). */
function periodRange(p: Period): [string, string] {
  const n = new Date()
  const y = n.getFullYear()
  const m = n.getMonth()
  switch (p) {
    case 'today':
      return [today(), today()]
    case 'week': {
      const d = new Date(n)
      d.setDate(n.getDate() - ((n.getDay() + 6) % 7)) // Monday
      return [ymd(d), today()]
    }
    case 'lastmonth':
      return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))]
    case 'quarter':
      return [ymd(new Date(y, m - (m % 3), 1)), today()]
    case 'year':
      return [ymd(new Date(m >= 3 ? y : y - 1, 3, 1)), today()]
    default:
      return [monthStart(), today()]
  }
}
// date, party, invoice, payment type, amount, balance due, arrow
const COLS = 'md:grid-cols-[10.5rem_minmax(0,1.6fr)_minmax(0,1fr)_7rem_7.5rem_7.5rem_1rem] print:grid-cols-[6.5rem_minmax(0,1fr)_5rem_3.5rem_5.5rem_5.5rem_0] print:text-[10px] print:py-1'
const dt = (s: string) => {
  const d = new Date(s)
  return `${d.toLocaleDateString('en-GB')}, ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }).toUpperCase()}`
}

export default function Purchases() {
  const { isManager } = usePermissions()
  const nav = useNavigate()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [rows, setRows] = useState<PurchaseRow[]>([])
  const [loading, setLoading] = useState(true)
  const [onlyDue, setOnlyDue] = useState(false)
  const [period, setPeriod] = useState<Period>('month')
  const [search, setSearch] = useState('')
  const id = params.get('id')

  const load = useCallback(async () => {
    setLoading(true)
    let q = supabase.from('purchases').select('*')
    q = onlyDue
      ? q.gt('due_amount', 0)
      : q.gte('created_at', new Date(`${from}T00:00:00`).toISOString()).lte('created_at', new Date(`${to}T23:59:59.999`).toISOString())
    const { data, error } = await q.order('created_at', { ascending: false }).limit(1000)
    if (error) toast(error.message, false)
    setRows((data ?? []) as PurchaseRow[])
    setLoading(false)
  }, [from, to, onlyDue, toast])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const close = () => setParams({})

  const exportRange = async () => {
    const { data, error } = await supabase
      .from('purchases')
      .select('*, purchase_items(*)')
      .gte('created_at', new Date(`${from}T00:00:00`).toISOString())
      .lte('created_at', new Date(`${to}T23:59:59.999`).toISOString())
      .order('created_at')
    if (error) return toast(error.message, false)
    const out = (data as PurchaseRow[]).flatMap((p) =>
      (p.purchase_items ?? []).map((it) => ({
        'Purchase no': p.id,
        Date: dateTime(p.created_at),
        Supplier: p.supplier,
        Invoice: p.invoice_no,
        Item: it.product_name,
        'Item code': it.item_code,
        Qty: Number(it.qty),
        Cost: Number(it.cost),
        'Discount ₹': Number(it.discount_amount ?? 0),
        'Taxable ₹': Number(it.taxable ?? it.line_total),
        'GST %': Number(it.tax_rate ?? 0),
        'GST ₹': Number(it.tax_amount ?? 0),
        Amount: Number(it.line_total),
        'Bill discount ₹': Number(p.bill_discount_amount ?? 0),
        'GST on bill %': Number(p.bill_tax_rate ?? 0),
        'GST on bill ₹': Number(p.bill_tax_amount ?? 0),
        'Purchase total': Number(p.total),
        'Paid': Number(p.paid_amount),
        'Due': Number(p.due_amount),
        'Entered by': p.created_by_name,
      })),
    )
    downloadSheet(out, 'Purchases', `purchases-${from}-to-${to}.xlsx`)
  }

  // search inside the period (party, invoice no., purchase no.)
  const shown = search.trim()
    ? rows.filter((r) => `#${r.id} ${r.supplier ?? ''} ${r.invoice_no ?? ''} ${r.payment_mode}`.toLowerCase().includes(search.trim().toLowerCase()))
    : rows
  const total = shown.reduce((s, r) => s + Number(r.total), 0)
  const due = shown.reduce((s, r) => s + Number(r.due_amount), 0)
  const paid = total - due

  const choosePeriod = (v: Period) => {
    setPeriod(v)
    if (v !== 'custom') {
      const [f, t] = periodRange(v)
      setFrom(f)
      setTo(t)
    }
  }
  const printList = () => {
    document.body.classList.add('printing-list')
    window.print()
    setTimeout(() => document.body.classList.remove('printing-list'), 500)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Purchase bills"
        actions={
          isManager && (
            <Button onClick={() => nav('/purchase/new')}>
              <Plus className="h-4 w-4" /> Add purchase
            </Button>
          )
        }
      />

      {/* period + summary */}
      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:w-48">
          <Select value={onlyDue ? 'due' : period} onChange={(e) => (e.target.value === 'due' ? setOnlyDue(true) : (setOnlyDue(false), choosePeriod(e.target.value as Period)))} aria-label="Period" className="font-semibold">
            {PERIODS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
            <option value="due">Unpaid (any date)</option>
          </Select>
          </div>
          <div className={`flex w-full items-center overflow-hidden rounded-lg border border-slate-300 text-sm sm:w-auto ${onlyDue ? 'opacity-50' : ''}`}>
            <span className="hidden bg-slate-100 px-3 py-2 font-medium text-slate-600 sm:block">Between</span>
            <input
              type="date"
              value={from}
              max={to}
              disabled={onlyDue}
              onChange={(e) => {
                setFrom(e.target.value)
                setPeriod('custom')
              }}
              className="min-w-0 flex-1 px-2 py-1.5 outline-none sm:flex-none"
              aria-label="From"
            />
            <span className="px-1 text-slate-500">To</span>
            <input
              type="date"
              value={to}
              min={from}
              disabled={onlyDue}
              onChange={(e) => {
                setTo(e.target.value)
                setPeriod('custom')
              }}
              className="min-w-0 flex-1 px-2 py-1.5 outline-none sm:flex-none"
              aria-label="To"
            />
          </div>
          <div className="flex w-full gap-2 sm:ml-auto sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none">
            <Button variant="secondary" onClick={exportRange} disabled={!rows.length || onlyDue} title="Download Excel">
              <Download className="h-4 w-4" /> Excel report
            </Button>
            <Button variant="secondary" onClick={printList} disabled={!shown.length} title="Print this list">
              <Printer className="h-4 w-4" /> Print
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-3">
          <div className="rounded-xl bg-emerald-100 px-4 py-3 sm:w-52">
            <div className="text-sm text-emerald-800">Paid</div>
            <div className="text-lg font-bold text-emerald-900 sm:text-xl">{money(paid)}</div>
          </div>
          <span className="hidden text-xl font-bold text-slate-400 sm:block">+</span>
          <div className="rounded-xl bg-sky-100 px-4 py-3 sm:w-52">
            <div className="text-sm text-sky-800">Unpaid</div>
            <div className="text-lg font-bold text-sky-900 sm:text-xl">{money(due)}</div>
          </div>
          <span className="hidden text-xl font-bold text-slate-400 sm:block">=</span>
          <div className="col-span-2 rounded-xl bg-amber-100 px-4 py-3 sm:w-52">
            <div className="text-sm text-amber-800">Total</div>
            <div className="text-lg font-bold text-amber-900 sm:text-xl">{money(total)}</div>
          </div>
        </div>
      </Card>

      {/* transactions */}
      <div id="print-list" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="hidden px-4 pt-3 text-xs print:block">
          <div className="text-sm font-bold">Purchase bills</div>
          <div>
            {onlyDue ? 'Unpaid (any date)' : `${new Date(from).toLocaleDateString('en-GB')} to ${new Date(to).toLocaleDateString('en-GB')}`} · Paid {money(paid)} + Unpaid {money(due)} = Total {money(total)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
          <h2 className="mr-auto text-sm font-semibold uppercase tracking-wide text-slate-700">
            Transactions <span className="font-normal normal-case text-slate-500">· {shown.length}</span>
          </h2>
          <div className="relative print:hidden">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search party, invoice no."
              className="w-56 rounded-lg border border-slate-300 py-1.5 pl-8 pr-2 text-sm outline-none focus:border-indigo-500"
              aria-label="Search purchases"
            />
          </div>
        </div>
        <div className={`hidden gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid ${COLS}`}>
          <span>Date</span>
          <span>Party name</span>
          <span>Invoice no.</span>
          <span>Payment type</span>
          <span className="text-right">Amount</span>
          <span className="text-right">Balance due</span>
          <span />
        </div>
        {loading ? (
          <Spinner />
        ) : shown.length === 0 ? (
          <Empty>{search ? 'No match.' : onlyDue ? 'Nothing unpaid. 🎉' : 'No purchases in this period.'}</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map((r) => (
              <li key={r.id}>
                <button
                  onClick={() => setParams({ id: String(r.id) })}
                  className={`grid w-full grid-cols-2 gap-x-3 gap-y-0.5 px-4 py-3 text-left text-sm odd:bg-white even:bg-slate-50/60 hover:bg-indigo-50/60 md:items-center ${COLS}`}
                >
                  <span className="order-3 text-xs text-slate-500 md:order-none md:text-sm md:text-slate-700">{dt(r.created_at)}</span>
                  <span className="min-w-0 truncate font-medium uppercase text-slate-800 print:whitespace-normal">
                    {r.supplier || 'No supplier'}
                    {r.is_opening && <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium normal-case text-amber-800">Opening balance</span>}
                  </span>
                  <span className="order-4 truncate text-xs text-slate-500 md:order-none md:text-sm">
                    {r.is_opening ? '—' : `#${r.id}${r.invoice_no ? ` · ${r.invoice_no}` : ''}`}
                  </span>
                  <span className="order-5 text-xs text-slate-500 md:order-none md:text-sm md:text-slate-700">{r.payment_mode}</span>
                  <span className="text-right font-semibold md:font-normal">{money(r.total)}</span>
                  <span className={`order-6 text-right md:order-none ${Number(r.due_amount) > 0 ? 'font-medium text-red-600' : 'text-emerald-600'}`}>
                    <span className="text-xs text-slate-400 md:hidden">Due </span>
                    {money(r.due_amount)}
                  </span>
                  <ChevronRight className="hidden h-4 w-4 justify-self-end text-slate-300 md:block print:hidden" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <PurchaseBillModal id={id ? Number(id) : null} onClose={close} onChanged={load} />
    </div>
  )
}
