import { useState } from 'react'
import { Check, Pencil, Trash2, X } from 'lucide-react'
import { useExpenseCategories, type ExpenseCategory } from '../lib/expenseCategories'
import { Button, Input, Modal, useToast } from './ui'

/** Add, rename and delete expense categories (Admin / Co-admin). */
export default function ExpenseCategories({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { categories, add, rename, remove } = useExpenseCategories()
  const toast = useToast()
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [fresh, setFresh] = useState('')
  const [busy, setBusy] = useState(false)

  const run = async (job: Promise<string | null>, ok: string) => {
    setBusy(true)
    const err = await job
    setBusy(false)
    if (err) {
      toast(err, false)
      return false
    }
    toast(ok)
    return true
  }

  const saveRename = async (c: ExpenseCategory) => {
    const n = draft.trim()
    if (!n || n === c.name) return setEditing(null)
    if (await run(rename(c.id, n), `Renamed to ${n} — old expenses updated too`)) setEditing(null)
  }

  const del = (c: ExpenseCategory) => {
    if (!confirm(`Delete category "${c.name}"? Expenses already saved keep this name.`)) return
    run(remove(c.id), `${c.name} deleted`)
  }

  const addNew = async () => {
    if (!fresh.trim()) return
    if (await run(add(fresh), `${fresh.trim()} added`)) setFresh('')
  }

  return (
    <Modal open={open} onClose={onClose} title="Expense categories">
      <div className="space-y-3">
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {categories.map((c) => (
            <li key={c.id} className="flex items-center gap-2 px-3 py-2">
              {editing === c.id ? (
                <>
                  <Input
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveRename(c)
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        setEditing(null)
                      }
                    }}
                    aria-label="Category name"
                    className="py-1.5"
                  />
                  <button disabled={busy} onClick={() => saveRename(c)} className="rounded-lg p-2 text-emerald-700 hover:bg-emerald-50" aria-label="Save name">
                    <Check className="h-4 w-4" />
                  </button>
                  <button onClick={() => setEditing(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Cancel">
                    <X className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <>
                  <span className="flex-1 text-sm text-slate-800">{c.name}</span>
                  <button
                    disabled={c.id < 0}
                    onClick={() => {
                      setEditing(c.id)
                      setDraft(c.name)
                    }}
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                    aria-label={`Rename ${c.name}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button disabled={busy || c.id < 0} onClick={() => del(c)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30" aria-label={`Delete ${c.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        {categories.some((c) => c.id < 0) && <p className="text-xs text-amber-700">Run 025_expense_categories.sql in Supabase to save and edit categories.</p>}
        <div className="flex gap-2">
          <Input value={fresh} onChange={(e) => setFresh(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNew()} placeholder="New category name" aria-label="New category name" />
          <Button onClick={addNew} loading={busy} disabled={!fresh.trim()}>
            Add
          </Button>
        </div>
        <p className="text-xs text-slate-500">Renaming also changes the name on old expenses and monthly repeats.</p>
      </div>
    </Modal>
  )
}
