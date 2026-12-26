// In-app toasts in place of window.alert(). Mounted once in __root.tsx.

import * as React from 'react'
import { XIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

type ToastKind = 'success' | 'error'
type ToastItem = { id: number; kind: ToastKind; text: string }

export interface ToastApi {
  success: (text: string) => void
  error: (text: string) => void
}

const DURATION_MS: Record<ToastKind, number> = { success: 4000, error: 10000 }

/** dialog.tsx keeps a modal open on a press inside this region. */
export const TOAST_REGION_SELECTOR = '[data-toast-region]'

const ToastContext = React.createContext<ToastApi | null>(null)

function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  React.useEffect(() => {
    const timer = setTimeout(() => onDismiss(item.id), DURATION_MS[item.kind])
    return () => clearTimeout(timer)
  }, [item, onDismiss])

  return (
    <div
      role={item.kind === 'error' ? 'alert' : 'status'}
      className={cn(
        'pointer-events-auto flex w-full items-start gap-3 rounded-lg border bg-white p-3 text-sm shadow-lg',
        item.kind === 'error' ? 'border-red-300 text-red-700' : 'border-green-300 text-green-800',
      )}
    >
      <p className="max-h-40 min-w-0 flex-1 overflow-y-auto whitespace-pre-line break-words">{item.text}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => onDismiss(item.id)}
        className="shrink-0 rounded-sm p-1 opacity-70 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-[#8B1538] outline-none"
      >
        <XIcon className="size-4" />
      </button>
    </div>
  )
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([])
  const nextId = React.useRef(0)

  const api = React.useMemo<ToastApi>(() => {
    const add = (kind: ToastKind, text: string) => {
      const id = ++nextId.current
      setItems((prev) => [...prev, { id, kind, text }])
    }
    return {
      success: (text) => add('success', text),
      error: (text) => add('error', text),
    }
  }, [])

  const dismiss = React.useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* aria-live keeps the region exposed while a modal dialog hides the page. */}
      <div
        data-toast-region
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col gap-2 p-4 sm:left-auto sm:w-96"
      >
        {items.map((item) => (
          <Toast key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastApi {
  const api = React.useContext(ToastContext)
  if (!api) throw new Error('useToast requires ToastProvider')
  return api
}
