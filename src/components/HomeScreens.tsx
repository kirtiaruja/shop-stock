// Screenshot-style previews of StockPilot for the home page.
// Drawn with the app's own Tailwind styles and SAMPLE data only — no real shop data
// appears on the public page, and nothing here talks to the database.
import type { ReactNode } from 'react'
import {
  Barcode,
  Boxes,
  CheckCheck,
  FileText,
  HandCoins,
  LayoutDashboard,
  ScanBarcode,
  ShoppingCart,
  Truck,
} from 'lucide-react'

/* ── Frames ─────────────────────────────────────────────────────────── */

const NAV = [
  { icon: LayoutDashboard, label: 'Dashboard' },
  { icon: ShoppingCart, label: 'New sale' },
  { icon: Truck, label: 'New purchase' },
  { icon: Boxes, label: 'Products' },
  { icon: HandCoins, label: 'Dues' },
]

/** A desktop browser window with the StockPilot sidebar. */
export function BrowserShot({ active, path, children }: { active: string; path: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-indigo-900/10" aria-hidden>
      <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-100 px-3 py-2">
        <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        <div className="ml-3 flex-1 truncate rounded-md bg-white px-3 py-0.5 text-[10px] text-slate-400">stockpilot.app/{path}</div>
      </div>
      <div className="flex text-[11px] leading-snug">
        <aside className="hidden w-32 shrink-0 border-r border-slate-100 bg-white p-2 sm:block">
          <div className="mb-3 flex items-center gap-1.5 px-1">
            <div className="flex h-5 w-5 items-center justify-center rounded bg-indigo-600 text-[10px] font-bold text-white">S</div>
            <span className="font-semibold text-slate-800">StockPilot</span>
          </div>
          {NAV.map((n) => (
            <div
              key={n.label}
              className={`mb-0.5 flex items-center gap-1.5 rounded-md px-1.5 py-1 ${n.label === active ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-600'}`}
            >
              <n.icon className="h-3.5 w-3.5" /> {n.label}
            </div>
          ))}
        </aside>
        <div className="min-h-[260px] flex-1 bg-slate-50 p-3">{children}</div>
      </div>
    </div>
  )
}

/** A phone with a WhatsApp-style chat. */
export function PhoneShot({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-52 rounded-[2rem] border-[6px] border-slate-900 bg-slate-900 shadow-2xl shadow-indigo-900/20" aria-hidden>
      <div className="overflow-hidden rounded-[1.5rem] bg-[#efeae2]">
        <div className="flex items-center gap-2 bg-[#075e54] px-3 py-2 text-white">
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[10px] font-bold text-[#075e54]">S</div>
          <div className="text-[11px]">
            <div className="font-semibold">Your Shop</div>
            <div className="text-[9px] opacity-80">Business account</div>
          </div>
        </div>
        <div className="space-y-2 p-2.5 text-[10px]">{children}</div>
      </div>
    </div>
  )
}

/* ── Small pieces ───────────────────────────────────────────────────── */

const Title = ({ children, sub }: { children: ReactNode; sub?: string }) => (
  <div className="mb-2">
    <div className="text-[13px] font-semibold text-slate-900">{children}</div>
    {sub && <div className="text-[10px] text-slate-500">{sub}</div>}
  </div>
)

const Box = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`rounded-lg border border-slate-200 bg-white ${className}`}>{children}</div>
)

/** Code 39-looking bars, the same pattern every time for the same text. */
function Bars({ code, className = 'h-5' }: { code: string; className?: string }) {
  const widths = Array.from(code + code).flatMap((ch, i) => {
    const c = ch.charCodeAt(0) + i
    return [1 + (c % 3), 1 + ((c >> 2) % 2)]
  })
  return (
    <div className={`flex items-stretch ${className}`}>
      {widths.map((w, i) => (
        <span key={i} style={{ width: w }} className={i % 2 ? 'bg-transparent' : 'bg-slate-900'} />
      ))}
    </div>
  )
}

/* ── 1. New sale ────────────────────────────────────────────────────── */

const SALE_LINES = [
  { name: 'JEANS 32 A300', qty: 1, rate: 1300 },
  { name: 'T-SHIRT H/S M E00', qty: 2, rate: 500 },
  { name: 'LEHAR LONG 90 Z90', qty: 3, rate: 90 },
]

