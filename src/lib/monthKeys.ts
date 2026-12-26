// Calendar month math on YYYY-MM-DD strings. Months are counted from day 1,
// so day 29 to 31 never overflows into the next month.

const monthStart = (date: string, monthsBack: number): Date => {
  const [year, month] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1 - monthsBack, 1))
}

/** The last `months` month keys (YYYY-MM), oldest first, ending with today's month. */
export function recentMonthKeys(today: string, months: number): string[] {
  return Array.from({ length: months }, (_, i) =>
    monthStart(today, months - 1 - i).toISOString().slice(0, 7),
  )
}

/** The same day `months` earlier, clamped to the last day of a shorter month. */
export function monthsBefore(today: string, months: number): string {
  const target = monthStart(today, months)
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(Number(today.slice(8, 10)), lastDay))
  return target.toISOString().slice(0, 10)
}
