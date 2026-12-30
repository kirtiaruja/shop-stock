/* eslint-disable react-refresh/only-export-components */
import { useRef, useState } from 'react'
import { Settings2 } from 'lucide-react'
import { supabase, errMsg } from '../lib/supabase'
import { usePermissions } from '../lib/auth'
import { money } from '../lib/format'
import { Button, Field, Input, useToast } from './ui'
import { EXPENSE_EVENT, useExpenseCategories } from '../lib/expenseCategories'
export { EXPENSE_EVENT }
import ExpenseCategories from './ExpenseCategories'

export const EXPENSE_PAID_BY = ['Cash', 'UPI', 'Bank', 'Card']

/** yyyy-mm-dd in the phone's own time (India), not UTC */
export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

interface Props {
  /** date new entries get (managers can change it) */
  date?: string
  autoFocus?: boolean
  onSaved?: () => void
}

/** Add-expense form — on the Expenses page and in the top bar's quick window. */
export default function ExpenseForm({ date, autoFocus, onSaved }: Props) {
  const { isManager } = usePermissions()
  const toast = useToast()
  const today = isoDate(new Date())
  const [amount, setAmount] = useState('')
  const { categories, add } = useExpenseCategories()
  const [picked, setPicked] = useState('')
  const [manage, setManage] = useState(false)
  const [paidBy, setPaidBy] = useState('Cash')
  const [note, setNote] = useState('')
  const [spentOn, setSpentOn] = useState<string | null>(null) // null → follow `date`
  const [repeat, setRepeat] = useState(false)
  const [busy, setBusy] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const day = spentOn ?? (date && date < today ? date : today)
  const cats = categories.map((c) => c.name)
  // renamed or deleted since it was picked → first one
  const category = cats.includes(picked) ? picked : (cats[0] ?? '')
  const setCategory = setPicked

  const save = async () => {
    const a = Number(amount)
    if (!(a > 0)) return toast('Enter an amount above 0', false)
    if (!category) return toast('Pick a category', false)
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

  const newCategory = async () => {
    const name = prompt('New category name')?.trim()
    if (!name) return
    const err = await add(name)
    if (err) return toast(err, false)
    setCategory(cats.find((c) => c.toLowerCase() === name.toLowerCase()) ?? name)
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
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs font-medium text-slate-600">Category</span>
          {isManager && (
            <button type="button" onClick={() => setManage(true)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-indigo-600 hover:bg-indigo-50">
              <Settings2 className="h-3.5 w-3.5" /> Edit categories
            </button>
          )}
        </div>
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
      {isManager && <ExpenseCategories open={manage} onClose={() => setManage(false)} />}
      {!isManager && <p className="text-xs text-slate-500">You can add today’s expenses and delete your own entries from today.</p>}
    </div>
  )
}
