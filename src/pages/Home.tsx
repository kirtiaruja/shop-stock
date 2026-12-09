import type { ReactNode } from 'react'
import {
  ArrowRight,
  Barcode,
  BellRing,
  Boxes,
  HandCoins,
  LogIn,
  MessageCircle,
  ScanBarcode,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import { DashboardShot, DuesShot, PurchaseShot, SaleShot, WhatsAppShot } from '../components/HomeScreens'

// Stock photo: Marcus Loke on Unsplash (free under the Unsplash License)
// https://unsplash.com/photos/assorted-color-shirt-lot-hang-on-rack-xXJ6utyoSw0
const HERO_PHOTO =
  'https://images.unsplash.com/photo-1532453288672-3a27e9be9efd?auto=format&fit=crop&w=1800&q=75'

const FEATURES: { icon: typeof Boxes; title: string; text: string }[] = [
  { icon: ScanBarcode, title: 'Scan & bill in seconds', text: 'Scan a tag with a barcode scanner or the phone camera, and the item lands on the bill. Print it or send it on WhatsApp.' },
  { icon: Barcode, title: 'Labels for new stock', text: 'Enter a purchase, and the Barcode Wizard makes the product, its barcode and the sticker sheet in one go.' },
  { icon: Boxes, title: 'Always-correct stock', text: 'Every sale and purchase updates stock by itself. Open any item to see exactly where each piece went.' },
  { icon: HandCoins, title: 'Udhaar under control', text: 'Credit bills, part payments and supplier dues in one ledger, so you know who owes whom at a glance.' },
  { icon: BellRing, title: 'Know what’s running low', text: 'The dashboard lists sizes and styles that are about to run out, before customers ask for them.' },
  { icon: ShieldCheck, title: 'Safe for your staff', text: 'Admin, Co-admin and Salesman logins. Salesmen bill; purchase prices and deletes stay with you.' },
]

// the flow, in the order a shop day really goes — each with a screenshot-style preview
const FLOW: { tag: string; title: string; text: string; points: string[]; shot: ReactNode }[] = [
  {
    tag: 'Stock comes in',
    title: 'New stock, labelled in minutes',
    text: 'Enter the supplier’s bill in New purchase. The Barcode Wizard walks you through category, style, size and price, and makes the product and its barcode for you.',
    points: ['Selling price and code worked out from the MRP', 'Print A4 sticker sheets — start mid-sheet', 'Stock and purchase price update when you save'],
    shot: <PurchaseShot />,
  },
  {
    tag: 'Customer buys',
    title: 'Scan, take payment, done',
    text: 'Scan each tag with a USB / Bluetooth scanner or the phone camera. Scanning again adds one more. Pick Cash, UPI, Card or Udhaar and save.',
    points: ['Beep tells you it was added (or not found)', 'Discounts on items or the whole bill', 'Thermal 58/80 mm or A4 printing'],
    shot: <SaleShot />,
  },
  {
    tag: 'Bill on WhatsApp',
    title: 'The bill reaches the customer’s phone',
    text: 'Send the PDF bill from the shop’s own WhatsApp number. You can see when it’s delivered and read, and what the customer replies.',
    points: ['No paper needed, no lost bills', 'Sent / delivered / read status', 'Customer replies show up in StockPilot'],
    shot: <WhatsAppShot />,
  },
  {
    tag: 'Udhaar & payments',
    title: 'Every rupee owed, in one list',
    text: 'Credit bills land in Dues. Tap Receive and the money settles the oldest bills first. Supplier payments work the same way.',
    points: ['Part payments and advances', 'Full ledger with mode, date and who entered it', 'Open any bill to see its payments'],
    shot: <DuesShot />,
  },
  {
    tag: 'End of day',
    title: 'The whole shop on one screen',
    text: 'The dashboard shows today’s sales and collections, money to receive and to pay, and the items about to run out.',
    points: ['Running-low lists by style and size', 'Cash vs UPI split for closing', 'Salesmen see only their own bills'],
    shot: <DashboardShot />,
  },
]

function Feature({ icon: Icon, title, children }: { icon: typeof Boxes; title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-slate-600">{children}</p>
    </div>
  )
}

export default function Home({ onSignIn, onSignUp }: { onSignIn: () => void; onSignUp: () => void }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* ── Hero with the stock photo ─────────────────────────── */}
      <header
        className="relative overflow-hidden bg-indigo-950 bg-cover bg-center"
        style={{ backgroundImage: `url(${HERO_PHOTO})` }}
      >
        <div className="absolute inset-0 bg-gradient-to-r from-indigo-950/95 via-indigo-900/80 to-indigo-900/30" />

        <nav className="relative mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-lg font-bold text-indigo-700">S</div>
            <span className="text-lg font-semibold text-white">StockPilot</span>
          </div>
          <button
            onClick={onSignIn}
            className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-sm font-medium text-white ring-1 ring-white/30 backdrop-blur transition hover:bg-white/20"
          >
            <LogIn className="h-4 w-4" /> Sign in
          </button>
        </nav>

        <div className="relative mx-auto max-w-6xl px-5 pb-24 pt-12 sm:pb-32 sm:pt-20">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium uppercase tracking-wider text-indigo-100 ring-1 ring-white/20">
            <Smartphone className="h-3.5 w-3.5" /> Works on computer &amp; phone
          </p>
          <h1 className="max-w-2xl text-4xl font-bold leading-tight text-white sm:text-5xl">
            Your shop’s stock, sales and udhaar — <span className="text-amber-300">in one place.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-indigo-100">
            StockPilot replaces the register and guesswork. Scan a tag to bill, print barcodes for new stock,
            and always know what’s on the rack and who still has to pay.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button
              onClick={onSignIn}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-6 py-3 font-semibold text-indigo-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300"
            >
              Open the shop <ArrowRight className="h-4 w-4" />
            </button>
            <button
              onClick={onSignUp}
              className="rounded-xl px-6 py-3 font-medium text-white ring-1 ring-white/40 transition hover:bg-white/10"
            >
              New staff? Create account
            </button>
          </div>
        </div>
      </header>

      {/* ── What it does ──────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-5 py-16">
        <div className="mb-10 max-w-2xl">
          <h2 className="text-2xl font-bold sm:text-3xl">Everything the counter needs</h2>
          <p className="mt-2 text-slate-600">Built for a clothing and innerwear shop, from the supplier’s bill to the customer’s WhatsApp.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <Feature key={f.title} icon={f.icon} title={f.title}>{f.text}</Feature>
          ))}
        </div>
      </section>

      {/* ── See it in action: screenshots + flow ─────────────── */}
      <section className="bg-white">
        <div className="mx-auto max-w-6xl px-5 py-16">
          <div className="mb-12 max-w-2xl">
            <h2 className="text-2xl font-bold sm:text-3xl">See it in action</h2>
            <p className="mt-2 text-slate-600">One shop day, from the supplier’s parcel to closing time.</p>
          </div>
          <ol className="space-y-16 sm:space-y-20">
            {FLOW.map((f, i) => (
              <li key={f.tag} className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
                <div className={i % 2 ? 'lg:order-2' : ''}>
                  <div className="mb-3 flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">{i + 1}</span>
                    <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600">{f.tag}</span>
                  </div>
                  <h3 className="text-xl font-bold sm:text-2xl">{f.title}</h3>
                  <p className="mt-2 leading-relaxed text-slate-600">{f.text}</p>
                  <ul className="mt-4 space-y-1.5">
                    {f.points.map((p) => (
                      <li key={p} className="flex items-start gap-2 text-sm text-slate-700">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" /> {p}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className={`relative ${i % 2 ? 'lg:order-1' : ''}`}>
                  <div className="absolute -inset-4 -z-0 rounded-3xl bg-gradient-to-br from-indigo-100 to-amber-50" />
                  <div className="relative">{f.shot}</div>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-12 flex flex-col items-start justify-between gap-4 rounded-2xl bg-indigo-600 p-6 text-white sm:flex-row sm:items-center sm:p-8">
            <div>
              <p className="text-lg font-semibold">Ready for the next customer?</p>
              <p className="flex items-center gap-1.5 text-sm text-indigo-100">
                <MessageCircle className="h-4 w-4" /> Bills can go straight to the customer’s WhatsApp.
              </p>
            </div>
            <button
              onClick={onSignIn}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 font-semibold text-indigo-700 transition hover:bg-indigo-50"
            >
              Sign in <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-6 text-xs text-slate-500">
        <span>© {new Date().getFullYear()} StockPilot</span>
        <span>
          <a href="/privacy.html" className="hover:text-slate-700">Privacy</a>
          {' · '}
          Photo:{' '}
          <a href="https://unsplash.com/photos/assorted-color-shirt-lot-hang-on-rack-xXJ6utyoSw0" target="_blank" rel="noreferrer" className="hover:text-slate-700">
            Marcus Loke / Unsplash
          </a>
        </span>
      </footer>
    </div>
  )
}
