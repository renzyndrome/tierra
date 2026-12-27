import { useEffect, useRef, useState } from 'react'
import { CONTROL, controlProps } from './fields'

const NONE = { id: '', name: 'No circle' }

interface CirclePickerProps {
  circles: { id: string; name: string }[]
  value: string
  disabled: boolean
  hint?: string
  error?: string
  onChange: (id: string) => void
}

/** Searchable circle list that opens in the page flow, under the input. */
export function CirclePicker({ circles, value, disabled, hint, error, onChange }: CirclePickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const selected = circles.find((c) => c.id === value)
  const q = query.trim().toLowerCase()
  const matches = circles.filter((c) => c.name.toLowerCase().includes(q))
  const rows = [NONE, ...matches]

  // The input moves to the top so the on-screen keyboard leaves the list visible.
  // The keyboard resizes the viewport after focus, hence the second scroll.
  useEffect(() => {
    if (!open) return
    const show = () => rootRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    show()
    window.visualViewport?.addEventListener('resize', show)
    return () => window.visualViewport?.removeEventListener('resize', show)
  }, [open])

  useEffect(() => {
    const list = listRef.current
    const row = list?.children[active] as HTMLElement | undefined
    if (!list || !row) return
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight
    }
  }, [active])

  const show = () => {
    if (open) return
    setOpen(true)
    setQuery('')
    setActive(0)
  }

  const close = () => {
    setOpen(false)
    setQuery('')
  }

  const choose = (id: string) => {
    onChange(id)
    close()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') return close()
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return
    e.preventDefault()
    if (!open) return show()
    if (e.key === 'Enter') return choose(rows[active]?.id ?? '')
    setActive((i) => Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), rows.length - 1))
  }

  return (
    <div ref={rootRef} className="scroll-mt-3">
      <div className="flex gap-2">
        <input
          {...controlProps('cellGroupId', error, hint)}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls="reg-cellGroupId-list"
          aria-activedescendant={open ? `reg-cellGroupId-option-${active}` : undefined}
          autoComplete="off"
          disabled={disabled}
          placeholder={selected?.name ?? 'Search circles'}
          value={open ? query : (selected?.name ?? '')}
          onChange={(e) => {
            const next = e.target.value
            const found = circles.some((c) => c.name.toLowerCase().includes(next.trim().toLowerCase()))
            setOpen(true)
            setQuery(next)
            setActive(next.trim() && found ? 1 : 0)
          }}
          onFocus={show}
          onClick={show}
          onBlur={close}
          onKeyDown={onKeyDown}
          className={CONTROL}
        />
        {selected && (
          <button
            type="button"
            aria-label="Clear circle"
            onClick={() => choose('')}
            className="h-12 w-12 shrink-0 rounded-xl border border-gray-300 text-xl text-gray-600"
          >
            ×
          </button>
        )}
      </div>
      {open && (
        <div
          // Keeps focus on the input while the list is tapped or dragged.
          onMouseDown={(e) => e.preventDefault()}
          className="mt-1 overflow-hidden rounded-xl border border-gray-300 bg-white"
        >
          <ul
            ref={listRef}
            id="reg-cellGroupId-list"
            role="listbox"
            aria-label="Quest Circles"
            className="relative max-h-56 overflow-y-auto overscroll-contain"
          >
            {rows.map((row, i) => (
              <li
                key={row.id || 'none'}
                id={`reg-cellGroupId-option-${i}`}
                role="option"
                aria-selected={row.id === value}
                onClick={() => choose(row.id)}
                className={`flex min-h-11 cursor-pointer items-center px-4 py-2 text-base ${
                  i === active ? 'bg-gray-100' : ''
                } ${row.id === value ? 'font-semibold text-gray-900' : 'text-gray-700'}`}
              >
                {row.name}
              </li>
            ))}
          </ul>
          {matches.length === 0 && <p className="px-4 py-3 text-sm text-gray-500">No matches</p>}
        </div>
      )}
    </div>
  )
}
