import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search } from 'lucide-react'
import { supabase, type Balance } from '../lib/supabase'
import { money, dateTime } from '../lib/format'
import PaymentModal from './PaymentModal'
import { Empty, Modal, Spinner, inputCls, useToast } from './ui'

/** Pages that show dues listen for this to reload after a payment. */
export const PAYMENT_EVENT = 'stockpilot-payment'

/**
 * Payment in (customer pays you) / Payment out (you pay a supplier), from the top bar:
 * 1. pick the customer / supplier from those with dues  2. pick the bill (or oldest first) and amount.
 */
export default function QuickPayment({ kind, open, onClose }: { kind: 'sale' | 'purchase'; open: boolean; onClose: () => void }) {
  const toast = useToast()
  const [rows, setRows] = useState<Balance[] | null>(null)
  const [q, setQ] = useState('')
  const [party, setParty] = useState<Balance | null>(null)
  const isIn = kind === 'sale'

  useEffect(() => {
    if (!open) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRows(null)
    setQ('')
    setParty(null)
    Promise.all([
      supabase.rpc('party_balances', { p_kind: kind }),
      // suppliers can be paid any time (advance), so list all of them
      kind === 'purchase' ? supabase.from('suppliers').select('id, name, contact').order('name') : Promise.resolve(null),
    ]).then(([bal, sup]) => {
      if (bal.error) toast(bal.error.message, false)
      const list = (bal.data ?? []) as Balance[]
      if (sup?.data) {
        const have = new Set(list.map((r) => r.party_id))
        for (const x of sup.data as { id: number; name: string; contact: string | null }[]) {
          if (!have.has(x.id)) list.push({ party_id: x.id, name: x.name, contact: x.contact, bills: 0, total: 0, paid: 0, due: 0, oldest: null } as unknown as Balance)
        }
      }
      setRows(list)
    })
  }, [open, kind, toast])

  const t = q.trim().toLowerCase()
  const shown = (rows ?? []).filter((r) => !t || r.name.toLowerCase().includes(t) || (r.contact ?? '').includes(t))
  const total = (rows ?? []).reduce((s, r) => s + Math.max(0, Number(r.due)), 0)

  // opened from the top bar: put the windows on the page itself, so the bar's blur effect doesn't clip them
  return createPortal(
    <>
      <Modal open={open && !party} onClose={onClose} title={isIn ? 'Payment in — who is paying?' : 'Payment out — whom are you paying?'}>
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="text-slate-600">{isIn ? 'Total to receive (receivables)' : 'Total to pay (payables)'}</span>
            <span className={`font-semibold ${isIn ? 'text-emerald-700' : 'text-red-600'}`}>{money(total)}</span>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={isIn ? 'Search customer name or phone' : 'Search supplier name or phone'}
              className={`${inputCls} pl-9`}
              autoFocus
              aria-label="Search party"
            />
          </div>
          <div className="max-h-[55vh] overflow-y-auto rounded-lg border border-slate-200">
            {rows === null ? (
              <Spinner />
            ) : shown.length === 0 ? (
              <Empty>{t ? 'No match.' : isIn ? 'No customer owes you anything. 🎉' : 'Nothing to pay. 🎉'}</Empty>
            ) : (
              <ul className="divide-y divide-slate-100">
                {shown.map((r) => (
                  <li key={r.party_id}>
                    <button onClick={() => setParty(r)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-indigo-50/60">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium uppercase text-slate-800">{r.name}</span>
                        <span className="block text-xs text-slate-500">
                          {Number(r.bills) > 0 ? (
                            <>
                              {r.bills} unpaid {isIn ? 'bill' : 'purchase'}
                              {Number(r.bills) > 1 ? 's' : ''} · oldest {dateTime(r.oldest)}
                            </>
                          ) : Number(r.due) < 0 ? (
                            'Advance paid'
                          ) : (
                            'No dues'
                          )}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 font-semibold ${Number(r.due) < 0 ? 'text-emerald-700' : Number(r.due) === 0 ? 'text-slate-400' : isIn ? 'text-emerald-700' : 'text-red-600'}`}
                      >
                        {Number(r.due) < 0 ? `Adv ${money(-Number(r.due))}` : money(r.due)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Modal>

      <PaymentModal
        open={open && !!party}
        kind={kind}
        party={party ? { id: party.party_id, name: party.name } : null}
        onClose={() => setParty(null)}
        onDone={() => {
          window.dispatchEvent(new Event(PAYMENT_EVENT))
          onClose()
        }}
      />
    </>,
    document.body,
  )
}
