// Finance ledger rules: which rows count, how whole-table reads page, and the
// shape of an audit row. A voided transaction stays on record and is left out
// of every total, report and export. Every finance read goes through
// countedOnly or readCountedRows.

import { z } from 'zod'
import { fetchAllPages, type PageResult } from './fetchAllPages'
import type {
  FinancialAuditAction,
  FinancialTransaction,
  FinancialTransactionAuditInsert,
} from './types'

export const AUDIT_FAILED_MESSAGE = 'Change saved, audit record failed. Report to an admin.'
export const VOID_REASON_MESSAGE = 'Reason required. 3 to 200 characters.'

export const voidReasonSchema = z
  .string()
  .trim()
  .min(3, VOID_REASON_MESSAGE)
  .max(200, VOID_REASON_MESSAGE)

/** True when the row belongs in totals. */
export function isCounted(row: { voided_at?: string | null }): boolean {
  return !row.voided_at
}

/** The database form of isCounted, for a financial_transactions query. */
export function countedOnly<Q>(query: Q): Q {
  return (query as unknown as { is(column: string, value: null): Q }).is('voided_at', null)
}

interface PageableQuery<T> {
  order(column: string, options: { ascending: boolean }): PageableQuery<T>
  range(from: number, to: number): PromiseLike<PageResult<T>>
}

/**
 * Every counted row of a financial_transactions query, read page by page past
 * the 1000-row cap. buildQuery returns a fresh query on each call; its own
 * ordering applies first, with id as the tie-breaker.
 */
export function readCountedRows<T>(
  buildQuery: () => unknown,
): Promise<{ rows: T[]; error: unknown }> {
  return fetchAllPages<T>((from, to) =>
    (countedOnly(buildQuery()) as PageableQuery<T>).order('id', { ascending: true }).range(from, to),
  )
}

export function buildAuditRow(input: {
  action: FinancialAuditAction
  actorId: string
  oldRow?: FinancialTransaction | null
  newRow?: FinancialTransaction | null
  reason?: string | null
}): FinancialTransactionAuditInsert {
  const transactionId = input.newRow?.id ?? input.oldRow?.id
  if (!transactionId) throw new Error('Audit row needs a transaction')
  return {
    transaction_id: transactionId,
    action: input.action,
    actor_id: input.actorId,
    old_row: input.oldRow ?? null,
    new_row: input.newRow ?? null,
    reason: input.reason ?? null,
  }
}
