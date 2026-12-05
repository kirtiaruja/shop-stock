import { useMemo, useRef, useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import { inputCls } from './ui'

/**
 * Dropdown you can type in: shows the matching options, or lets you keep a new value.
 * Keyboard: ↑ ↓ to move, Enter to pick, Esc to close.
 */
export default function SearchSelect({
  value,
  onChange,
  options,
  placeholder,
  ariaLabel,
  disabled,
  onPick,
}: {
  value: string
  onChange: (v: string) => void
  options: string[]
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
  /** called when an option (or a new value) is chosen; without it the choice goes to onChange */
  onPick?: (v: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const t = value.trim().toLowerCase()
  const shown = useMemo(() => {
    const all = [...new Set(options.filter(Boolean))].sort((a, b) => a.localeCompare(b))
    if (!t) return all
    // options containing the typed text, the ones starting with it first
    return all.filter((o) => o.toLowerCase().includes(t)).sort((a, b) => Number(!a.toLowerCase().startsWith(t)) - Number(!b.toLowerCase().startsWith(t)))
  }, [options, t])
  const exact = shown.some((o) => o.toLowerCase() === t)

  const pick = (v: string) => {
    if (onPick) onPick(v)
    else onChange(v)
    setOpen(false)
  }

  return (
    <div
      ref={box}
      className="relative"
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget as Node)) setOpen(false)
      }}
    >
      <input
        value={value}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
          setHi(0)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            setHi((h) => Math.min(h + 1, shown.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setHi((h) => Math.max(h - 1, 0))
          } else if (e.key === 'Enter' && open && shown[hi]) {
            e.preventDefault()
            pick(shown[hi])
          } else if (e.key === 'Enter' && onPick && value.trim()) {
            e.preventDefault()
            pick(value.trim())
          } else if (e.key === 'Escape' && open) {
            e.stopPropagation()
            setOpen(false)
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={open}
        autoComplete="off"
        className={`${inputCls} pr-8`}
      />
      <button
        type="button"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
        className="absolute inset-y-0 right-0 flex items-center px-2 text-slate-400"
        aria-label="Show options"
        disabled={disabled}
      >
        <ChevronDown className="h-4 w-4" />
      </button>
      {open && !disabled && (shown.length > 0 || (t && !exact)) && (
        <ul role="listbox" className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg">
          {shown.map((o, i) => (
            <li key={o}>
              <button
                type="button"
                role="option"
                aria-selected={o === value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                onMouseEnter={() => setHi(i)}
                className={`block w-full px-3 py-1.5 text-left ${i === hi ? 'bg-indigo-50 text-indigo-800' : 'text-slate-700'} ${o === value ? 'font-semibold' : ''}`}
              >
                {o}
              </button>
            </li>
          ))}
          {t && !exact && (
            <li className="border-t border-slate-100">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(value.trim())}
                className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-emerald-700 hover:bg-emerald-50"
              >
                <Plus className="h-3.5 w-3.5" /> Use new “{value.trim()}”
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
