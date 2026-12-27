import { useEffect, useRef, useState } from 'react'
import { CONTROL, controlProps } from './fields'
import { useListScroll } from './useListScroll'

interface YearFieldProps {
  name: string
  value: string
  min: number
  max: number
  placeholder: string
  /** Label of a first row that clears the value. */
  emptyLabel?: string
  required?: boolean
  autoComplete?: string
  error?: string
  onChange: (year: string) => void
}

/** Typed year with a list, newest first, that opens under the input. */
export function YearField({
  name,
  value,
  min,
  max,
  placeholder,
  emptyLabel,
  required,
  autoComplete = 'off',
  error,
  onChange,
}: YearFieldProps) {
  const [open, setOpen] = useState(false)
  // The list filters only after typing, so a filled field still opens the full list.
  const [typed, setTyped] = useState(false)
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const years = Array.from({ length: max - min + 1 }, (_, i) => {
    const year = String(max - i)
    return { value: year, label: year }
  })
  const all = emptyLabel ? [{ value: '', label: emptyLabel }, ...years] : years
  const rows = typed && value ? years.filter((y) => y.value.startsWith(value)) : all
  const expanded = open && rows.length > 0

  useListScroll(expanded, active, rootRef, listRef)

  const close = () => {
    setOpen(false)
    setTyped(false)
  }

  const show = () => {
    if (open) return
    setOpen(true)
    setTyped(false)
    setActive(Math.max(all.findIndex((row) => row.value === value), 0))
  }

  const choose = (year: string) => {
    onChange(year)
    close()
  }

  // Blur misses a tap on empty page space in some phone browsers.
  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent) => {
      const target = e.target as Element
      if (rootRef.current?.contains(target) || target.closest?.(`label[for="reg-${name}"]`)) return
      close()
    }
    document.addEventListener('click', outside)
    return () => document.removeEventListener('click', outside)
  }, [open, name])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return show()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => Math.min(Math.max(i + step, 0), Math.max(rows.length - 1, 0)))
    } else if (e.key === 'Escape') {
      close()
    } else if (e.key === 'Enter' && expanded) {
      // A closed list leaves Enter to the form.
      e.preventDefault()
      choose(rows[active]?.value ?? value)
    }
  }

  return (
    <div ref={rootRef} className="scroll-mt-3">
      {/* Keeps focus on the input while the chevron or the list is tapped or dragged. */}
      <div className="relative" onMouseDown={(e) => e.target !== inputRef.current && e.preventDefault()}>
        <input
          {...controlProps(name, error)}
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={`reg-${name}-list`}
          aria-activedescendant={expanded ? `reg-${name}-option-${active}` : undefined}
          required={required}
          inputMode="numeric"
          pattern="[0-9]{4}"
          maxLength={4}
          autoComplete={autoComplete}
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            const next = e.target.value.replace(/\D/g, '').slice(0, 4)
            const complete = next.length === 4 && Number(next) >= min && Number(next) <= max
            onChange(next)
            setOpen(!complete)
            setTyped(!complete)
            setActive(0)
          }}
          onFocus={show}
          onClick={show}
          onBlur={close}
          onKeyDown={onKeyDown}
          className={`${CONTROL} !pl-2 !pr-8`}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => {
            if (open) return close()
            inputRef.current?.focus()
            show()
          }}
          className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-gray-600"
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
            <path d="M5 8l5 5 5-5" />
          </svg>
        </button>
      </div>
      {expanded && (
        <ul
          ref={listRef}
          id={`reg-${name}-list`}
          role="listbox"
          aria-label="Years"
          onMouseDown={(e) => e.preventDefault()}
          className="relative mt-1 max-h-60 overflow-y-auto overscroll-contain rounded-xl border border-gray-300 bg-white"
        >
          {rows.map((row, i) => (
            <li
              key={row.value || 'none'}
              id={`reg-${name}-option-${i}`}
              role="option"
              aria-selected={row.value === value}
              onClick={() => choose(row.value)}
              className={`flex min-h-11 cursor-pointer items-center px-2 py-2 text-base ${
                i === active ? 'bg-gray-100' : ''
              } ${row.value === value ? 'font-semibold text-gray-900' : 'text-gray-700'}`}
            >
              {row.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
