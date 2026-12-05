import { a4Copy } from '../components/Receipt'

/**
 * The bill on screen → A4 PDF (base64) for WhatsApp, the bill at the top of the page like Vyapar's.
 * Uses the same copy as printing, so the PDF looks exactly like the printed bill
 * (logo, Marathi/Hindi text and all).
 */
export async function billPdfBase64(from?: HTMLElement | null): Promise<string> {
  const box = a4Copy(from)
  if (!box) throw new Error('Bill not on screen')
  document.body.appendChild(box)
  try {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')])
    const canvas = await html2canvas(box, { scale: 2.5, backgroundColor: '#ffffff', useCORS: true, logging: false })
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
    const margin = 20 // left / right
    const top = 8
    const pageW = 210 - margin * 2
    const pageH = 297 - top * 2
    const pxPerMm = canvas.width / pageW
    const fullH = canvas.height / pxPerMm
    if (fullH <= pageH * 1.04) {
      // one page (shrink a hair if it is just over)
      const k = Math.min(1, pageH / fullH)
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', margin + (pageW * (1 - k)) / 2, top, pageW * k, fullH * k)
    } else {
      // long bill: cut into pages
      const slicePx = Math.floor(pageH * pxPerMm)
      for (let y = 0, page = 0; y < canvas.height; y += slicePx, page++) {
        const h = Math.min(slicePx, canvas.height - y)
        const part = document.createElement('canvas')
        part.width = canvas.width
        part.height = h
        part.getContext('2d')!.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h)
        if (page > 0) pdf.addPage()
        pdf.addImage(part.toDataURL('image/jpeg', 0.9), 'JPEG', margin, top, pageW, h / pxPerMm)
      }
    }
    return pdf.output('datauristring').split(',')[1]
  } finally {
    box.remove()
  }
}
