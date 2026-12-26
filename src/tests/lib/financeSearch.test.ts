// Unit tests for finance search text: it must not alter PostgREST filters.
import { describe, it, expect } from 'vitest'
import { parseFinanceSearch } from '../../lib/financeSearch'

describe('parseFinanceSearch', () => {
  it('keeps plain text with no amount', () => {
    expect(parseFinanceSearch('  rent ')).toEqual({ term: 'rent', amount: null })
  })

  it('removes filter characters', () => {
    expect(parseFinanceSearch('rent),id.not.is.null').term).toBe('rent id.not.is.null')
  })

  it('reads a number, with or without thousands commas', () => {
    expect(parseFinanceSearch('1500').amount).toBe(1500)
    expect(parseFinanceSearch('1,500').amount).toBe(1500)
    expect(parseFinanceSearch('12,345.50').amount).toBe(12345.5)
  })

  it('returns an empty term for punctuation only', () => {
    expect(parseFinanceSearch(',,()')).toEqual({ term: '', amount: null })
  })
})
