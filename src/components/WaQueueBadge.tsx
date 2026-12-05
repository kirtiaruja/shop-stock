import { Link } from 'react-router-dom'
import { MessageCircle } from 'lucide-react'
import { useWaQueue } from '../lib/waQueue'

/** Top bar: how many bills are still going out on WhatsApp (red if some failed). */
export default function WaQueueBadge() {
  const jobs = useWaQueue()
  if (!jobs.length) return null
  const failed = jobs.filter((j) => j.state === 'failed').length
  const pending = jobs.length - failed
  return (
    <Link
      to="/whatsapp"
      title={failed ? `${failed} WhatsApp bill(s) not sent — tap to see` : `Sending ${pending} bill(s) on WhatsApp`}
      className={`relative inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium ${failed ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}
    >
      <MessageCircle className={`h-4 w-4 ${pending && !failed ? 'animate-pulse' : ''}`} />
      <span className="hidden sm:inline">{failed ? `${failed} not sent` : `Sending ${pending}`}</span>
      <span className="sm:hidden">{failed || pending}</span>
    </Link>
  )
}
