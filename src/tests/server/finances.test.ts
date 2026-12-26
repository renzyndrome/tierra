// Handler tests for src/server/functions/finances.ts with the real auth guard
// and finance unlock check over a fake database.

import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)
vi.mock('../../lib/supabase', async () => (await import('../helpers/fakeSupabase')).supabaseModuleMock)

import { db, signIn, uuid } from '../helpers/fakeSupabase'
import {
  createFinancialTransaction,
  getFinancialChartData,
  getFinancialOverview,
  getFinancialTransactions,
  getTitheInsights,
  restoreFinancialTransaction,
  updateFinancialTransaction,
  voidFinancialTransaction,
} from '../../server/functions/finances'
import { PERMISSION_DENIED } from '../../server/functions/_authGuard'
import { VOID_REASON_MESSAGE } from '../../lib/financeLedger'
import { FINANCE_PIN_REQUIRED_MESSAGE } from '../../lib/financePinRules'
import { churchToday } from '../../lib/sessionSchedule'

const SATELLITE = uuid(1)
const TX = uuid(2)

const tx = (over: Record<string, unknown> = {}) => ({
  id: TX,
  transaction_date: '2026-12-06',
  transaction_type: 'income',
  category: 'Tithe',
  amount: 500,
  satellite_id: SATELLITE,
  member_id: null,
  voided_at: null,
  voided_by: null,
  void_reason: null,
  ...over,
})

const fields = {
  transaction_date: '2026-12-06',
  transaction_type: 'income' as const,
  category: 'Tithe',
  amount: 500,
  satellite_id: SATELLITE,
}

const writer = () => signIn({ permissions: ['finances.write'] })
const reader = () => signIn({ permissions: ['finances.read'] })

