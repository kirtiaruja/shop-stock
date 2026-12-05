import { useState } from 'react'
import * as XLSX from 'xlsx'
import { FileSpreadsheet } from 'lucide-react'
import { supabase, errMsg } from '../lib/supabase'
import { money } from '../lib/format'
import { Button, Field, Input, Modal, useToast } from './ui'

interface Row {
  name: string
  phone: string | null
  receivable: number
  payable: number
}

const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/[₹,\s]/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}
const today = () => new Date().toLocaleDateString('en-CA')

/** Read Vyapar's Party Report (Name, Email, Phone No., Receivable Balance, Payable Balance). */
async function readPartyReport(file: File): Promise<Row[]> {
  const wb = XLSX.read(await file.arrayBuffer())
  const ws = wb.Sheets[wb.SheetNames[0]]
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false })
  const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '')
  const hi = grid.findIndex((r) => r.some((c) => norm(c) === 'name'))
  if (hi < 0) throw new Error('Could not find a "Name" column — is this the Vyapar Party Report?')
  const head = grid[hi].map(norm)
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h))
  const cName = col('name', 'partyname')
  const cPhone = col('phoneno', 'phone', 'phonenumber', 'mobile', 'contact')
  const cRec = col('receivablebalance', 'receivable', 'toreceive')
  const cPay = col('payablebalance', 'payable', 'topay')
  if (cRec < 0 && cPay < 0) throw new Error('Could not find "Receivable Balance" / "Payable Balance" columns')
  const rows: Row[] = []
  for (const r of grid.slice(hi + 1)) {
    const name = String(r[cName] ?? '').trim()
    if (!name || /^total$/i.test(name)) continue
    if (r.some((c) => /^total$/i.test(String(c ?? '').trim()))) continue // the "Total" line at the bottom
    const phone = cPhone >= 0 ? String(r[cPhone] ?? '').replace(/[^0-9+]/g, '') || null : null
    rows.push({ name, phone, receivable: cRec >= 0 ? num(r[cRec]) : 0, payable: cPay >= 0 ? num(r[cPay]) : 0 })
  }
  return rows
}

/** Admin: carry over dues from Vyapar as opening balances (no stock change). */
export default function ImportOpening({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [rows, setRows] = useState<Row[]>([])
  const [file, setFile] = useState('')
  const [asOf, setAsOf] = useState(today)
  const [busy, setBusy] = useState(false)
  /** also add parties with ₹0 as customers (name + mobile) */
  const [withZero, setWithZero] = useState(true)

  const pick = async (f: File | undefined) => {
    if (!f) return
    try {
      setRows(await readPartyReport(f))
      setFile(f.name)
    } catch (e) {
      toast(errMsg(e), false)
    }
  }
  const withDue = rows.filter((r) => r.payable > 0 || r.receivable > 0)
  const noDue = rows.filter((r) => !(r.payable > 0 || r.receivable > 0))
  const toPay = rows.reduce((s, r) => s + r.payable, 0)
  const toGet = rows.reduce((s, r) => s + r.receivable, 0)

  const run = async () => {
    setBusy(true)
    const parts: string[] = []
    if (withDue.length) {
      const { data, error } = await supabase.rpc('import_opening_balances', { p_rows: withDue, p_as_of: asOf })
      if (error) {
        setBusy(false)
        return toast(errMsg(error), false)
      }
      const d = data as { suppliers: number; customers: number; to_pay: number; to_receive: number; updated: number }
      parts.push(
        `Opening balances saved: ${d.suppliers} suppliers (${money(d.to_pay)} to pay), ${d.customers} customers (${money(d.to_receive)} to receive)` +
          (d.updated ? ` · ${d.updated} updated` : ''),
      )
    }
    if (withZero && noDue.length) {
      const { data, error } = await supabase.rpc('import_party_contacts', { p_rows: noDue })
      if (error) {
        setBusy(false)
        return toast(
          error.message.includes('import_party_contacts') ? 'Run supabase/020_import_contacts.sql in Supabase first' : errMsg(error),
          false,
        )
      }
      const c = data as { added: number; phones_filled: number }
      parts.push(`${c.added} more customers added` + (c.phones_filled ? `, ${c.phones_filled} mobiles filled in` : ''))
    }
    setBusy(false)
    toast(parts.join(' · '))
    setRows([])
    setFile('')
    onDone()
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title="Import opening balances" wide>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          From Vyapar: <b>Reports → Party Report → Excel</b>. Each party's balance is added as one <b>"Opening balance"</b> entry on their account — no
          stock changes. Parties not in StockPilot yet are added with their mobile number. Importing again updates the amounts instead of adding them
          twice.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Party Report (Excel)">
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 hover:border-indigo-400">
              <FileSpreadsheet className="h-4 w-4" />
              <span className="truncate">{file || 'Choose file…'}</span>
              <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => pick(e.target.files?.[0])} aria-label="Party Report file" />
            </label>
          </Field>
          <Field label="Balances as of" hint="The day you stop using Vyapar">
            <Input type="date" value={asOf} max={today()} onChange={(e) => setAsOf(e.target.value)} aria-label="Balances as of" />
          </Field>
        </div>

        {rows.length > 0 && (
          <>
            <div className="grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-xs text-slate-500">Parties with a balance</div>
                <div className="font-semibold">{withDue.length}</div>
              </div>
              <div className="rounded-lg bg-amber-50 p-2">
                <div className="text-xs text-amber-700">To pay (suppliers)</div>
                <div className="font-semibold text-amber-800">{money(toPay)}</div>
              </div>
              <div className="rounded-lg bg-emerald-50 p-2">
                <div className="text-xs text-emerald-700">To receive (customers)</div>
                <div className="font-semibold text-emerald-800">{money(toGet)}</div>
              </div>
            </div>
            <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Party</th>
                    <th className="px-3 py-2 text-right">To pay</th>
                    <th className="px-3 py-2 text-right">To receive</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r, i) => (
                    <tr key={i} className={r.payable || r.receivable ? '' : 'text-slate-400'}>
                      <td className="px-3 py-1.5">
                        {r.name}
                        {r.phone && <span className="ml-1 text-xs text-slate-400">{r.phone}</span>}
                      </td>
                      <td className="px-3 py-1.5 text-right">{r.payable ? money(r.payable) : '—'}</td>
                      <td className="px-3 py-1.5 text-right">{r.receivable ? money(r.receivable) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {noDue.length > 0 && (
              <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-slate-50 p-2.5 text-sm text-slate-700">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-indigo-600" checked={withZero} onChange={(e) => setWithZero(e.target.checked)} />
                <span>
                  Also add the other <b>{noDue.length}</b> parties (₹0 balance) as customers — name and mobile only, ready for WhatsApp bills.
                  <span className="block text-xs text-slate-500">Names already in Customers or Suppliers are not added again; a missing mobile is filled in.</span>
                </span>
              </label>
            )}
          </>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={run} loading={busy} disabled={!withDue.length && !(withZero && noDue.length)}>
            {withDue.length ? `Import ${withDue.length} balances` : 'Import customers'}
            {withDue.length > 0 && withZero && noDue.length > 0 ? ` + ${noDue.length} customers` : ''}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
