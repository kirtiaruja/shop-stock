import { useRef, useState } from 'react'
import { ImagePlus, Pencil, X } from 'lucide-react'
import { Button, Card, Field, Input, PageHeader, Select, useToast } from '../components/ui'
import Receipt, { type SaleDetail } from '../components/Receipt'
import { saveShop, ShopPreview, shrinkImage, useShop, type ShopProfile as Shop } from '../lib/shop'
import { errMsg } from '../lib/supabase'

const TYPES = ['Retail', 'Wholesale', 'Retail & Wholesale', 'Distributor', 'Manufacturer', 'Services', 'Other']
const CATEGORIES = [
  'Garment/Fashion & Hosiery',
  'Footwear',
  'Jewellery & Accessories',
  'Grocery',
  'Electronics',
  'Mobile & Accessories',
  'Hardware',
  'Stationery & Books',
  'Cosmetics',
  'Medical / Pharma',
  'Other',
]
const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
  'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland',
  'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand',
  'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
]

/** A made-up bill, to show how bills will look. */
const SAMPLE: SaleDetail = {
  id: 1,
  customer_name: null,
  subtotal: 450,
  discount: 0,
  total: 450,
  paid_amount: 450,
  due_amount: 0,
  payment_mode: 'Cash',
  note: null,
  created_by_name: null,
  created_at: new Date().toISOString(),
  sale_items: [{ id: 1, product_name: 'H/S SHIRT L D50', item_code: null, qty: 1, price: 450, line_total: 450 }],
}

