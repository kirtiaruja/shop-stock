import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AlertTriangle, Database, ExternalLink, MessageCircle, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { supabase, errMsg } from '../lib/supabase'
import { money, dateTime } from '../lib/format'
import { Button, Card, Field, Input, Modal, PageHeader, Spinner, useToast } from '../components/ui'

// ---- limits & prices ----------------------------------------------------
/** Supabase Free plan, per month / per project */
const FREE = { dbBytes: 500 * 1024 * 1024, egressGB: 5, functionCalls: 500_000, users: 50_000 }
/** Meta, India, utility template (bill) per delivered message, before GST */
const WA_RATE = 0.115
const GST = 1.18
/** warn when fewer bills than this are left */
const LOW_BILLS = 100

const LINKS = {
  metaAddMoney: 'https://business.facebook.com/billing_hub/accounts/',
  supabaseUsage: 'https://supabase.com/dashboard/org/_/usage',
  supabaseBilling: 'https://supabase.com/dashboard/org/_/billing',
}

interface WalletRow {
  id: number
  kind: 'topup' | 'balance'
  amount: number
  at: string
  note: string | null
}
interface AppUsage {
  db_bytes: number
  tables: { name: string; bytes: number; rows: number }[]
  users: number
  month_start: string
  wa_month: number
  wa_month_failed: number
}
interface MetaCost {
  currency: string
  month: { cost: number | null; volume: number }
  since: { cost: number | null; volume: number } | null
}

const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`
const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000)
const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

function Bar({ used, max, tone = 'indigo' }: { used: number; max: number; tone?: 'indigo' | 'green' | 'amber' | 'red' }) {
  const pct = Math.min(100, max > 0 ? (used / max) * 100 : 0)
  const color = { indigo: 'bg-indigo-500', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500' }[
    pct >= 90 ? 'red' : pct >= 70 ? 'amber' : tone
  ]
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(pct, used > 0 ? 1 : 0)}%` }} />
    </div>
  )
}

function Meter({ label, used, max, text, note }: { label: string; used: number; max: number; text: string; note?: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="text-slate-600">{text}</span>
      </div>
      <Bar used={used} max={max} />
      {note && <div className="text-xs text-slate-500">{note}</div>}
    </div>
  )
}

