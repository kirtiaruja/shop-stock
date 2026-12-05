import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase, errMsg } from '../lib/supabase'
import { billPdfBase64 } from '../lib/billPdf'
import { shopReady } from '../lib/shop'
import { readQueue, updateQueue, type WaJob } from '../lib/waQueue'
import Receipt, { type SaleDetail } from './Receipt'
import { useToast } from './ui'

const MAX_TRIES = 6
/** wait before trying again: 15s, 30s, 1m, 2m, 4m, 8m */
const backoff = (tries: number) => Math.min(15_000 * 2 ** (tries - 1), 8 * 60_000)

/** answers that won't get better by trying again (bad number, template problem, not allowed…) */
function permanent(status: number | undefined, msg: string) {
  if (status === 400 || status === 403 || status === 404) return true
  return /not a valid|invalid|template|parameter|not allowed|recipient|blocked/i.test(msg)
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function imagesLoaded(el: HTMLElement) {
  await Promise.all(
    Array.from(el.querySelectorAll('img')).map((img) =>
      img.complete ? Promise.resolve() : img.decode().catch(() => undefined),
    ),
  )
}

/**
 * Sends queued bills on WhatsApp in the background, one at a time, while StockPilot is open.
 * Only one tab sends at a time (browser lock), and the server refuses to send the same bill to the
 * same number twice — so a refresh or a lost connection never makes a duplicate.
 */
export default function WaQueueRunner() {
  const toast = useToast()
  const [sale, setSale] = useState<SaleDetail | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const rendered = useRef<(() => void) | null>(null)
  const busy = useRef(false)

  // a bill left "sending" by a closed tab goes back in line (the server stops a double send)
  useEffect(() => {
    updateQueue((jobs) => jobs.map((j) => (j.state === 'sending' ? { ...j, state: 'waiting' } : j)))
  }, [])

  useEffect(() => {
    let stopped = false

    /** draw the bill off-screen and wait until it's on the page */
    const draw = (s: SaleDetail) =>
      new Promise<HTMLElement>((resolve) => {
        rendered.current = () => resolve(boxRef.current!.firstElementChild as HTMLElement)
        setSale(s)
      })

    const sendOne = async (job: WaJob) => {
      updateQueue((jobs) => jobs.map((j) => (j.saleId === job.saleId ? { ...j, state: 'sending' } : j)))
      let status: number | undefined
      try {
        const { data, error } = await supabase.from('sales').select('*, sale_items(*)').eq('id', job.saleId).single()
        if (error || !data) {
          status = 404
          throw new Error(error?.message?.includes('0 rows') || !data ? 'Bill not found (deleted?)' : errMsg(error))
        }
        await shopReady()
        const el = await draw(data as SaleDetail)
        await imagesLoaded(el)
        await wait(50)
        const pdf = await billPdfBase64(el)
        const res = await supabase.functions.invoke('whatsapp-send', {
          body: { sale_id: job.saleId, phone: job.phone, pdf, filename: `Bill-${job.saleId}.pdf`, auto: true },
        })
        if (res.error) {
          let msg = errMsg(res.error)
          const ctx = (res.error as { context?: Response }).context
          status = ctx?.status
          try {
            const j = ctx ? await ctx.json() : null
            if (j?.error) msg = j.error
          } catch {
            /* keep generic message */
          }
          throw new Error(msg)
        }
        updateQueue((jobs) => jobs.filter((j) => j.saleId !== job.saleId))
        if (!(res.data as { duplicate?: boolean })?.duplicate) toast(`Bill #${job.saleId} sent on WhatsApp`)
      } catch (e) {
        const msg = errMsg(e)
        const tries = job.tries + 1
        const give = permanent(status, msg) || tries >= MAX_TRIES
        updateQueue((jobs) =>
          jobs.map((j) =>
            j.saleId === job.saleId
              ? { ...j, tries, error: msg, state: give ? 'failed' : 'waiting', nextAt: give ? 0 : Date.now() + backoff(tries) }
              : j,
          ),
        )
        if (give) toast(`WhatsApp bill #${job.saleId} not sent: ${msg}`, false)
      } finally {
        setSale(null)
      }
    }

    const run = async () => {
      if (busy.current || stopped || !navigator.onLine) return
      const next = readQueue().find((j) => j.state === 'waiting' && j.nextAt <= Date.now())
      if (!next) return
      busy.current = true
      try {
        // one tab at a time; tabs without the lock API just send
        if ('locks' in navigator) {
          await navigator.locks.request('stockpilot-wa-send', { ifAvailable: true }, async (lock) => {
            if (!lock) return
            // send everything that's ready, one by one
            for (;;) {
              const job = readQueue().find((j) => j.state === 'waiting' && j.nextAt <= Date.now())
              if (!job || stopped) break
              await sendOne(job)
            }
          })
        } else {
          await sendOne(next)
        }
      } finally {
        busy.current = false
      }
    }

    run()
    const t = setInterval(run, 5_000)
    const kick = () => setTimeout(run, 300)
    window.addEventListener('stockpilot-waqueue', kick)
    window.addEventListener('online', kick)
    return () => {
      stopped = true
      clearInterval(t)
      window.removeEventListener('stockpilot-waqueue', kick)
      window.removeEventListener('online', kick)
    }
  }, [toast])

  // tell sendOne the bill is on the page
  useEffect(() => {
    if (sale && boxRef.current?.firstElementChild) {
      rendered.current?.()
      rendered.current = null
    }
  }, [sale])

  return createPortal(
    <div ref={boxRef} aria-hidden style={{ position: 'fixed', left: -20000, top: 0, width: '210mm', pointerEvents: 'none' }}>
      {sale && <Receipt sale={sale} domId="receipt-bg" />}
    </div>,
    document.body,
  )
}
