// Unit tests for the finance CSV export: every filtered row, not one page.
import { describe, it, expect, vi } from 'vitest'
import { fetchAllTransactions, transactionsToCsv } from '../../lib/financeExport'
import type { FinancialTransactionWithRelations } from '../../lib/types'

const tx = (id: string, extra: Partial<FinancialTransactionWithRelations> = {}) =>
  ({
    id,
    transaction_date: '2026-03-31',
    transaction_type: 'income',
    category: 'Tithe',
    amount: 100,
    ...extra,
  }) as FinancialTransactionWithRelations

const pageOf = (rows: FinancialTransactionWithRelations[], size: number) =>
  vi.fn(async (page: number) => ({
    data: rows.slice((page - 1) * size, page * size),
    pagination: { totalPages: Math.ceil(rows.length / size) },
  }))

describe('fetchAllTransactions', () => {
  it('rejects when the row count differs from the list total', async () => {
    const fetchPage = vi.fn(async () => ({ data: [tx('1')], pagination: { totalPages: 1, total: 2 } }))
    await expect(fetchAllTransactions(fetchPage)).rejects.toThrow('Transactions changed during export. Retry.')
  })

  it('reads every page and stops at the last one', async () => {
    const rows = Array.from({ length: 200 }, (_, i) => tx(String(i)))
    const fetchPage = pageOf(rows, 100)
    expect(await fetchAllTransactions(fetchPage)).toHaveLength(200)
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })

  it('returns nothing for an empty result', async () => {
    expect(await fetchAllTransactions(pageOf([], 100))).toEqual([])
  })

  it('keeps one copy of a row repeated across pages', async () => {
    const fetchPage = pageOf([tx('a'), tx('b'), tx('b'), tx('c')], 2)
    expect((await fetchAllTransactions(fetchPage)).map((r) => r.id)).toEqual(['a', 'b', 'c'])
  })

  it('fails as a whole when a page fails', async () => {
    const fetchPage = vi.fn(async (page: number) => {
      if (page > 1) throw new Error('boom')
      return { data: [tx('a')], pagination: { totalPages: 2 } }
    })
    await expect(fetchAllTransactions(fetchPage)).rejects.toThrow('boom')
  })
})

describe('transactionsToCsv', () => {
  it('writes a header and quoted cells', () => {
    const csv = transactionsToCsv([tx('a', { description: 'Rent, "March"', satellite: { id: 's', name: 'Main' } })])
    const [header, row] = csv.split('\n')
    expect(header).toBe('"Date","Type","Category","Amount","Description","Satellite","Member","Reference","Receipt","Notes"')
    expect(row).toBe('"2026-03-31","income","Tithe","100","Rent, ""March""","Main","","","",""')
  })
})
