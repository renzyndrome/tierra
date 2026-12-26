// Unit tests for month lists: day 29 to 31 must not skip or repeat a month.
import { describe, it, expect } from 'vitest'
import { monthsBefore, recentMonthKeys } from '../../lib/monthKeys'

describe('recentMonthKeys', () => {
  it('lists six distinct months on Jan 31', () => {
    expect(recentMonthKeys('2026-01-31', 6)).toEqual([
      '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01',
    ])
  })

  it.each(['2026-03-29', '2026-03-30', '2026-03-31'])('keeps February on %s', (today) => {
    expect(recentMonthKeys(today, 6)).toEqual([
      '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03',
    ])
  })

  it('handles a leap day', () => {
    expect(recentMonthKeys('2028-02-29', 3)).toEqual(['2027-12', '2028-01', '2028-02'])
  })
})

describe('monthsBefore', () => {
  it('keeps the day when the target month has it', () => {
    expect(monthsBefore('2026-12-26', 6)).toBe('2026-06-26')
    expect(monthsBefore('2026-01-31', 6)).toBe('2025-07-31')
  })

  it('clamps to the last day of a shorter month', () => {
    expect(monthsBefore('2026-08-31', 6)).toBe('2026-02-28')
    expect(monthsBefore('2028-08-31', 6)).toBe('2028-02-29')
    expect(monthsBefore('2028-02-29', 12)).toBe('2027-02-28')
  })
})
