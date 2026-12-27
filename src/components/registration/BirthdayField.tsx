import { daysInMonth } from '../../lib/registration'
import { CONTROL, ErrorLine, LABEL, controlProps } from './fields'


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
      <div className="grid grid-cols-[1.6fr_1fr_1.2fr] gap-2">
        {select('birthdayMonth', 'Month', MONTHS.map((label, i) => ({ value: String(i + 1), label })))}
        {select('birthdayDay', 'Day', days.map((d) => ({ value: d, label: d })))}
        <div>
          <label htmlFor="reg-birthYear" className="sr-only">
            Year
          </label>
          {/* Typed, not a list: four keys reach any year, a list needs a long scroll. */}
          <input
            {...controlProps('birthYear', errors.birthYear)}
            required
            type="text"
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            autoComplete="bday-year"
            placeholder="Year"
            value={value.birthYear}
            onChange={(e) => change('birthYear', e.target.value.replace(/\D/g, '').slice(0, 4))}
            className={CONTROL}
          />
        </div>
      </div>
      <ErrorLine name="birthdayMonth" error={errors.birthdayMonth} />
      <ErrorLine name="birthdayDay" error={errors.birthdayDay} />
      <ErrorLine name="birthYear" error={errors.birthYear} />
    </fieldset>
  )
}
