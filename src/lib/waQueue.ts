import { useEffect, useState } from 'react'

/**
 * Bills waiting to go out on WhatsApp. Kept in this browser (survives refresh / closing the tab),
 * sent one by one in the background by <WaQueueRunner/>.
 */
export interface WaJob {
  saleId: number
  phone: string
  /** waiting → sending → (removed when sent) or failed */
  state: 'waiting' | 'sending' | 'failed'
  tries: number
  /** don't try before this time (ms) — back-off after a network error */
  nextAt: number
  addedAt: number
  error?: string
}

const KEY = 'stockpilot.waQueue'
const EVENT = 'stockpilot-waqueue'

export function readQueue(): WaJob[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function write(jobs: WaJob[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(jobs))
  } catch {
    /* storage full — nothing better to do */
  }
  window.dispatchEvent(new Event(EVENT))
}

/** change the queue safely (always from the latest saved copy) */
export function updateQueue(fn: (jobs: WaJob[]) => WaJob[]) {
  write(fn(readQueue()))
}

/** add a bill (a bill already in the queue just gets the new number and starts again) */
export function enqueueBill(saleId: number, phone: string) {
  updateQueue((jobs) => [
    ...jobs.filter((j) => j.saleId !== saleId),
    { saleId, phone: phone.trim(), state: 'waiting', tries: 0, nextAt: 0, addedAt: Date.now() },
  ])
}

export const retryBill = (saleId: number) =>
  updateQueue((jobs) => jobs.map((j) => (j.saleId === saleId ? { ...j, state: 'waiting', tries: 0, nextAt: 0, error: undefined } : j)))

export const removeBill = (saleId: number) => updateQueue((jobs) => jobs.filter((j) => j.saleId !== saleId))

/** live list for the screen (also follows other tabs) */
export function useWaQueue(): WaJob[] {
  const [jobs, setJobs] = useState(readQueue)
  useEffect(() => {
    const on = () => setJobs(readQueue())
    const onStorage = (e: StorageEvent) => e.key === KEY && on()
    window.addEventListener(EVENT, on)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(EVENT, on)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  return jobs
}

/** 10-digit Indian mobile, or a number with country code */
export function validPhone(v: string | null | undefined) {
  let d = (v ?? '').replace(/\D/g, '')
  if (d.startsWith('0')) d = d.slice(1)
  return d.length === 10 || (d.length >= 11 && d.length <= 15)
}

/** "send bills on WhatsApp automatically" — remembered on this device */
const AUTO_KEY = 'stockpilot.wa.auto'
export const autoSendDefault = () => {
  try {
    return localStorage.getItem(AUTO_KEY) !== 'off'
  } catch {
    return true
  }
}
export const setAutoSendDefault = (on: boolean) => {
  try {
    localStorage.setItem(AUTO_KEY, on ? 'on' : 'off')
  } catch {
    /* ignore */
  }
}
