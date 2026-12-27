import type { ReactNode } from 'react'

export const CONTROL =
  'h-12 w-full rounded-xl border border-gray-300 bg-white px-4 text-base text-gray-900 outline-none focus:border-transparent focus:ring-2 focus:ring-gray-900 disabled:bg-gray-100 disabled:text-gray-500 aria-[invalid=true]:border-red-600'
export const LABEL = 'mb-1.5 block text-sm font-medium text-gray-700'

/** Ids and ARIA state that tie a control to its hint and error. */
export function controlProps(name: string, error: string | undefined, hint?: string) {
  const describedBy = [hint && `reg-${name}-hint`, error && `reg-${name}-error`].filter(Boolean).join(' ')
  return { id: `reg-${name}`, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy || undefined }
}

export function ErrorLine({ name, error }: { name: string; error: string | undefined }) {
  if (!error) return null
  return (
    <p id={`reg-${name}-error`} role="alert" className="mt-1 text-sm text-red-600">
      {error}
    </p>
  )
}

interface FieldProps {
  name: string
  label: string
  optional?: boolean
  hint?: string
  error?: string
  children: ReactNode
}

export function Field({ name, label, optional, hint, error, children }: FieldProps) {
  return (
    <div>
      <label htmlFor={`reg-${name}`} className={LABEL}>
        {label}
        {optional && <span className="font-normal text-gray-500"> (optional)</span>}
      </label>
      {children}
      {hint && (
        <p id={`reg-${name}-hint`} className="mt-1 text-sm text-gray-500">
          {hint}
        </p>
      )}
      <ErrorLine name={name} error={error} />
    </div>
  )
}
