/* eslint-disable react-refresh/only-export-components */
import { useMemo, useRef, useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { usePermissions } from '../lib/auth'
import { money } from '../lib/format'
import { Button, Field, Input, useToast } from './ui'

export const EXPENSE_CATEGORIES = ['Tea & snacks', 'Rent', 'Staff salary', 'Electricity', 'Carry bags', 'Transport', 'Repairs']
export const EXPENSE_PAID_BY = ['Cash', 'UPI', 'Bank', 'Card']
/** The Expenses page listens for this to reload after one is added from the top bar. */
export const EXPENSE_EVENT = 'stockpilot-expense'

/** yyyy-mm-dd in the phone's own time (India), not UTC */
export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

interface Props {
  /** date new entries get (managers can change it) */
  date?: string
  /** categories used before, shown after the usual ones */
  moreCategories?: string[]
  autoFocus?: boolean
  onSaved?: () => void
}

/** Add-expense form — on the Expenses page and in the top bar's quick window. */
export default function ExpenseForm({ date, moreCategories = [], autoFocus, onSaved }: Props) {
  const { isManager } = usePermissions()
  const toast = useToast()
  const today = isoDate(new Date())
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0])
  const [extraCats, setExtraCats] = useState<string[]>([])
  const [paidBy, setPaidBy] = useState('Cash')
  const [note, setNote] = useState('')
  const [spentOn, setSpentOn] = useState<string | null>(null) // null → follow `date`
  const [repeat, setRepeat] = useState(false)
  const [busy, setBusy] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const day = spentOn ?? (date && date < today ? date : today)
  const cats = useMemo(() => [...new Set([...EXPENSE_CATEGORIES, ...moreCategories, ...extraCats])], [moreCategories, extraCats])

  const save = async () => {
    const a = Number(amount)
    if (!(a > 0)) return toast('Enter an amount above 0', false)
    setBusy(true)
    const { error } = await supabase.rpc('add_expense', {
      p: { amount: a, category, paid_by: paidBy, note, spent_on: isManager ? day : today, repeat: isManager && repeat },
    })
    setBusy(false)
    if (error) return toast(errMsg(error), false)
    toast(`${money(a)} added to ${category}${repeat ? ' · repeats every month' : ''}`)
    setAmount('')
    setNote('')
    setRepeat(false)
    amountRef.current?.focus()
    window.dispatchEvent(new Event(EXPENSE_EVENT))
    onSaved?.()
  }

  const newCategory = () => {
    const name = prompt('New category name')?.trim()
    if (!name) return
    setExtraCats((c) => [...c, name])
    setCategory(name)
  }

  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm ${on ? 'border-indigo-600 bg-indigo-50 font-semibold text-indigo-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`

  return (
    <div className="space-y-4">
      <Field label="Amount">
        <Input
          id="expense-amount"
          ref={amountRef}
          autoFocus={autoFocus}
          type="number"
          inputMode="decimal"
          min={0}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder="₹ 0"
          className="text-xl font-bold"
        />
      </Field>
      <div>
        <span className="mb-1 block text-xs font-medium text-slate-600">Category</span>
        <div className="flex flex-wrap gap-1.5">
          {cats.map((c) => (
            <button key={c} type="button" className={chip(category === c)} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
          <button type="button" className="rounded-full border border-dashed border-slate-400 px-3 py-1.5 text-sm text-slate-600" onClick={newCategory}>
            + New
          </button>
        </div>
      </div>
      <div>
        <span className="mb-1 block text-xs font-medium text-slate-600">Paid by</span>
        <div className="grid grid-cols-4 overflow-hidden rounded-lg border border-slate-300">
          {EXPENSE_PAID_BY.map((m, i) => (
            <button key={m} type="button" onClick={() => setPaidBy(m)} className={`py-2 text-sm ${i ? 'border-l border-slate-300' : ''} ${paidBy === m ? 'bg-slate-900 font-semibold text-white' : 'bg-white text-slate-700'}`}>
              {m}
            </button>
          ))}
        </div>
      </div>
      {isManager && (
        <Field label="Date">
          <Input type="date" value={day} max={today} onChange={(e) => setSpentOn(e.target.value || null)} />
        </Field>
      )}
      <Field label="Note">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional — e.g. tea for staff" />
      </Field>
      {isManager && (
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
          <span>
            <span className="block text-sm font-semibold text-slate-800">Repeat every month</span>
            <span className="block text-xs text-slate-500">Adds it again each month on this date — for rent &amp; salary</span>
          </span>
          <input type="checkbox" className="h-5 w-5 accent-indigo-600" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
        </label>
      )}
      <Button className="w-full py-2.5 text-base" loading={busy} onClick={save}>
        Save expense
      </Button>
      {!isManager && <p className="text-xs text-slate-500">You can add today’s expenses and delete your own entries from today.</p>}
    </div>
  )
}
