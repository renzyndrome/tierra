import { daysInMonth } from '../../lib/registration'
import { churchToday } from '../../lib/sessionSchedule'
import { CONTROL, ErrorLine, LABEL, controlProps } from './fields'
import { YearField } from './YearField'

const FIRST_BIRTH_YEAR = 1920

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
      <div className="grid grid-cols-[1.5fr_1fr_1.35fr] items-start gap-2">
        {select('birthdayMonth', 'Month', MONTHS.map((label, i) => ({ value: String(i + 1), label })))}
        {select('birthdayDay', 'Day', days.map((d) => ({ value: d, label: d })))}
        <div className="min-w-0">
          <label htmlFor="reg-birthYear" className="sr-only">
            Year
          </label>
          <YearField
            name="birthYear"
            required
            autoComplete="bday-year"
            placeholder="Year"
            min={FIRST_BIRTH_YEAR}
            max={Number(churchToday().slice(0, 4))}
            value={value.birthYear}
            error={errors.birthYear}
            onChange={(year) => change('birthYear', year)}
          />
        </div>
      </div>
      <ErrorLine name="birthdayMonth" error={errors.birthdayMonth} />
      <ErrorLine name="birthdayDay" error={errors.birthdayDay} />
      <ErrorLine name="birthYear" error={errors.birthYear} />
    </fieldset>
  )
}
