import { daysInMonth } from '../../lib/registration'
import { churchToday } from '../../lib/sessionSchedule'
import { CONTROL, ErrorLine, LABEL, controlProps } from './fields'

const FIRST_YEAR = 1920

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export interface Birthday {
  birthdayMonth: string
  birthdayDay: string
  birthYear: string
}

interface BirthdayFieldProps {
  value: Birthday
  errors: Record<string, string>
  onChange: (next: Partial<Birthday>) => void
}

export function BirthdayField({ value, errors, onChange }: BirthdayFieldProps) {
  const thisYear = Number(churchToday().slice(0, 4))
  const years = Array.from({ length: thisYear - FIRST_YEAR + 1 }, (_, i) => String(thisYear - i))
  const days = Array.from(
    { length: daysInMonth(value.birthYear, value.birthdayMonth) },
    (_, i) => String(i + 1),
  )

  // A day the new month or year lacks is cleared.
  const change = (name: keyof Birthday, next: string) => {
    const merged = { ...value, [name]: next }
    const tooLate = Number(merged.birthdayDay) > daysInMonth(merged.birthYear, merged.birthdayMonth)
    onChange({ [name]: next, ...(tooLate ? { birthdayDay: '' } : {}) })
  }

  const select = (name: keyof Birthday, label: string, options: { value: string; label: string }[]) => (
    <div>
      <label htmlFor={`reg-${name}`} className="sr-only">
        {label}
      </label>
      <select
        {...controlProps(name, errors[name])}
        required
        value={value[name]}
        onChange={(e) => change(name, e.target.value)}
        className={`${CONTROL} !px-1.5`}
      >
        <option value="">{label}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )

  return (
    <fieldset>
      <legend className={LABEL}>Birthday</legend>
      <div className="grid grid-cols-[1.6fr_1fr_1.2fr] gap-2">
        {select('birthdayMonth', 'Month', MONTHS.map((label, i) => ({ value: String(i + 1), label })))}
        {select('birthdayDay', 'Day', days.map((d) => ({ value: d, label: d })))}
        {select('birthYear', 'Year', years.map((y) => ({ value: y, label: y })))}
      </div>
      <ErrorLine name="birthdayMonth" error={errors.birthdayMonth} />
      <ErrorLine name="birthdayDay" error={errors.birthdayDay} />
      <ErrorLine name="birthYear" error={errors.birthYear} />
    </fieldset>
  )
}
