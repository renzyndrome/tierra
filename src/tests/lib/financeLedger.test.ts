// Unit tests for the finance ledger rules: voided rows, paged reads, audit rows.

import { describe, it, expect } from 'vitest'
import {
  buildAuditRow,
  countedOnly,
  isCounted,
  readCountedRows,
  voidReasonSchema,
  VOID_REASON_MESSAGE,
} from '../../lib/financeLedger'
import type { FinancialTransaction } from '../../lib/types'

interface Row {
  id: number
  amount: number
  voided_at: string | null
}

/** A fake table: is / order / range like PostgREST, capped at 1000 rows. */
function fakeTable(rows: Row[], failFrom?: number) {
  const calls: string[] = []
  const build = () => {
    let filtered = rows
    const builder = {
      is(column: keyof Row, value: null) {
        calls.push(`is:${column}`)
        filtered = filtered.filter((r) => r[column] === value)
        return builder
      },
      order(column: string) {
        calls.push(`order:${column}`)
        return builder
      },
      range(from: number, to: number) {
        if (from === failFrom) return Promise.resolve({ data: null, error: { message: 'down' } })
        return Promise.resolve({ data: filtered.slice(from, Math.min(to + 1, from + 1000)), error: null })
      },
    }
    return builder
  }
  return { build, calls }
}

const rows = (total: number, voidedEvery = 0): Row[] =>
  Array.from({ length: total }, (_, i) => ({
    id: i,
    amount: 100,
    voided_at: voidedEvery && i % voidedEvery === 0 ? '2026-12-01T00:00:00Z' : null,
  }))

const sum = (list: Row[]) => list.reduce((total, r) => total + r.amount, 0)

describe('isCounted', () => {
  it('counts a row that is not voided', () => {
    expect(isCounted({ voided_at: null })).toBe(true)
    expect(isCounted({})).toBe(true)
  })

  it('does not count a voided row', () => {
    expect(isCounted({ voided_at: '2026-12-01T00:00:00Z' })).toBe(false)
  })
})

describe('countedOnly', () => {
  it('filters on voided_at', async () => {
    const { build } = fakeTable(rows(4, 2))
    const { data } = await countedOnly(build()).range(0, 999)
    expect(data!.map((r) => r.id)).toEqual([1, 3])
  })
})

describe('readCountedRows', () => {
  it('sums every row past the first 1000', async () => {
    const { build } = fakeTable(rows(2300))
    const { rows: read, error } = await readCountedRows<Row>(build)
    expect(error).toBeNull()
    expect(read).toHaveLength(2300)
    expect(sum(read)).toBe(230000)
  })

  it('leaves voided rows out of every page', async () => {
    const { build } = fakeTable(rows(2300, 10))
    const { rows: read } = await readCountedRows<Row>(build)
    expect(read).toHaveLength(2070)
    expect(read.every(isCounted)).toBe(true)
  })

  it('orders each page by id as the tie-breaker', async () => {
    const { build, calls } = fakeTable(rows(1500))
    await readCountedRows<Row>(build)
    expect(calls.filter((c) => c === 'order:id')).toHaveLength(2)
    expect(calls.filter((c) => c === 'is:voided_at')).toHaveLength(2)
  })

  it('reports a failed page', async () => {
    const { build } = fakeTable(rows(1500), 1000)
    const { error } = await readCountedRows<Row>(build)
    expect(error).toEqual({ message: 'down' })
  })
})

describe('voidReasonSchema', () => {
  it('trims and accepts 3 to 200 characters', () => {
    expect(voidReasonSchema.parse('  Duplicate entry  ')).toBe('Duplicate entry')
    expect(voidReasonSchema.safeParse('abc').success).toBe(true)
    expect(voidReasonSchema.safeParse('a'.repeat(200)).success).toBe(true)
  })

  it('refuses a short, blank or long reason', () => {
    for (const bad of ['', 'ab', '     ', 'a'.repeat(201)]) {
      const result = voidReasonSchema.safeParse(bad)
      expect(result.success).toBe(false)
      expect(result.error!.issues[0].message).toBe(VOID_REASON_MESSAGE)
    }
  })
})

describe('buildAuditRow', () => {
  const tx = { id: 'tx-1', amount: 500 } as FinancialTransaction

  it('records a create with the new row only', () => {
    expect(buildAuditRow({ action: 'create', actorId: 'user-1', newRow: tx })).toEqual({
      transaction_id: 'tx-1',
      action: 'create',
      actor_id: 'user-1',
      old_row: null,
      new_row: tx,
      reason: null,
    })
  })

  it('records old row, new row and reason', () => {
    const next = { ...tx, amount: 600 }
    expect(buildAuditRow({ action: 'void', actorId: 'user-1', oldRow: tx, newRow: next, reason: 'Duplicate' })).toEqual({
      transaction_id: 'tx-1',
      action: 'void',
      actor_id: 'user-1',
      old_row: tx,
      new_row: next,
      reason: 'Duplicate',
    })
  })

  it('refuses a row with no transaction', () => {
    expect(() => buildAuditRow({ action: 'update', actorId: 'user-1' })).toThrow()
  })
})
