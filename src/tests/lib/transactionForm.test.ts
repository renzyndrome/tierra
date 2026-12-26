// Unit tests for optional transaction fields: a cleared field saves as null.
import { describe, it, expect } from 'vitest'
import { optionalTextFields } from '../../lib/transactionForm'

describe('optionalTextFields', () => {
  it('sends null for cleared fields so the update is not dropped', () => {
    const fields = optionalTextFields({ description: '', referenceNumber: '  ', notes: '', receiptUrl: null })
    expect(JSON.parse(JSON.stringify(fields))).toEqual({
      description: null,
      reference_number: null,
      notes: null,
      receipt_url: null,
    })
  })

  it('trims typed values and keeps the receipt link', () => {
    expect(
      optionalTextFields({ description: ' Rent ', referenceNumber: 'A1', notes: 'ok ', receiptUrl: 'https://x/r.png' }),
    ).toEqual({ description: 'Rent', reference_number: 'A1', notes: 'ok', receipt_url: 'https://x/r.png' })
  })
})