export function SaleShot() {
  const total = SALE_LINES.reduce((s, l) => s + l.qty * l.rate, 0)
  return (
    <BrowserShot active="New sale" path="sale/new">
      <Title sub="Scan items with the barcode scanner, or search by name">New sale</Title>
      <div className="mb-2 flex items-center gap-2 rounded-lg border-2 border-indigo-400 bg-white px-2 py-1.5 text-slate-400">
        <ScanBarcode className="h-4 w-4 text-indigo-500" /> Scan or type an item…
        <span className="ml-auto rounded bg-emerald-100 px-1.5 text-[9px] font-medium text-emerald-700">✓ Added</span>
      </div>
      <Box className="divide-y divide-slate-100">
        {SALE_LINES.map((l, i) => (
          <div key={l.name} className={`flex items-center gap-2 px-2 py-1.5 ${i === 2 ? 'bg-indigo-50/60' : ''}`}>
            <span className="flex-1 font-medium text-slate-800">{l.name}</span>
            <span className="rounded border border-slate-200 px-1.5 text-slate-600">× {l.qty}</span>
            <span className="w-14 text-right text-slate-800">₹{(l.qty * l.rate).toLocaleString('en-IN')}</span>
          </div>
        ))}
      </Box>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Box className="p-2">
          <div className="mb-1 text-[9px] font-medium uppercase text-slate-400">Payment</div>
          <div className="flex flex-wrap gap-1">
            {['Cash', 'UPI', 'Card', 'Udhaar'].map((m) => (
              <span key={m} className={`rounded-md px-1.5 py-0.5 ${m === 'UPI' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{m}</span>
            ))}
          </div>
        </Box>
        <Box className="flex flex-col justify-center p-2 text-right">
          <div className="text-[9px] uppercase text-slate-400">Total · 6 pcs</div>
          <div className="text-lg font-bold text-slate-900">₹{total.toLocaleString('en-IN')}</div>
        </Box>
      </div>
      <div className="mt-2 flex justify-end gap-1.5">
        <span className="rounded-md bg-white px-2 py-1 text-slate-600 ring-1 ring-slate-200">WhatsApp</span>
        <span className="rounded-md bg-indigo-600 px-3 py-1 font-medium text-white">Save &amp; print</span>
      </div>
    </BrowserShot>
  )
}

/* ── 2. New purchase + Barcode Wizard + labels ─────────────────────── */

export function PurchaseShot() {
  const labels = [
    { name: 'SHIRT F/S 40 E00', code: '004127', mrp: '650.50' },
    { name: 'SHIRT F/S 42 E00', code: '004128', mrp: '650.50' },
    { name: 'SHIRT F/S 44 E00', code: '004129', mrp: '650.50' },
  ]
  return (
    <BrowserShot active="New purchase" path="purchase/new">
      <Title sub="Generate barcodes · Clothing">Barcode Wizard</Title>
      <div className="mb-2 flex flex-wrap items-center gap-1 text-[10px]">
        {['Shirt', 'Formal', 'F/S', 'Size', 'Price'].map((s, i) => (
          <span key={s} className="flex items-center gap-1">
            <span className={`rounded-full px-2 py-0.5 ${i < 3 ? 'bg-indigo-100 text-indigo-700' : i === 3 ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-400'}`}>{s}</span>
            {i < 4 && <span className="text-slate-300">→</span>}
          </span>
        ))}
      </div>
      <Box className="mb-2 p-2">
        <div className="mb-1 text-[9px] font-medium uppercase text-slate-400">Size</div>
        <div className="grid grid-cols-6 gap-1">
          {['38', '40', '42', '44', '46', 'XL'].map((s) => (
            <span key={s} className={`rounded-md py-1 text-center ${['40', '42', '44'].includes(s) ? 'bg-indigo-600 font-medium text-white' : 'bg-slate-100 text-slate-600'}`}>{s}</span>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-2 text-slate-600">
          MRP <span className="rounded border border-slate-200 px-1.5 font-medium text-slate-900">650.50</span>
          → sells at <b className="text-slate-900">₹500</b> · code <b className="text-indigo-700">E00</b>
        </div>
      </Box>
      <div className="mb-1 text-[9px] font-medium uppercase text-slate-400">Print labels · A4 sticker sheet</div>
      <div className="grid grid-cols-3 gap-1.5">
        {labels.map((l) => (
          <div key={l.code} className="rounded-md border border-dashed border-slate-300 bg-white px-1.5 py-1 text-center">
            <div className="truncate text-[8px] font-semibold text-slate-800">{l.name}</div>
            <Bars code={l.code} className="mx-auto my-0.5 h-4 justify-center" />
            <div className="text-[8px] text-slate-500">{l.code} · MRP {l.mrp}</div>
          </div>
        ))}
      </div>
    </BrowserShot>
  )
}

/* ── 3. Dashboard ───────────────────────────────────────────────────── */

export function DashboardShot() {
  const tiles = [
    { label: "Today's sales", value: '₹18,640', note: '23 bills', tone: 'text-slate-900' },
    { label: 'Received today', value: '₹16,200', note: 'Cash ₹6.1k · UPI ₹10.1k', tone: 'text-slate-900' },
    { label: 'To receive', value: '₹42,350', note: '11 customers', tone: 'text-amber-700' },
    { label: 'To pay', value: '₹1,08,900', note: '4 suppliers', tone: 'text-red-600' },
  ]
  const low = [
    { name: 'JEANS 32 A300', left: 1 },
    { name: 'LEHAR VEST 85 Z70', left: 2 },
    { name: 'KURTI L E50', left: 0 },
  ]
  return (
    <BrowserShot active="Dashboard" path="">
      <Title sub="Wednesday">Dashboard</Title>
      <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-4">
        {tiles.map((t) => (
          <Box key={t.label} className="p-2">
            <div className="text-[9px] font-medium text-slate-500">{t.label}</div>
            <div className={`text-sm font-bold ${t.tone}`}>{t.value}</div>
            <div className="text-[9px] text-slate-400">{t.note}</div>
          </Box>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <Box>
          <div className="border-b border-slate-100 px-2 py-1 font-medium text-slate-700">Running low</div>
          {low.map((l) => (
            <div key={l.name} className="flex justify-between px-2 py-1">
              <span className="truncate text-slate-700">{l.name}</span>
              <span className={l.left ? 'text-amber-700' : 'font-medium text-red-600'}>{l.left ? `${l.left} left` : 'Out'}</span>
            </div>
          ))}
        </Box>
        <Box className="p-2">
          <div className="mb-1 font-medium text-slate-700">Last 7 days</div>
          <div className="flex h-16 items-end gap-1">
            {[45, 60, 38, 72, 55, 90, 68].map((h, i) => (
              <div key={i} className={`flex-1 rounded-t ${i === 6 ? 'bg-indigo-600' : 'bg-indigo-200'}`} style={{ height: `${h}%` }} />
            ))}
          </div>
        </Box>
      </div>
    </BrowserShot>
  )
}

/* ── 4. Dues + WhatsApp bill ────────────────────────────────────────── */

export function DuesShot() {
  const dues = [
    { name: 'Sunita P.', bills: 2, amount: '₹3,450', days: '12 days' },
    { name: 'Rahul K.', bills: 1, amount: '₹1,200', days: '5 days' },
    { name: 'Meena Traders', bills: 3, amount: '₹8,900', days: '21 days' },
  ]
  return (
    <BrowserShot active="Dues" path="dues">
      <Title sub="Who owes you, oldest bills settle first">Dues (udhaar)</Title>
      <Box className="divide-y divide-slate-100">
        {dues.map((d) => (
          <div key={d.name} className="flex items-center gap-2 px-2 py-1.5">
            <div className="flex-1">
              <div className="font-medium text-slate-800">{d.name}</div>
              <div className="text-[9px] text-slate-400">{d.bills} bill{d.bills > 1 ? 's' : ''} · oldest {d.days}</div>
            </div>
            <span className="font-semibold text-amber-700">{d.amount}</span>
            <span className="rounded-md bg-emerald-600 px-2 py-0.5 text-white">Receive</span>
          </div>
        ))}
      </Box>
      <Box className="mt-2 p-2">
        <div className="mb-1 font-medium text-slate-700">Payments ledger</div>
        {[
          ['Bill #1042', 'UPI', '+ ₹1,500'],
          ['Purchase #88', 'Bank', '− ₹25,000'],
        ].map(([a, b, c]) => (
          <div key={a} className="flex justify-between py-0.5 text-slate-600">
            <span>{a} · {b}</span>
            <span className={c.startsWith('+') ? 'text-emerald-700' : 'text-red-600'}>{c}</span>
          </div>
        ))}
      </Box>
    </BrowserShot>
  )
}

export function WhatsAppShot() {
  return (
    <PhoneShot>
      <div className="max-w-[85%] rounded-lg rounded-tl-none bg-white p-1.5 shadow-sm">
        <div className="mb-1 flex items-center gap-1.5 rounded bg-slate-100 p-1.5">
          <FileText className="h-5 w-5 text-red-500" />
          <div>
            <div className="font-medium text-slate-800">Bill-1042.pdf</div>
            <div className="text-[8px] text-slate-400">1 page · PDF</div>
          </div>
        </div>
        <div className="text-slate-700">Thank you for shopping with us! Your bill #1042 for ₹2,570 is attached.</div>
        <div className="mt-0.5 flex items-center justify-end gap-0.5 text-[8px] text-slate-400">
          11:42 <CheckCheck className="h-3 w-3 text-sky-500" />
        </div>
      </div>
      <div className="ml-auto max-w-[70%] rounded-lg rounded-tr-none bg-[#d9fdd3] p-1.5 text-slate-700 shadow-sm">
        Got it, thanks 👍
        <div className="text-right text-[8px] text-slate-400">11:44</div>
      </div>
      <div className="flex items-center justify-center gap-1 pt-1 text-[8px] text-slate-500">
        <Barcode className="h-3 w-3" /> Sent from StockPilot
      </div>
    </PhoneShot>
  )
}
