// Optional fields of the transaction form. A blank is sent as null: an
// `undefined` value is dropped from the request and the old value stays.

export function optionalTextFields(form: {
  description: string
  referenceNumber: string
  notes: string
  receiptUrl: string | null
}) {
  return {
    description: form.description.trim() || null,
    reference_number: form.referenceNumber.trim() || null,
    notes: form.notes.trim() || null,
    receipt_url: form.receiptUrl || null,
  }
}
