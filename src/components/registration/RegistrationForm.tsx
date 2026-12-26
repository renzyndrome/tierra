import { useCallback, useEffect, useState } from 'react'
import {
  getRegistrationOptions,
  submitRegistration,
  type RegistrationOptions,
} from '../../server/functions/memberRegistration'
import { getDeviceKey } from '../../lib/deviceKey'
import { registrationSchema } from '../../lib/registration'

const EMPTY = {
  firstName: '',
  lastName: '',
  birthdayMonth: '',
  birthdayDay: '',
  birthYear: '',
  phone: '',
  email: '',
  satelliteId: '',
  cellGroupId: '',
  disciplerName: '',
  yearJoined: '',
}

type TextField = keyof typeof EMPTY

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const FIELD =
  'w-full px-4 py-3 text-base border border-gray-300 rounded-xl bg-white focus:ring-2 focus:ring-[#8B1538] focus:border-transparent outline-none'
const BUTTON =
  'w-full py-4 bg-[#8B1538] hover:bg-[#6B0F2B] disabled:opacity-60 text-white rounded-xl font-semibold text-lg'

interface RegistrationFormProps {
  qrToken: string
  onClose: () => void
}

export function RegistrationForm({ qrToken, onClose }: RegistrationFormProps) {
  const [options, setOptions] = useState<RegistrationOptions | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [values, setValues] = useState(EMPTY)
  const [ministryIds, setMinistryIds] = useState<string[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [status, setStatus] = useState<'linked' | 'pending' | null>(null)

  const load = useCallback(async () => {
    setLoadFailed(false)
    try {
      setOptions(await getRegistrationOptions({ data: { qrToken } }))
    } catch {
      setLoadFailed(true)
    }
  }, [qrToken])

  useEffect(() => {
    load()
  }, [load])

  const set = (name: TextField) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = e.target.value
    // A circle belongs to one satellite, so a new satellite clears it.
    setValues((v) => ({ ...v, [name]: value, ...(name === 'satelliteId' ? { cellGroupId: '' } : {}) }))
  }

  const toggleMinistry = (id: string) =>
    setMinistryIds((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitError('')
    const form = { ...values, ministryIds }
    const parsed = registrationSchema.safeParse(form)
    if (!parsed.success) {
      const next: Record<string, string> = {}
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message
      setErrors(next)
      document.getElementById(`reg-${String(parsed.error.issues[0].path[0])}`)?.focus()
      return
    }
    setErrors({})
    setSubmitting(true)
    try {
      const res = await submitRegistration({ data: { qrToken, deviceKey: getDeviceKey(), form } })
      setStatus(res.status)
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Registration failed. Retry.')
    } finally {
      setSubmitting(false)
    }
  }

  const errorLine = (name: string) =>
    errors[name] ? (
      <p id={`reg-${name}-error`} role="alert" className="mt-1 text-sm text-red-600">
        {errors[name]}
      </p>
    ) : null

  const props = (name: TextField) => ({
    id: `reg-${name}`,
    value: values[name],
    onChange: set(name),
    className: FIELD,
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `reg-${name}-error` : undefined,
  })

  const field = (name: TextField, label: string, control: React.ReactNode) => (
    <div>
      <label htmlFor={`reg-${name}`} className="block text-sm font-medium text-gray-700 mb-1">
        {label}
      </label>
      {control}
      {errorLine(name)}
    </div>
  )

  if (status) {
    return (
      <div role="status" className="rounded-2xl bg-white p-8 text-center shadow-2xl">
        <p className="mb-6 text-lg font-semibold text-gray-900">
          {status === 'linked' ? 'Phone set up.' : 'Registration under review.'}
        </p>
        <button type="button" onClick={onClose} className={BUTTON}>
          Done
        </button>
      </div>
    )
  }

  const circles = options?.satellites.find((s) => s.id === values.satelliteId)?.circles ?? []

  return (
    <div className="rounded-2xl bg-white p-6 shadow-2xl">
      <h1 className="mb-4 text-center text-2xl font-bold text-[#8B1538]">Phone setup</h1>
      {!options ? (
        <div className="py-6 text-center">
          <p className="mb-4 text-gray-600">{loadFailed ? 'Lists failed to load.' : 'Loading…'}</p>
          {loadFailed && (
            <button type="button" onClick={load} className={BUTTON}>
              Retry
            </button>
          )}
          <button type="button" onClick={onClose} className="w-full py-3 text-sm font-medium text-gray-600">
            Cancel
          </button>
        </div>
      ) : (
        <form noValidate onSubmit={submit} className="space-y-4">
          {field('firstName', 'First name', <input {...props('firstName')} type="text" autoComplete="given-name" autoCapitalize="words" />)}
          {field('lastName', 'Last name', <input {...props('lastName')} type="text" autoComplete="family-name" autoCapitalize="words" />)}
          <div className="grid grid-cols-2 gap-3">
            {field(
              'birthdayMonth',
              'Birth month',
              <select {...props('birthdayMonth')}>
                <option value="">Select</option>
                {MONTHS.map((month, i) => (
                  <option key={month} value={i + 1}>
                    {month}
                  </option>
                ))}
              </select>,
            )}
            {field('birthdayDay', 'Birth day', <input {...props('birthdayDay')} type="text" inputMode="numeric" maxLength={2} />)}
          </div>
          {field('birthYear', 'Birth year (optional)', <input {...props('birthYear')} type="text" inputMode="numeric" maxLength={4} />)}
          {field('phone', 'Mobile number', <input {...props('phone')} type="tel" inputMode="tel" autoComplete="tel" />)}
          {field('email', 'Email address', <input {...props('email')} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" />)}
          {field(
            'satelliteId',
            'Satellite',
            <select {...props('satelliteId')}>
              <option value="">Select</option>
              {options.satellites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>,
          )}
          {field(
            'cellGroupId',
            'Quest Circle (optional)',
            <select {...props('cellGroupId')} disabled={circles.length === 0}>
              <option value="">None</option>
              {circles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>,
          )}
          {field('disciplerName', 'Discipler name (optional)', <input {...props('disciplerName')} type="text" autoCapitalize="words" />)}
          {options.ministries.length > 0 && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-gray-700">Ministries (optional)</legend>
              {options.ministries.map((m) => (
                <label key={m.id} className="flex min-h-11 items-center gap-3 text-gray-700">
                  <input
                    type="checkbox"
                    checked={ministryIds.includes(m.id)}
                    onChange={() => toggleMinistry(m.id)}
                    className="h-5 w-5 accent-[#8B1538]"
                  />
                  {m.name}
                </label>
              ))}
            </fieldset>
          )}
          {field('yearJoined', 'Year joined (optional)', <input {...props('yearJoined')} type="text" inputMode="numeric" maxLength={4} />)}
          {submitError && (
            <p role="alert" className="text-center text-sm text-red-600">
              {submitError}
            </p>
          )}
          <button type="submit" disabled={submitting} className={BUTTON}>
            {submitting ? 'Submitting…' : 'Submit registration'}
          </button>
          <button type="button" onClick={onClose} className="w-full py-3 text-sm font-medium text-gray-600">
            Cancel
          </button>
        </form>
      )}
    </div>
  )
}
