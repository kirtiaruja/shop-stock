import { openBill } from './BillModals'
import { PAYMENT_EVENT } from './QuickPayment'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Download, Pencil, Phone, Plus, Search, Trash2, Wallet, X } from 'lucide-react'
import { supabase, errMsg, type Balance, type Customer, type PartyKind } from '../lib/supabase'
import { usePermissions } from '../lib/auth'
import { money } from '../lib/format'
import { downloadSheet } from '../lib/excel'
import { PartyForm } from './CustomerPicker'
import PaymentModal from './PaymentModal'
import { Button, Card, Empty, PageHeader, Spinner, inputCls, useToast } from './ui'

interface Txn {
  key: string
  type: string
  number: string
  at: string
  total: number
  balance: number | null
  purchaseId: number | null
  note: string | null
}

const dt = (s: string) => {
  const d = new Date(s)
  return `${d.toLocaleDateString('en-GB')}, ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }).toUpperCase()}`
}

const CFG = {
  supplier: {
    title: 'Suppliers', one: 'supplier', table: 'suppliers', balKind: 'purchase', billTable: 'purchases', partyCol: 'supplier_id',
    dir: 'out', billType: 'Purchase', payType: 'Payment-Out', owe: 'to pay', oweTitle: 'To pay', payBtn: 'Pay',
    dueTone: 'text-red-600',
  },
  customer: {
    title: 'Customers', one: 'customer', table: 'customers', balKind: 'sale', billTable: 'sales', partyCol: 'customer_id',
    dir: 'in', billType: 'Sale', payType: 'Payment-In', owe: 'to receive', oweTitle: 'To receive', payBtn: 'Receive',
    dueTone: 'text-emerald-700',
  },
} as const