beforeEach(() => {
  db.reset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('createFinancialTransaction', () => {
  it('records the caller as recorded_by and writes one audit row', async () => {
    const { accessToken, userId } = writer()
    const created = await createFinancialTransaction({ data: { accessToken, ...fields } })

    expect(db.rows('financial_transactions')).toEqual([expect.objectContaining({ amount: 500, recorded_by: userId })])
    expect(db.rows('financial_transactions')[0]).not.toHaveProperty('accessToken')
    expect(db.rows('financial_transaction_audit')).toEqual([
      expect.objectContaining({ transaction_id: created.id, action: 'create', actor_id: userId, old_row: null }),
    ])
  })

  it('ignores a recorded_by sent by the client', async () => {
    const { accessToken, userId } = writer()
    await createFinancialTransaction({ data: { accessToken, ...fields, recorded_by: uuid(9) } as never })
    expect(db.rows('financial_transactions')[0].recorded_by).toBe(userId)
  })

  it('drops member_id on an expense', async () => {
    const { accessToken } = writer()
    await createFinancialTransaction({
      data: { accessToken, ...fields, transaction_type: 'expense', member_id: uuid(3) },
    })
    expect(db.rows('financial_transactions')[0].member_id).toBeNull()
  })

  it('reports a failed audit write after the transaction is saved', async () => {
    const { accessToken } = writer()
    db.fail('financial_transaction_audit', 'insert')
    await expect(createFinancialTransaction({ data: { accessToken, ...fields } })).rejects.toThrow(
      'Change saved, audit record failed.',
    )
    expect(db.rows('financial_transactions')).toHaveLength(1)
  })
})

describe('voidFinancialTransaction', () => {
  it('needs a reason', async () => {
    db.reset({ financial_transactions: [tx()] })
    const { accessToken } = writer()
    await expect(voidFinancialTransaction({ data: { accessToken, id: TX, reason: '  ' } })).rejects.toThrow(
      VOID_REASON_MESSAGE,
    )
    expect(db.writes()).toEqual([])
  })

  it('sets the void fields and writes an audit row, without deleting', async () => {
    db.reset({ financial_transactions: [tx()] })
    const { accessToken, userId } = writer()
    await voidFinancialTransaction({ data: { accessToken, id: TX, reason: ' Duplicate entry ' } })

    expect(db.rows('financial_transactions')).toEqual([
      expect.objectContaining({
        id: TX,
        voided_at: expect.any(String),
        voided_by: userId,
        void_reason: 'Duplicate entry',
      }),
    ])
    expect(db.rows('financial_transaction_audit')).toEqual([
      expect.objectContaining({
        transaction_id: TX,
        action: 'void',
        actor_id: userId,
        reason: 'Duplicate entry',
        old_row: expect.objectContaining({ voided_at: null }),
        new_row: expect.objectContaining({ voided_by: userId }),
      }),
    ])
  })

  it('refuses a second void, and an edit of a voided row', async () => {
    db.reset({ financial_transactions: [tx({ voided_at: '2026-12-07T00:00:00Z' })] })
    const { accessToken } = writer()
    await expect(voidFinancialTransaction({ data: { accessToken, id: TX, reason: 'Again' } })).rejects.toThrow(
      'Transaction already voided.',
    )
    await expect(updateFinancialTransaction({ data: { accessToken, id: TX, updates: { amount: 1 } } })).rejects.toThrow(
      'Transaction voided.',
    )
    expect(db.writes()).toEqual([])
  })

  it('is undone by restore, with its own audit row', async () => {
    db.reset({ financial_transactions: [tx({ voided_at: '2026-12-07T00:00:00Z', void_reason: 'Wrong' })] })
    const { accessToken } = writer()
    await restoreFinancialTransaction({ data: { accessToken, id: TX } })

    expect(db.rows('financial_transactions')[0]).toMatchObject({ voided_at: null, void_reason: null })
    expect(db.rows('financial_transaction_audit')).toEqual([expect.objectContaining({ action: 'restore' })])
  })
})

describe('totals', () => {
  // 2,300 rows of 100 with every tenth voided: 2,070 counted.
  const ledger = (date: string) =>
    Array.from({ length: 2300 }, (_, i) =>
      tx({ id: uuid(10_000 + i), transaction_date: date, amount: 100, voided_at: i % 10 === 0 ? `${date}T00:00:00Z` : null }),
    )

  it('overview skips voided rows and reads past 1,000 rows', async () => {
    db.reset({ financial_transactions: ledger('2026-12-06') })
    const { accessToken } = reader()
    const overview = await getFinancialOverview({ data: { accessToken } })
    expect(overview).toMatchObject({ totalIncome: 207_000, totalExpenses: 0, currentBalance: 207_000 })
  })

  it('chart and insight totals do the same', async () => {
    db.reset({ financial_transactions: ledger(churchToday()) })
    const { accessToken } = reader()
    const chart = await getFinancialChartData({ data: { accessToken } })
    expect(chart.monthlyData.at(-1)).toMatchObject({ income: 207_000 })
    const insights = await getTitheInsights({ data: { accessToken } })
    expect(insights.currentMonth).toMatchObject({ tithe: 207_000, totalIncome: 207_000 })
  })

  it('list hides voided rows unless asked for', async () => {
    db.reset({
      financial_transactions: [tx(), tx({ id: uuid(3), voided_at: '2026-12-07T00:00:00Z' })],
    })
    const { accessToken } = reader()
    expect((await getFinancialTransactions({ data: { accessToken } as never })).pagination.total).toBe(1)
    const all = await getFinancialTransactions({ data: { accessToken, showVoided: true } as never })
    expect(all.pagination.total).toBe(2)
  })
})

describe('authorization', () => {
  const reads = (accessToken: string) => [
    () => getFinancialTransactions({ data: { accessToken } as never }),
    () => getFinancialOverview({ data: { accessToken } }),
    () => getFinancialChartData({ data: { accessToken } }),
    () => getTitheInsights({ data: { accessToken } }),
  ]
  const writes = (accessToken: string) => [
    () => createFinancialTransaction({ data: { accessToken, ...fields } }),
    () => updateFinancialTransaction({ data: { accessToken, id: TX, updates: { amount: 1 } } }),
    () => voidFinancialTransaction({ data: { accessToken, id: TX, reason: 'Duplicate' } }),
    () => restoreFinancialTransaction({ data: { accessToken, id: TX } }),
  ]
  const touchedLedger = () => db.calls().filter((c) => c.table.startsWith('financial_'))

  it('refuses a read without finances.read', async () => {
    const { accessToken } = signIn({ permissions: ['members.read'] })
    for (const call of reads(accessToken)) await expect(call()).rejects.toThrow(PERMISSION_DENIED)
    expect(touchedLedger()).toEqual([])
  })

  it('refuses a write without finances.write, finances.read included', async () => {
    db.reset({ financial_transactions: [tx()] })
    const { accessToken } = reader()
    for (const call of writes(accessToken)) await expect(call()).rejects.toThrow(PERMISSION_DENIED)
    expect(touchedLedger()).toEqual([])
  })

  it('refuses every call while the finance PIN is locked', async () => {
    const { accessToken } = signIn({ permissions: ['finances.read', 'finances.write'], locked: true })
    for (const call of [...reads(accessToken), ...writes(accessToken)]) {
      await expect(call()).rejects.toThrow(FINANCE_PIN_REQUIRED_MESSAGE)
    }
    expect(touchedLedger()).toEqual([])
  })
})