/** Admin: shop details printed on every bill. */
export default function ShopProfile() {
  const saved = useShop()
  const toast = useToast()
  const [f, setF] = useState<Shop>(saved)
  const [busy, setBusy] = useState(false)
  const logoRef = useRef<HTMLInputElement>(null)
  const signRef = useRef<HTMLInputElement>(null)
  // when the saved details arrive (or change), show them in the form
  const [base, setBase] = useState(saved)
  if (base !== saved) {
    setBase(saved)
    setF(saved)
  }
  const set = (patch: Partial<Shop>) => setF((x) => ({ ...x, ...patch }))
  const changed = JSON.stringify(f) !== JSON.stringify(saved)

  const pick = async (file: File | undefined, field: 'logo' | 'signature') => {
    if (!file) return
    try {
      set({ [field]: await shrinkImage(file, field === 'logo' ? 320 : 400) })
    } catch (e) {
      toast(errMsg(e), false)
    }
  }

  const save = async () => {
    if (!f.name.trim()) return toast('Business name is needed', false)
    if (f.phone && !/^[0-9+\-\s]{6,15}$/.test(f.phone)) return toast('Check the phone number', false)
    if (f.pincode && !/^[0-9]{6}$/.test(f.pincode)) return toast('Pincode should be 6 digits', false)
    setBusy(true)
    try {
      const clean = (v: string | null) => (v && v.trim() ? v.trim() : null)
      await saveShop({
        ...f,
        name: f.name.trim(),
        phone: clean(f.phone),
        email: clean(f.email),
        address: clean(f.address),
        pincode: clean(f.pincode),
        terms: f.terms && f.terms.trim() ? f.terms.replace(/\s+$/, '') : null,
      })
      toast('Shop details saved — new bills will show them')
    } catch (e) {
      toast(errMsg(e), false)
    }
    setBusy(false)
  }

  const imgBox = (field: 'logo' | 'signature', label: string, round: boolean) => {
    const src = f[field]
    const ref = field === 'logo' ? logoRef : signRef
    return (
      <div className={round ? 'flex flex-col items-center gap-2' : 'space-y-1'}>
        {!round && <span className="text-sm font-medium text-slate-700">{label}</span>}
        <div className="relative">
          <button
            type="button"
            onClick={() => ref.current?.click()}
            className={`flex items-center justify-center overflow-hidden border-2 bg-white ${
              round ? 'h-32 w-32 rounded-full border-indigo-500' : 'h-28 w-full rounded-lg border-dashed border-slate-300'
            } hover:border-indigo-400`}
            aria-label={src ? `Change ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}
          >
            {src ? (
              <img src={src} alt={label} className={round ? 'h-full w-full object-contain p-3' : 'h-full max-h-24 object-contain'} />
            ) : (
              <span className="flex flex-col items-center gap-1 text-xs text-slate-500">
                <ImagePlus className="h-6 w-6" /> {`Add ${label.toLowerCase()}`}
              </span>
            )}
          </button>
          {src && (
            <>
              <span className="pointer-events-none absolute bottom-1 right-1 rounded-full bg-white p-1.5 shadow">
                <Pencil className="h-3.5 w-3.5 text-slate-600" />
              </span>
              <button
                type="button"
                onClick={() => set({ [field]: null })}
                className="absolute -right-1 -top-1 rounded-full bg-white p-1 text-slate-500 shadow hover:text-red-600"
                aria-label={`Remove ${label.toLowerCase()}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
        {round && <span className="text-xs text-slate-500">{label} (tap to change)</span>}
        <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0], field)} />
      </div>
    )
  }

  return (
    <div className="space-y-4 pb-24">
      <PageHeader title="Shop details" subtitle="Printed on every bill" />

      <Card className="space-y-6 p-4 sm:p-6">
        <div className="flex justify-center sm:justify-start">{imgBox('logo', 'Logo', true)}</div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4">
            <h2 className="text-base font-semibold text-slate-800">Business details</h2>
            <Field label="Business name *">
              <Input value={f.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Phone number">
              <Input value={f.phone ?? ''} inputMode="tel" onChange={(e) => set({ phone: e.target.value })} />
            </Field>
            <Field label="Email ID">
              <Input value={f.email ?? ''} type="email" placeholder="Enter email ID" onChange={(e) => set({ email: e.target.value })} />
            </Field>
          </div>

          <div className="space-y-4">
            <h2 className="text-base font-semibold text-slate-800">More details</h2>
            <Field label="Business type">
              <Select value={f.business_type ?? ''} onChange={(e) => set({ business_type: e.target.value || null })}>
                <option value="">Select type</option>
                {TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="Business category">
              <Select value={f.category ?? ''} onChange={(e) => set({ category: e.target.value || null })}>
                <option value="">Select category</option>
                {CATEGORIES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="State">
              <Select value={f.state ?? ''} onChange={(e) => set({ state: e.target.value || null })}>
                <option value="">Select state</option>
                {STATES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="Pincode">
              <Input value={f.pincode ?? ''} inputMode="numeric" maxLength={6} onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, '') })} />
            </Field>
          </div>

          <div className="space-y-4">
            <Field label="Business address">
              <textarea
                value={f.address ?? ''}
                onChange={(e) => set({ address: e.target.value })}
                rows={4}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </Field>
            {imgBox('signature', 'Signature', false)}
          </div>
        </div>

        <Field label="Terms & conditions (printed on bills — one per line)">
          <textarea
            value={f.terms ?? ''}
            onChange={(e) => set({ terms: e.target.value })}
            rows={5}
            placeholder={'- Goods once sold will not be taken back.\n- Exchange within 3 days with bill.'}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
        </Field>
      </Card>

      <div>
        <h2 className="mb-2 text-sm font-semibold text-slate-600">How your bill will look</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="min-w-[640px]">
            {/* shows the details being typed, before saving */}
            <ShopPreview.Provider value={f}>
              <Receipt sale={SAMPLE} />
            </ShopPreview.Provider>
          </div>
        </div>
      </div>

      <div className="sticky bottom-16 z-10 flex justify-end gap-2 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur lg:bottom-3">
        <Button variant="secondary" onClick={() => setF(saved)} disabled={!changed || busy}>
          Cancel
        </Button>
        <Button onClick={save} loading={busy} disabled={!changed}>
          Save changes
        </Button>
      </div>
    </div>
  )
}