/** Customers / suppliers: list with balance on the left, the selected party's bills and payments on the right. */
export function PartyLedger({ kind }: { kind: PartyKind }) {
  const c = CFG[kind]
  const { isAdmin } = usePermissions()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const selId = Number(params.get('id')) || null

  const [list, setList] = useState<Customer[]>([])
  const [dues, setDues] = useState<Map<number, number>>(new Map())
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [txns, setTxns] = useState<Txn[]>([])
  const [txLoading, setTxLoading] = useState(false)
  const [tq, setTq] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Customer | null>(null)
  const [paying, setPaying] = useState(false)

  const loadList = useCallback(async () => {
    const [{ data, error }, bal] = await Promise.all([
      supabase.from(c.table).select('*').order('name'),
      supabase.rpc('party_balances', { p_kind: c.balKind }),
    ])
    if (error) toast(error.message, false)
    setList((data ?? []) as Customer[])
    setDues(new Map(((bal.data ?? []) as Balance[]).map((b) => [b.party_id, Number(b.due)])))
    setLoading(false)
  }, [toast, c])

  const loadTxns = useCallback(
    async (id: number) => {
      setTxLoading(true)
      const [pu, pay] = await Promise.all([
        kind === 'supplier'
          ? supabase.from('purchases').select('id, invoice_no, created_at, total, due_amount, is_opening, note').eq('supplier_id', id)
          : supabase.from('sales').select('id, created_at, total, due_amount, is_opening, note').eq('customer_id', id),
        supabase.from('payments').select('id, amount, mode, created_at, purchase_id, sale_id, note').eq(c.partyCol, id).eq('direction', c.dir),
      ])
      if (pu.error || pay.error) toast(errMsg(pu.error ?? pay.error), false)
      const rows: Txn[] = [
        ...((pu.data ?? []) as { id: number; invoice_no?: string | null; created_at: string; total: number; due_amount: number; is_opening?: boolean; note: string | null }[]).map(
          (p): Txn => ({
            key: `p${p.id}`,
            type: p.is_opening ? 'Opening balance' : c.billType,
            number: p.is_opening ? '' : `#${p.id}${p.invoice_no ? ` · ${p.invoice_no}` : ''}`,
            at: p.created_at,
            total: Number(p.total),
            balance: Number(p.due_amount),
            purchaseId: p.id,
            note: p.note,
          }),
        ),
        ...((pay.data ?? []) as { id: number; amount: number; mode: string; created_at: string; purchase_id: number | null; sale_id: number | null; note: string | null }[]).map(
          (p): Txn => ({
            key: `m${p.id}`,
            type: c.payType,
            number: p.mode,
            at: p.created_at,
            total: Number(p.amount),
            balance: null,
            purchaseId: p.purchase_id ?? p.sale_id,
            note: p.note,
          }),
        ),
      ].sort((a, b) => b.at.localeCompare(a.at))
      setTxns(rows)
      setTxLoading(false)
    },
    [toast, kind, c],
  )

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadList()
  }, [loadList])
  useEffect(() => {
    const again = () => {
      loadList()
      if (selId) loadTxns(selId)
    }
    window.addEventListener(PAYMENT_EVENT, again)
    return () => window.removeEventListener(PAYMENT_EVENT, again)
  }, [loadList, loadTxns, selId])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (selId) loadTxns(selId)
  }, [selId, loadTxns])

  // opened from another page (e.g. Dues) with ?id= → scroll that supplier into view in the list
  useEffect(() => {
    if (selId && list.length) document.querySelector('[role="option"][aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selId, list.length])

  const select = (id: number | null) => {
    setTq('')
    setParams(id ? { id: String(id) } : {}, { replace: !!selId && !!id })
  }
  const sel = list.find((s) => s.id === selId) ?? null
  const selDue = sel ? dues.get(sel.id) ?? 0 : 0

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? list.filter((s) => s.name.toLowerCase().includes(t) || (s.contact ?? '').includes(t)) : list
  }, [list, q])
  const shownTx = useMemo(() => {
    const t = tq.trim().toLowerCase()
    return t ? txns.filter((x) => `${x.type} ${x.number} ${dt(x.at)} ${x.total} ${x.note ?? ''}`.toLowerCase().includes(t)) : txns
  }, [txns, tq])
  const totalDue = [...dues.values()].reduce((a, b) => a + Math.max(0, b), 0)

  const remove = async () => {
    if (!sel || !confirm(`Delete ${c.one} “${sel.name}”? Their old bills stay.`)) return
    const { error } = await supabase.from(c.table).delete().eq('id', sel.id)
    if (error) return toast(errMsg(error), false)
    toast(`${c.one[0].toUpperCase()}${c.one.slice(1)} deleted`)
    select(null)
    loadList()
  }

  const exportTx = () =>
    sel &&
    downloadSheet(
      txns.map((x) => ({ Type: x.type, Number: x.number, Date: dt(x.at), Total: x.total, Balance: x.balance ?? '', Note: x.note ?? '' })),
      'Transactions',
      `${sel.name.replace(/[^\w\- ]+/g, '').trim() || c.one}-transactions.xlsx`,
    )

  return (
    <div className="space-y-4">
      <PageHeader
        title={c.title}
        subtitle={`${list.length} ${c.one}s${totalDue > 0 ? ` · ${money(totalDue)} ${c.owe}` : ''}`}
        actions={
          <Button
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
            }}
          >
            <Plus className="h-4 w-4" /> Add {c.one}
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        {/* ---------- list ---------- */}
        <Card className={`flex flex-col overflow-hidden lg:max-h-[calc(100vh-12rem)] ${sel ? 'hidden lg:flex' : ''}`}>
          <div className="border-b border-slate-100 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${c.one}`} className={`${inputCls} rounded-full pl-9 pr-8`} aria-label={`Search ${c.one}`} />
              {q && (
                <button onClick={() => setQ('')} className="absolute right-2 top-2 rounded p-0.5 text-slate-400 hover:text-slate-600" aria-label="Clear search">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-[1fr_auto] border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Party name</span>
            <span>Amount</span>
          </div>
          {loading ? (
            <Spinner />
          ) : shown.length === 0 ? (
            <Empty>{q ? 'No match.' : `No ${c.one}s yet.`}</Empty>
          ) : (
            <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto" role="listbox" aria-label={c.title}>
              {shown.map((s) => {
                const due = dues.get(s.id) ?? 0
                const on = s.id === selId
                return (
                  <li key={s.id}>
                    <button
                      onClick={() => select(s.id)}
                      role="option"
                      aria-selected={on}
                      className={`grid w-full grid-cols-[1fr_auto_auto] items-center gap-2 px-4 py-3 text-left text-sm ${on ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}
                    >
                      <span className={`truncate font-medium uppercase ${on ? 'text-indigo-800' : 'text-slate-800'}`}>{s.name}</span>
                      <span className={`font-medium ${due > 0 ? c.dueTone : due < 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {due < 0 ? `Adv ${money(-due)}` : money(due)}
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-300 lg:hidden" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="flex justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-sm">
            <span className="text-slate-500">Total {c.owe}</span>
            <span className={`font-semibold ${c.dueTone}`}>{money(totalDue)}</span>
          </div>
        </Card>

        {/* ---------- selected supplier ---------- */}
        <div className={`min-w-0 space-y-4 ${sel ? '' : 'hidden lg:block'}`}>
          {!sel ? (
            <Card className="p-10 text-center text-sm text-slate-500">Select a {c.one} to see their {kind === 'supplier' ? 'purchases' : 'bills'} and payments.</Card>
          ) : (
            <>
              <Card className="flex flex-wrap items-center gap-3 p-4">
                <button onClick={() => select(null)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Back to list">
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-lg font-semibold uppercase text-slate-800">{sel.name}</h2>
                    <button
                      onClick={() => {
                        setEditing(sel)
                        setFormOpen(true)
                      }}
                      className="rounded p-1 text-indigo-600 hover:bg-indigo-50"
                      aria-label={`Edit ${c.one}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 text-sm">
                    {sel.contact ? (
                      <a href={`tel:${sel.contact}`} className="inline-flex items-center gap-1 text-slate-500 hover:text-indigo-600">
                        <Phone className="h-3.5 w-3.5" /> {sel.contact}
                      </a>
                    ) : (
                      <span className="text-slate-400">No phone</span>
                    )}
                    <span className={selDue > 0 ? `font-semibold ${c.dueTone}` : selDue < 0 ? 'font-semibold text-emerald-700' : 'text-slate-500'}>
                      {selDue > 0 ? `${c.oweTitle}: ${money(selDue)}` : selDue < 0 ? `Advance paid: ${money(-selDue)}` : 'No dues'}
                    </span>
                  </div>
                </div>
                {(selDue > 0 || kind === 'supplier') && (
                  <Button onClick={() => setPaying(true)}>
                    <Wallet className="h-4 w-4" /> {c.payBtn}
                  </Button>
                )}
                {isAdmin && (
                  <button onClick={remove} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${c.one}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </Card>

              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
                  <h3 className="mr-auto font-semibold text-slate-800">Transactions</h3>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
                    <input value={tq} onChange={(e) => setTq(e.target.value)} placeholder="Search" className={`${inputCls} w-40 py-1.5 pl-8`} aria-label="Search transactions" />
                  </div>
                  <Button variant="secondary" className="py-1.5" onClick={exportTx} disabled={!txns.length} title="Download Excel">
                    <Download className="h-4 w-4" /> Excel
                  </Button>
                </div>

                <div className="hidden grid-cols-[8rem_minmax(7rem,1fr)_10rem_7.5rem_7.5rem_1rem] gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid">
                  <span>Type</span>
                  <span>Number</span>
                  <span>Date</span>
                  <span className="text-right">Total</span>
                  <span className="text-right">Balance</span>
                  <span />
                </div>
                {txLoading ? (
                  <Spinner />
                ) : shownTx.length === 0 ? (
                  <Empty>{tq ? 'No match.' : `No ${kind === 'supplier' ? 'purchases' : 'bills'} or payments yet.`}</Empty>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {shownTx.map((x) => {
                      const open = x.purchaseId ? () => openBill(kind === 'supplier' ? 'purchase' : 'sale', x.purchaseId!) : undefined
                      return (
                        <li key={x.key}>
                          <button
                            onClick={open}
                            disabled={!open}
                            className="grid w-full grid-cols-2 gap-x-2 gap-y-0.5 px-4 py-3 text-left text-sm odd:bg-white even:bg-slate-50/60 enabled:hover:bg-indigo-50/50 md:grid-cols-[8rem_minmax(7rem,1fr)_10rem_7.5rem_7.5rem_1rem] md:items-center"
                            title={x.note ?? undefined}
                          >
                            <span className={`font-medium ${x.type === c.payType ? (kind === 'supplier' ? 'text-red-600' : 'text-emerald-700') : x.type === 'Opening balance' ? 'text-amber-700' : 'text-slate-800'}`}>
                              {x.type}
                            </span>
                            <span className="order-3 truncate text-slate-500 md:order-none">{x.number}</span>
                            <span className="order-4 text-xs text-slate-500 md:order-none md:text-sm md:text-slate-700">{dt(x.at)}</span>
                            <span className="text-right font-medium md:font-normal">{money(x.total)}</span>
                            <span className={`order-5 text-right md:order-none ${x.balance ? `font-medium ${c.dueTone}` : 'text-slate-400'}`}>
                              {x.balance === null ? '' : <><span className="text-xs text-slate-400 md:hidden">Balance </span>{money(x.balance)}</>}
                            </span>
                            <span className="hidden justify-self-end text-slate-300 md:block">{open && <ChevronRight className="h-4 w-4" />}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </Card>
            </>
          )}
        </div>
      </div>

      <PartyForm
        kind={kind}
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false)
          loadList()
        }}
      />
      <PaymentModal
        open={paying}
        kind={c.balKind}
        party={sel ? { id: sel.id, name: sel.name } : null}
        onClose={() => setPaying(false)}
        onDone={() => {
          setPaying(false)
          loadList()
          if (selId) loadTxns(selId)
        }}
      />
    </div>
  )
}
