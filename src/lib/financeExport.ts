// CSV export of finance transactions: all pages of the filtered list.
import type { FinancialTransactionWithRelations } from './types'

type TransactionPage = {
  data: FinancialTransactionWithRelations[]
  pagination: { totalPages: number; total?: number }
}

/**
 * Read every page (1-based) of the filtered list. A failed page rejects, so a
 * partial file is never produced. Rows are unique by id, and the count must
 * match the list total, in case the table changes while reading.
 */
export async function fetchAllTransactions(
  fetchPage: (page: number) => Promise<TransactionPage>,
): Promise<FinancialTransactionWithRelations[]> {
  const rows = new Map<string, FinancialTransactionWithRelations>()
  let totalPages = 1
  let total: number | undefined
  for (let page = 1; page <= totalPages; page++) {
    const result = await fetchPage(page)
    for (const tx of result.data) rows.set(tx.id, tx)
    totalPages = result.pagination.totalPages
    total = result.pagination.total
  }
  // A row added or deleted during the read shifts the pages and can hide a row.
  if (total !== undefined && rows.size !== total) throw new Error('Transactions changed during export. Retry.')
  return [...rows.values()]
}

const HEADERS = ['Date', 'Type', 'Category', 'Amount', 'Description', 'Satellite', 'Member', 'Reference', 'Receipt', 'Notes']

export function transactionsToCsv(transactions: FinancialTransactionWithRelations[]): string {
  const rows = transactions.map((tx) => [
    tx.transaction_date,
    tx.transaction_type,
    tx.category,
    tx.amount,
    tx.description || '',
    tx.satellite?.name || '',
    tx.member?.name || '',
    tx.reference_number || '',
    tx.receipt_url || '',
    tx.notes || '',
  ])
  return [HEADERS, ...rows]
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n')
}