function OutLink({ href, children, primary }: { href: string; children: ReactNode; primary?: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium ${
        primary ? 'bg-green-600 text-white hover:bg-green-700' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
      }`}
    >
      {children} <ExternalLink className="h-3.5 w-3.5" />
    </a>
  )
}

/** Admin: WhatsApp money left (Meta prepaid) and Supabase free-plan limits, with links to pay / check. */
export default function Usage() {
  const toast = useToast()
  const [wallet, setWallet] = useState<WalletRow[] | null>(null)
  const [usage, setUsage] = useState<AppUsage | null>(null)
  const [meta, setMeta] = useState<MetaCost | null>(null)
  const [metaErr, setMetaErr] = useState<string | null>(null)
  const [sentSince, setSentSince] = useState(0)
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState<null | 'topup' | 'balance'>(null)
  const [amount, setAmount] = useState('')
  const [on, setOn] = useState(todayStr())
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setMetaErr(null)
    const [w, u] = await Promise.all([
      supabase.from('wa_wallet').select('id, kind, amount, at, note').order('at', { ascending: true }),
      supabase.rpc('app_usage'),
    ])
    if (w.error) toast(errMsg(w.error), false)
    if (u.error) toast(errMsg(u.error), false)
    const rows = ((w.data ?? []) as WalletRow[]).map((r) => ({ ...r, amount: Number(r.amount) }))
    const us = (u.data ?? null) as AppUsage | null
    setWallet(rows)
    setUsage(us)

    // balance is counted from the last "balance seen in Meta", or from the first money added
    const lastCheck = [...rows].reverse().find((r) => r.kind === 'balance')
    const start = lastCheck?.at ?? rows[0]?.at ?? null
    if (start) {
      const { count } = await supabase
        .from('whatsapp_messages')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', start)
        .neq('status', 'failed')
      setSentSince(count ?? 0)
    }
    const { data, error } = await supabase.functions.invoke('wa-usage', {
      body: { since: start ? unix(start) : null, month_start: us ? unix(us.month_start) : null },
    })
    if (error) {
      let msg = errMsg(error)
      try {
        const ctx = (error as { context?: Response }).context
        const j = ctx ? await ctx.json() : null
        if (j?.error) msg = j.error
      } catch {
        /* keep */
      }
      setMetaErr(msg)
      setMeta(null)
    } else setMeta(data as MetaCost)
    setLoading(false)
  }, [toast])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const save = async () => {
    const amt = Number(amount)
    if (!(amt >= 0) || amount.trim() === '') return toast('Enter the amount', false)
    if (form === 'topup' && amt <= 0) return toast('Enter the amount added', false)
    setBusy(true)
    // the date at the current time of day (so a check after a top-up on the same day comes after it)
    const now = new Date()
    const at = on === todayStr() ? now.toISOString() : new Date(`${on}T12:00:00+05:30`).toISOString()
    const { error } = await supabase.from('wa_wallet').insert({ kind: form, amount: amt, at })
    setBusy(false)
    if (error) return toast(errMsg(error), false)
    toast(form === 'topup' ? `Added ${money(amt)}` : `Balance set to ${money(amt)}`)
    setForm(null)
    setAmount('')
    load()
  }

  const remove = async (r: WalletRow) => {
    if (!confirm(`Delete this entry (${money(r.amount)})?`)) return
    const { error } = await supabase.from('wa_wallet').delete().eq('id', r.id)
    if (error) return toast(errMsg(error), false)
    load()
  }

  // ---- WhatsApp balance -----------------------------------------------------
  const rows = wallet ?? []
  const lastCheck = [...rows].reverse().find((r) => r.kind === 'balance')
  const startAt = lastCheck?.at ?? rows[0]?.at ?? null
  const added = rows.filter((r) => r.kind === 'topup' && (!lastCheck || r.at > lastCheck.at)).reduce((s, r) => s + r.amount, 0)
  const base = (lastCheck?.amount ?? 0) + added
  const metaCost = meta?.since?.cost
  const spent = metaCost !== null && metaCost !== undefined ? metaCost * GST : sentSince * WA_RATE * GST
  const balance = Math.round((base - spent) * 100) / 100
  const perBill = WA_RATE * GST
  const billsLeft = Math.max(0, Math.floor(balance / perBill))
  const low = startAt !== null && billsLeft < LOW_BILLS
  const monthCost = meta?.month?.cost

  // ---- Supabase ---------------------------------------------------------------
  const fnCalls = (usage?.wa_month ?? 0) * 4 // one send + ~3 delivery updates per bill

  return (
    <div className="space-y-4">
      <PageHeader
        title="Usage & balance"
        subtitle="WhatsApp money left and the free-plan limits"
        actions={
          <Button variant="secondary" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        }
      />

      {loading && !wallet ? (
        <Spinner />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* ---------------- WhatsApp ---------------- */}
          <Card className="space-y-4 p-4">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-5 w-5 text-green-600" />
              <h2 className="font-semibold text-slate-800">WhatsApp bills (Meta prepaid)</h2>
            </div>

            {startAt === null ? (
              <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                Enter the money in your Meta account once — <b>Set balance</b> with the “Available funds” amount from Meta Billing — and the app
                will count it down as bills are sent.
              </div>
            ) : (
              <div className={`rounded-xl p-4 ${low ? 'bg-red-50 ring-1 ring-red-200' : 'bg-emerald-50'}`}>
                <div className="text-sm text-slate-600">Money left (estimate)</div>
                <div className={`text-3xl font-bold ${low ? 'text-red-700' : 'text-emerald-800'}`}>{money(Math.max(balance, 0))}</div>
                <div className="mt-1 text-sm text-slate-700">
                  ≈ <b>{billsLeft.toLocaleString('en-IN')}</b> more bills at {money(perBill)} each
                </div>
                {low && (
                  <div className="mt-2 flex items-center gap-1.5 text-sm font-medium text-red-700">
                    <AlertTriangle className="h-4 w-4" /> Balance is low — add money so bills keep going out.
                  </div>
                )}
                <div className="mt-3 space-y-0.5 text-xs text-slate-500">
                  <div>
                    {lastCheck ? `Balance seen in Meta ${money(lastCheck.amount)} on ${dateTime(lastCheck.at)}` : 'Money added'}
                    {added > 0 && ` + added ${money(added)}`} − spent {money(Math.round(spent * 100) / 100)}
                  </div>
                  <div>
                    Spent ={' '}
                    {metaCost !== null && metaCost !== undefined
                      ? `Meta's cost ${money(metaCost)} + 18% GST`
                      : `${sentSince} bills sent × ${money(perBill)}`}
                    . Meta's figures can be a few hours late.
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <OutLink href={LINKS.metaAddMoney} primary>
                Add money (Meta Billing)
              </OutLink>
              <Button variant="secondary" onClick={() => setForm('topup')}>
                <Plus className="h-4 w-4" /> I added money
              </Button>
              <Button variant="secondary" onClick={() => setForm('balance')}>
                Set balance from Meta
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              Meta doesn't let apps read the balance, so: after paying in Meta, tap <b>I added money</b>. Now and then, copy “Available funds” from Meta
              Billing into <b>Set balance from Meta</b> to keep it exact.
            </p>

            <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-sm">
              <div>
                <div className="text-slate-500">Bills sent this month</div>
                <div className="text-lg font-semibold">{usage?.wa_month ?? 0}</div>
                {(usage?.wa_month_failed ?? 0) > 0 && <div className="text-xs text-red-600">{usage?.wa_month_failed} not sent</div>}
              </div>
              <div>
                <div className="text-slate-500">Cost this month</div>
                <div className="text-lg font-semibold">
                  {monthCost !== null && monthCost !== undefined ? money(Math.round(monthCost * GST * 100) / 100) : money((usage?.wa_month ?? 0) * perBill)}
                </div>
                <div className="text-xs text-slate-500">{monthCost !== null && monthCost !== undefined ? "Meta's figure + GST" : 'estimate'}</div>
              </div>
            </div>
            {metaErr && <p className="text-xs text-amber-700">Couldn't read Meta's cost ({metaErr}) — using the bill count instead.</p>}

            {rows.length > 0 && (
              <details className="border-t border-slate-100 pt-3 text-sm">
                <summary className="cursor-pointer text-slate-600">Money added & balance checks ({rows.length})</summary>
                <ul className="mt-2 divide-y divide-slate-100">
                  {[...rows].reverse().map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                      <span>
                        <span className={r.kind === 'topup' ? 'text-emerald-700' : 'text-slate-700'}>
                          {r.kind === 'topup' ? `+ ${money(r.amount)} added` : `Balance in Meta ${money(r.amount)}`}
                        </span>
                        <span className="block text-xs text-slate-500">{dateTime(r.at)}</span>
                      </span>
                      <button onClick={() => remove(r)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Delete entry">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Card>

          {/* ---------------- Supabase ---------------- */}
          <Card className="space-y-4 p-4">
            <div className="flex items-center gap-2">
              <Database className="h-5 w-5 text-emerald-600" />
              <h2 className="font-semibold text-slate-800">Supabase (Free plan)</h2>
            </div>

            <Meter
              label="Database size"
              used={usage?.db_bytes ?? 0}
              max={FREE.dbBytes}
              text={`${mb(usage?.db_bytes ?? 0)} of 500 MB`}
              note={`${Math.round(((usage?.db_bytes ?? 0) / FREE.dbBytes) * 100)}% used — over 500 MB the database becomes read-only.`}
            />
            <Meter
              label="Data loading (egress) this month"
              used={0}
              max={1}
              text="limit 5 GB / month"
              note={
                <>
                  Supabase shows this only on its own page —{' '}
                  <a href={LINKS.supabaseUsage} target="_blank" rel="noreferrer" className="text-indigo-600 underline">
                    open Usage
                  </a>
                  . Opening the app and loading product lists counts toward it.
                </>
              }
            />
            <Meter
              label="Function calls this month (about)"
              used={fnCalls}
              max={FREE.functionCalls}
              text={`${fnCalls.toLocaleString('en-IN')} of 5,00,000`}
              note="About 4 per WhatsApp bill (sending + delivered / read updates)."
            />
            <Meter label="Users" used={usage?.users ?? 0} max={FREE.users} text={`${usage?.users ?? 0} of 50,000`} />

            {usage && usage.tables.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-slate-600">Biggest tables</summary>
                <ul className="mt-2 space-y-1">
                  {usage.tables.map((t) => (
                    <li key={t.name} className="flex justify-between text-slate-600">
                      <span>{t.name}</span>
                      <span>
                        {t.rows.toLocaleString('en-IN')} rows · {mb(t.bytes)}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <OutLink href={LINKS.supabaseUsage}>See exact usage</OutLink>
              <OutLink href={LINKS.supabaseBilling}>Upgrade / billing</OutLink>
            </div>
            <p className="text-xs text-slate-500">
              Free plan is ₹0. If a limit is crossed Supabase asks you to upgrade (Pro is about $25 / month). A free project also pauses after 7 days
              with no use.
            </p>
          </Card>
        </div>
      )}

      <Modal open={!!form} onClose={() => setForm(null)} title={form === 'topup' ? 'Money added to WhatsApp' : 'Balance shown in Meta'}>
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            {form === 'topup'
              ? 'The amount you paid in Meta Billing (Add funds).'
              : 'Copy “Available funds” from Meta Billing. The balance here starts again from this amount.'}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (₹)">
              <Input type="number" inputMode="decimal" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
            </Field>
            <Field label="Date">
              <Input type="date" value={on} max={todayStr()} onChange={(e) => setOn(e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button loading={busy} onClick={save}>
              Save
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
