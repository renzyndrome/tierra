// Finance search box text, split into the parts the query uses.
import { toSafeSearchTerm } from './searchTerm'

const GROUPED_NUMBER = /^\d{1,3}(,\d{3})+(\.\d+)?$/

export function parseFinanceSearch(input: string): { term: string; amount: number | null } {
  const trimmed = input.trim()
  const term = toSafeSearchTerm(trimmed)
  // "1,500" is an amount; the safe term alone would read it as 1.
  const amount = parseFloat(GROUPED_NUMBER.test(trimmed) ? trimmed.replace(/,/g, '') : term)
  return { term, amount: Number.isFinite(amount) ? amount : null }
}
