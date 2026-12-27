import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getRegistrationOptions,
  submitRegistration,
  type RegistrationOptions,
} from '../../server/functions/memberRegistration'
import { getDeviceKey } from '../../lib/deviceKey'
import { REGISTRATION_STEPS, registrationStepErrors } from '../../lib/registration'
import { churchToday } from '../../lib/sessionSchedule'
import { BirthdayField } from './BirthdayField'
import { CirclePicker } from './CirclePicker'
import { YearField } from './YearField'
import { CONTROL, ErrorLine, Field, LABEL, controlProps } from './fields'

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

const FIRST_JOINED_YEAR = 1990
const LAST_STEP = REGISTRATION_STEPS.length - 1

const BUTTON =
  'w-full py-4 bg-[#8B1538] hover:bg-[#6B0F2B] disabled:opacity-60 text-white rounded-xl font-semibold text-lg'
const SECONDARY = 'rounded-xl border border-gray-300 px-5 text-base font-medium text-gray-700 disabled:opacity-60'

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

  const [step, setStep] = useState(0)
  const headingRef = useRef<HTMLHeadingElement>(null)
  // The element to focus after the next render, if any.
  const focusRef = useRef<string | null>(null)

  useEffect(() => {
    const target = focusRef.current
    if (!target) return
    focusRef.current = null
    if (target === 'heading') headingRef.current?.focus()
    else document.getElementById(`reg-${target}`)?.focus()
  }, [step, errors])

  const update = (next: Partial<typeof EMPTY>) => {
    setValues((v) => ({ ...v, ...next }))
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => !(name in next))))
  }

  const set = (name: TextField) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    update({ [name]: e.target.value })

  const toggleMinistry = (id: string) =>
    setMinistryIds((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]))

  const goTo = (next: number) => {
    focusRef.current = 'heading'
    setErrors({})
    setSubmitError('')
    setStep(next)
  }

  const showErrors = (at: number, next: Record<string, string>) => {
    focusRef.current = Object.keys(next)[0]
    setStep(at)
    setErrors(next)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitError('')
    const form = { ...values, ministryIds }
    // Next checks this step only. Submit checks every step again.
    for (let at = step === LAST_STEP ? 0 : step; at <= step; at++) {
      const found = registrationStepErrors(at, form)
      // The list starts later than the earliest year the shared rules accept.
      const joined = form.yearJoined
      if (at === LAST_STEP && !found.yearJoined && joined && !(joined.length === 4 && Number(joined) >= FIRST_JOINED_YEAR)) {
        found.yearJoined = 'Year invalid.'
      }
      if (Object.keys(found).length > 0) return showErrors(at, found)
    }
    if (step < LAST_STEP) return goTo(step + 1)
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

  if (status) {
    return (
      <div role="status" className="rounded-2xl bg-white p-8 text-center shadow-2xl">
        <p className="mb-6 text-lg font-semibold text-gray-900">
          {status === 'linked' ? 'Registered.' : 'Registration under review.'}
        </p>
        <button type="button" onClick={onClose} className={BUTTON}>
          Done
        </button>
      </div>
    )
  }

  const circles = options?.satellites.find((s) => s.id === values.satelliteId)?.circles ?? []
  const thisYear = Number(churchToday().slice(0, 4))

  const input = (
    name: TextField,
    label: string,
    attrs: React.InputHTMLAttributes<HTMLInputElement>,
    extra: { hint?: string; optional?: boolean } = {},
  ) => (
    <Field name={name} label={label} error={errors[name]} {...extra}>
      <input
        {...controlProps(name, errors[name], extra.hint)}
        {...attrs}
        value={values[name]}
        onChange={set(name)}
        className={CONTROL}
      />
    </Field>
  )

  const nameAndBirthday = (
    <>
      {input('firstName', 'First name', { type: 'text', autoComplete: 'given-name', autoCapitalize: 'words' })}
      {input('lastName', 'Last name', { type: 'text', autoComplete: 'family-name', autoCapitalize: 'words' })}
      <BirthdayField value={values} errors={errors} onChange={update} />
    </>
  )

  const contact = (
    <>
      {input(
        'phone',
        'Mobile number',
        { type: 'tel', inputMode: 'tel', autoComplete: 'tel', placeholder: '09171234567' },
        { hint: '11 digits, starts with 09' },
      )}
      {input(
        'email',
        'Email address',
        { type: 'email', inputMode: 'email', autoComplete: 'email', autoCapitalize: 'none' },
        { hint: 'Used for the account login' },
      )}
    </>
  )

  const church = options && (
    <>
      <Field name="satelliteId" label="Satellite" error={errors.satelliteId}>
        <select
          {...controlProps('satelliteId', errors.satelliteId)}
          value={values.satelliteId}
          // A circle belongs to one satellite, so a new satellite clears it.
          onChange={(e) => update({ satelliteId: e.target.value, cellGroupId: '' })}
          className={CONTROL}
        >
          <option value="">Select</option>
          {options.satellites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>
      <Field
        name="cellGroupId"
        label="Quest Circle"
        optional
        hint={values.satelliteId ? undefined : 'Satellite first'}
        error={errors.cellGroupId}
      >
        <CirclePicker
          circles={circles}
          value={values.cellGroupId}
          disabled={!values.satelliteId}
          hint={values.satelliteId ? undefined : 'Satellite first'}
          error={errors.cellGroupId}
          onChange={(cellGroupId) => update({ cellGroupId })}
        />
      </Field>
      {input(
        'disciplerName',
        'Discipler name',
        { type: 'text', autoComplete: 'off', autoCapitalize: 'words' },
        { optional: true, hint: 'Full name of the discipler' },
      )}
      {options.ministries.length > 0 && (
        <fieldset id="reg-ministryIds">
          <legend className={LABEL}>
            Ministries<span className="font-normal text-gray-500"> (optional)</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {options.ministries.map((m) => {
              const on = ministryIds.includes(m.id)
              return (
                <button
                  key={m.id}
                  id={`reg-ministry-${m.id}`}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleMinistry(m.id)}
                  className={`min-h-11 rounded-full border px-4 py-2 text-base ${
                    on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white text-gray-700'
                  }`}
                >
                  {m.name}
                </button>
              )
            })}
          </div>
          <ErrorLine name="ministryIds" error={errors.ministryIds} />
        </fieldset>
      )}
      <Field name="yearJoined" label="Year joined" optional error={errors.yearJoined}>
        <YearField
          name="yearJoined"
          placeholder="Not sure"
          emptyLabel="Not sure"
          min={FIRST_JOINED_YEAR}
          max={thisYear}
          value={values.yearJoined}
          error={errors.yearJoined}
          onChange={(yearJoined) => update({ yearJoined })}
        />
      </Field>
    </>
  )

  return (
    <div className="rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
      <h1 className="mb-4 text-center text-2xl font-bold text-[#8B1538]">Quest Laguna account</h1>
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
        <form noValidate onSubmit={submit}>
          <p className="text-sm text-gray-500">
            Step {step + 1} of {REGISTRATION_STEPS.length}
          </p>
          <div
            role="progressbar"
            aria-label="Progress"
            aria-valuemin={1}
            aria-valuemax={REGISTRATION_STEPS.length}
            aria-valuenow={step + 1}
            className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-200"
          >
            <div
              className="h-full bg-gray-800"
              style={{ width: `${((step + 1) / REGISTRATION_STEPS.length) * 100}%` }}
            />
          </div>
          <h2 ref={headingRef} tabIndex={-1} className="mb-4 mt-4 text-lg font-semibold text-gray-900 outline-none">
            {REGISTRATION_STEPS[step].title}
          </h2>
          <div className="space-y-5">{[nameAndBirthday, contact, church][step]}</div>
          {submitError && (
            <p role="alert" className="mt-4 text-center text-sm text-red-600">
              {submitError}
            </p>
          )}
          <div className="mt-6 flex gap-3">
            {step > 0 && (
              <button
                id="reg-back"
                type="button"
                onClick={() => goTo(step - 1)}
                disabled={submitting}
                className={SECONDARY}
              >
                Back
              </button>
            )}
            <button id={step === LAST_STEP ? 'reg-submit' : 'reg-next'} type="submit" disabled={submitting} className={BUTTON}>
              {step < LAST_STEP ? 'Next' : submitting ? 'Submitting…' : 'Submit registration'}
            </button>
          </div>
          <button
            id="reg-cancel"
            type="button"
            onClick={onClose}
            className="mt-2 min-h-11 w-full text-base font-medium text-gray-600"
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  )
}
