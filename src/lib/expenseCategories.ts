import { useCallback, useEffect, useState } from 'react'
import { supabase, errMsg } from './supabase'

export interface ExpenseCategory {
  id: number
  name: string
  sort: number
}

/** Shown until the list loads, or if 025_expense_categories.sql hasn't been run yet. */
const FALLBACK = ['Tea & snacks', 'Rent', 'Staff salary', 'Electricity', 'Carry bags', 'Transport', 'Repairs'].map((name, i) => ({ id: -1 - i, name, sort: i }))
const EVENT = 'stockpilot-expense-categories'
/** The Expenses page listens for this to reload (expense added, category renamed). */
export const EXPENSE_EVENT = 'stockpilot-expense'
let cache: ExpenseCategory[] | null = null
let loading: Promise<void> | null = null

async function fetchAll() {
  const { data, error } = await supabase.from('expense_categories').select('id,name,sort').order('sort').order('name')
  cache = error ? FALLBACK : ((data ?? []) as ExpenseCategory[])
  window.dispatchEvent(new Event(EVENT))
}

/** One shared list for the Expenses page and the top bar's quick window. */
export function useExpenseCategories() {
  const [list, setList] = useState<ExpenseCategory[]>(cache ?? FALLBACK)

  useEffect(() => {
    const on = () => setList(cache ?? FALLBACK)
    window.addEventListener(EVENT, on)
    if (!cache && !loading) loading = fetchAll().finally(() => (loading = null))
    return () => window.removeEventListener(EVENT, on)
  }, [])

  const reload = useCallback(() => fetchAll(), [])

  /** returns an error message, or null when it worked */
  const add = useCallback(async (name: string) => {
    const n = name.trim()
    if (!n) return 'Enter a name'
    if ((cache ?? []).some((c) => c.name.toLowerCase() === n.toLowerCase())) return null
    const { error } = await supabase.from('expense_categories').insert({ name: n })
    if (error) return error.code === '23505' ? null : errMsg(error)
    await fetchAll()
    return null
  }, [])

  const rename = useCallback(async (id: number, name: string) => {
    const { error } = await supabase.rpc('rename_expense_category', { p_id: id, p_name: name })
    if (error) return errMsg(error)
    await fetchAll()
    window.dispatchEvent(new Event(EXPENSE_EVENT)) // old expenses now show the new name
    return null
  }, [])

  const remove = useCallback(async (id: number) => {
    const { error } = await supabase.from('expense_categories').delete().eq('id', id)
    if (error) return errMsg(error)
    await fetchAll()
    return null
  }, [])

  return { categories: list, reload, add, rename, remove }
}
