import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from './supabase'

/** Shop details printed on bills (Admin edits them on the Shop details page). */
export interface ShopProfile {
  name: string
  phone: string | null
  email: string | null
  business_type: string | null
  category: string | null
  state: string | null
  pincode: string | null
  address: string | null
  logo: string | null
  signature: string | null
  terms: string | null
  updated_at?: string
}

const KEY = 'stockpilot.shop'
const fallback: ShopProfile = {
  name: import.meta.env.VITE_SHOP_NAME || 'My Shop',
  phone: import.meta.env.VITE_SHOP_PHONE || null,
  email: null,
  business_type: null,
  category: null,
  state: null,
  pincode: null,
  address: import.meta.env.VITE_SHOP_ADDRESS || null,
  logo: null,
  signature: null,
  terms: null,
}

let current: ShopProfile = (() => {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return fallback
  }
})()
let checked: Promise<void> | null = null
const subs = new Set<(p: ShopProfile) => void>()

function set(p: ShopProfile) {
  current = p
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    /* logo too big for storage — still works this session */
  }
  subs.forEach((f) => f(p))
}

/** Once per visit: ask only for "last changed" (tiny); download logo etc. only if it changed. */
function check(): Promise<void> {
  if (!checked) checked = load().catch(() => {})
  return checked
}
/** resolves once the shop details are up to date (for bills made in the background) */
export const shopReady = () => check()

async function load() {
  const { data } = await supabase.from('shop_profile').select('updated_at').eq('id', 1).maybeSingle()
  if (!data || data.updated_at === current.updated_at) return
  const { data: full } = await supabase.from('shop_profile').select('*').eq('id', 1).maybeSingle()
  if (full) set({ ...fallback, ...full })
}

/** Shop details page: bills in the preview show what is being typed, before saving. */
export const ShopPreview = createContext<ShopProfile | null>(null)

export function useShop() {
  const preview = useContext(ShopPreview)
  const [p, setP] = useState(current)
  useEffect(() => {
    subs.add(setP)
    check()
    return () => {
      subs.delete(setP)
    }
  }, [])
  return preview ?? p
}

export async function saveShop(p: ShopProfile) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { updated_at, ...rest } = p
  const { data, error } = await supabase.from('shop_profile').update(rest).eq('id', 1).select('*').single()
  if (error) throw error
  set({ ...fallback, ...data })
}

/** Shrink a picked image so it stays small in the database and on bills. */
export function shrinkImage(file: File, maxSide = 320): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(img.src)
      resolve(c.toDataURL('image/png'))
    }
    img.onerror = () => reject(new Error('Could not read that picture'))
    img.src = URL.createObjectURL(file)
  })
}

/** ₹ amount in words, Indian style: 1,25,450 → "One Lakh Twenty Five Thousand Four Hundred Fifty Rupees only". */
export function rupeesInWords(amount: number) {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`)
  const three = (n: number) => [n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' ')
  const words = (n: number): string => {
    if (n === 0) return 'Zero'
    const parts: string[] = []
    const crore = Math.floor(n / 1e7)
    if (crore) parts.push(`${words(crore)} Crore`)
    n %= 1e7
    const lakh = Math.floor(n / 1e5)
    if (lakh) parts.push(`${two(lakh)} Lakh`)
    n %= 1e5
    const th = Math.floor(n / 1000)
    if (th) parts.push(`${two(th)} Thousand`)
    n %= 1000
    if (n) parts.push(three(n))
    return parts.join(' ')
  }
  const a = Math.round(Math.abs(amount) * 100)
  const r = Math.floor(a / 100)
  const p = a % 100
  return `${words(r)} Rupees${p ? ` and ${two(p)} Paise` : ''} only`
}
