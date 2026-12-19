import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Repeat, Trash2 } from 'lucide-react'
import { supabase, errMsg } from '../lib/supabase'
import { useAuth, usePermissions } from '../lib/auth'
import { money, round2 } from '../lib/format'
import { Button, Card, Empty, PageHeader, Spinner, useToast } from '../components/ui'
import ExpenseForm, { EXPENSE_EVENT, EXPENSE_PAID_BY as PAID_BY, isoDate as iso } from '../components/ExpenseForm'

interface Expense {
  id: number
  spent_on: string
  category: string
  amount: number
  paid_by: string
  note: string | null
  recurring_id: number | null
  created_by: string | null
  created_at: string
}
interface Rule {
  id: number
  category: string
  amount: number
  paid_by: string
  note: string | null
  day_of_month: number
  active: boolean
}
interface Summary {
  sales: number
  bills: number
  profit: number
  expenses: number
  net: number
}

const TONES: Record<string, string> = {
  'Tea & snacks': 'bg-amber-100 text-amber-800',
  Rent: 'bg-indigo-100 text-indigo-700',
  'Staff salary': 'bg-violet-100 text-violet-700',
  Electricity: 'bg-yellow-100 text-yellow-800',
  'Carry bags': 'bg-sky-100 text-sky-700',
  Transport: 'bg-emerald-100 text-emerald-700',
  Repairs: 'bg-red-100 text-red-700',
}
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`
const tone = (c: string) => TONES[c] ?? 'bg-slate-100 text-slate-700'

const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const monthRange = (s: string) => {
  const d = parse(s)
  return [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))]
}
const dayLabel = (s: string) => parse(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const monthLabel = (s: string) => parse(s).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })

export default function Expenses() {
  const { isManager } = usePermissions()
  const { profile } = useAuth()
  const toast = useToast()
  const today = iso(new Date())
  const [mode, setMode] = useState<'day' | 'month'>('day')
  const [date, setDate] = useState(today)
  const [rows, setRows] = useState<Expense[]>([]) // the whole month of `date`
  const [summary, setSummary] = useState<Summary | null>(null)
  const [monthSummary, setMonthSummary] = useState<Summary | null>(null)
  const [rules, setRules] = useState<Rule[]>([])
  const [loading, setLoading] = useState(true)
  const [recurringDone, setRecurringDone] = useState(false)

  const [mFrom, mTo] = monthRange(date)
  const [from, to] = mode === 'day' ? [date, date] : [mFrom, mTo]

  const load = useCallback(async () => {
    setLoading(true)
    const ex = await supabase.from('expenses').select('*').gte('spent_on', mFrom).lte('spent_on', mTo).order('spent_on', { ascending: false }).order('created_at', { ascending: false })
    if (ex.error) toast(errMsg(ex.error), false)
    setRows((ex.data ?? []) as Expense[])
    if (isManager) {
      const [s, ms, r] = await Promise.all([
        supabase.rpc('expense_summary', { p_from: from, p_to: to }),
        supabase.rpc('expense_summary', { p_from: mFrom, p_to: mTo }),
        supabase.from('recurring_expenses').select('*').eq('active', true).order('day_of_month'),
      ])
      if (s.error) toast(errMsg(s.error), false)
      setSummary((s.data as Summary) ?? null)
      setMonthSummary((ms.data as Summary) ?? null)
      setRules((r.data ?? []) as Rule[])
    }
    setLoading(false)
  }, [mFrom, mTo, from, to, isManager, toast])

  // monthly rules (rent, salary) are added once their day comes — then load
  useEffect(() => {
    if (!isManager || recurringDone) return
    supabase.rpc('apply_recurring_expenses').then(({ data }) => {
      if (Number(data) > 0) toast(`Added ${data} monthly expense${Number(data) > 1 ? 's' : ''} for this month`)
      setRecurringDone(true)
    })
  }, [isManager, recurringDone, toast])

  useEffect(() => {
    if (isManager && !recurringDone) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load, isManager, recurringDone])

  // added from the top bar's quick window (or the form below)
  useEffect(() => {
    window.addEventListener(EXPENSE_EVENT, load)
    return () => window.removeEventListener(EXPENSE_EVENT, load)
  }, [load])

  const shown = mode === 'day' ? rows.filter((r) => r.spent_on === date) : rows
  const shownTotal = round2(shown.reduce((s, r) => s + Number(r.amount), 0))
  const byMode = (list: Expense[], m: string) => round2(list.filter((r) => r.paid_by === m).reduce((s, r) => s + Number(r.amount), 0))
  const byCategory = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows) m.set(r.category, (m.get(r.category) ?? 0) + Number(r.amount))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [rows])
  const monthTotal = round2(byCategory.reduce((s, [, v]) => s + v, 0))
  const usedCats = useMemo(() => [...new Set(rows.map((r) => r.category))], [rows])

  /** show another day / month; new entries default to that day */
  const goTo = (d: string) => {
    setDate(d)
  }

  const step = (n: number) => {
    const d = parse(date)
    if (mode === 'day') d.setDate(d.getDate() + n)
    else d.setMonth(d.getMonth() + n, 1)
    const next = iso(d)
    goTo(mode === 'month' && next.slice(0, 7) === today.slice(0, 7) ? today : next)
  }

  const remove = async (r: Expense) => {
    if (!confirm(`Delete ${money(r.amount)} (${r.category})?`)) return
    const { error } = await supabase.from('expenses').delete().eq('id', r.id)
    if (error) return toast(errMsg(error), false)
    toast('Expense deleted')
    load()
  }

  const stopRule = async (r: Rule) => {
    if (!confirm(`Stop adding ${r.category} (${money(r.amount)}) every month? Entries already added stay.`)) return
    const { error } = await supabase.from('recurring_expenses').update({ active: false }).eq('id', r.id)
    if (error) return toast(errMsg(error), false)
    toast('Monthly expense stopped')
    load()
  }

  const canDelete = (r: Expense) => isManager || (r.created_by === profile?.id && r.spent_on === today)
  return (
    <div className="space-y-4">
      <PageHeader
        title="Daily expenses"
        subtitle="Shop costs like rent, tea and salary — and what is left after them."
        actions={
          <>
            <div className="flex rounded-lg border border-slate-300 bg-white p-0.5 text-sm">
              {(['day', 'month'] as const).map((m) => (
                <button key={m} onClick={() => setMode(m)} className={`rounded-md px-3 py-1.5 ${mode === m ? 'bg-slate-900 font-semibold text-white' : 'text-slate-600'}`}>
                  {m === 'day' ? 'Day' : 'Month'}
                </button>
              ))}
            </div>
            <div className="flex items-center rounded-lg border border-slate-300 bg-white">
              <button className="p-2 text-slate-500" onClick={() => step(-1)} aria-label={mode === 'day' ? 'Previous day' : 'Previous month'}>
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-36 text-center text-sm font-semibold">{mode === 'day' ? dayLabel(date) : monthLabel(date)}</span>
              <button className="p-2 text-slate-500" onClick={() => step(1)} aria-label={mode === 'day' ? 'Next day' : 'Next month'}>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            {date !== today && (
              <Button variant="secondary" onClick={() => goTo(today)}>
                Today
              </Button>
            )}
            <Button
              onClick={() => {
                const el = document.getElementById('expense-amount')
                el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                el?.focus()
              }}
            >
              <Plus className="h-4 w-4" /> Add expense
            </Button>
          </>
        }
      />

      {/* totals */}
      {isManager ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={mode === 'day' ? 'Sales today' : 'Sales this month'} value={money(summary?.sales)} sub={`${summary?.bills ?? 0} bills`} />
          <Stat label="Profit on bills" value={money(summary?.profit)} sub={summary && summary.sales > 0 ? `${round2((summary.profit / summary.sales) * 100)}% margin` : ' '} valueCls="text-emerald-700" />
          <Stat label="Expenses" value={`−${money(shownTotal)}`} sub={`${shown.length} entries`} valueCls="text-red-700" />
          <div className={`rounded-xl border p-4 ${summary && summary.net < 0 ? 'border-red-200 bg-red-50' : 'border-emerald-200 bg-emerald-50'}`}>
            <div className="text-sm font-medium text-slate-700">Net profit</div>
            <div className={`mt-0.5 text-2xl font-bold ${summary && summary.net < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{money(summary?.net)}</div>
            <div className="text-xs text-slate-600">Bill profit − expenses</div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Stat label={mode === 'day' ? 'Your expenses today' : 'Your expenses this month'} value={money(shownTotal)} sub={`${shown.length} entries`} valueCls="text-red-700" />
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[22rem_1fr]">
        {/* quick add */}
        <Card className="space-y-4 p-4">
          <h2 className="font-semibold text-slate-900">Quick add</h2>
          <ExpenseForm key={date} date={date} moreCategories={usedCats} />
        </Card>

        {/* list */}
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <h2 className="font-semibold text-slate-900">{mode === 'day' ? (date === today ? 'Today’s expenses' : `Expenses on ${dayLabel(date)}`) : `Expenses in ${monthLabel(date)}`}</h2>
            {shown.length > 0 && (
              <span className="text-sm text-slate-500">
                {PAID_BY.filter((m) => byMode(shown, m) > 0)
                  .map((m) => `${m}: ${money(byMode(shown, m))}`)
                  .join(' · ')}
              </span>
            )}
          </div>
          {loading ? (
            <Spinner />
          ) : !shown.length ? (
            <div className="p-4">
              <Empty>No expenses {mode === 'day' ? 'on this day' : 'this month'} yet.</Empty>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">{mode === 'day' ? 'Time' : 'Date'}</th>
                    <th className="px-4 py-2 text-left font-medium">Category</th>
                    <th className="px-4 py-2 text-left font-medium">Note</th>
                    <th className="px-4 py-2 text-left font-medium">Paid by</th>
                    <th className="px-4 py-2 text-right font-medium">Amount</th>
                    <th className="w-10 px-2 py-2">
                      <span className="sr-only">Delete</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((r) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                        {mode === 'day'
                          ? new Date(r.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
                          : parse(r.spent_on).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone(r.category)}`}>
                          {r.recurring_id && <Repeat className="h-3 w-3" aria-label="Monthly" />}
                          {r.category}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{r.note || <span className="text-slate-400">—</span>}</td>
                      <td className="px-4 py-2.5">{r.paid_by}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold">{money(r.amount)}</td>
                      <td className="px-2 py-2.5 text-right">
                        {canDelete(r) && (
                          <button onClick={() => remove(r)} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Delete expense">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-slate-200">
                  <tr>
                    <td colSpan={4} className="px-4 py-2.5 font-semibold">
                      Total
                    </td>
                    <td className="px-4 py-2.5 text-right text-base font-bold text-red-700">{money(shownTotal)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* month by category */}
      {byCategory.length > 0 && (
        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-slate-900">{monthLabel(date)} by category</h2>
            <span className="text-sm text-slate-600">
              Total <b className="text-red-700">{money(monthTotal)}</b>
              {isManager && monthSummary && (
                <>
                  {' '}
                  · Net profit <b className={monthSummary.net < 0 ? 'text-red-700' : 'text-emerald-700'}>{money(monthSummary.net)}</b>
                </>
              )}
            </span>
          </div>
          <div className="grid grid-cols-[8rem_1fr_6rem] items-center gap-x-3 gap-y-2.5 text-sm">
            {byCategory.map(([c, v]) => (
              <div key={c} className="contents">
                <span className="truncate">{c}</span>
                <div className="h-2.5 rounded-full bg-slate-100">
                  <div className="h-2.5 rounded-full bg-indigo-600" style={{ width: `${Math.max(2, (v / byCategory[0][1]) * 100)}%` }} />
                </div>
                <span className="text-right font-semibold">{money(v)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* monthly rules */}
      {isManager && rules.length > 0 && (
        <Card className="p-4">
          <h2 className="mb-2 flex items-center gap-2 font-semibold text-slate-900">
            <Repeat className="h-4 w-4 text-indigo-600" /> Added every month
          </h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {rules.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <b>{r.category}</b> · {money(r.amount)} · {r.paid_by}
                  <span className="text-slate-500"> · on the {ordinal(r.day_of_month)}{r.note ? ` · ${r.note}` : ''}</span>
                </span>
                <Button variant="ghost" className="py-1 text-red-600" onClick={() => stopRule(r)}>
                  Stop
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}

function Stat({ label, value, sub, valueCls = 'text-slate-900' }: { label: string; value: string; sub?: string; valueCls?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-sm text-slate-500">{label}</div>
      <div className={`mt-0.5 text-2xl font-bold ${valueCls}`}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  )
}
