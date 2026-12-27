import { describe, it, expect } from 'vitest'
import { namesMatch } from '../../lib/registration'

const record = (name: string, first: string | null = null, last: string | null = null) => ({
  name,
  first_name: first,
  last_name: last,
})

describe('namesMatch', () => {
  it('uses the saved name parts when both exist', () => {
    const member = record('Sample Person Testcase', 'Sample Person', 'Testcase')
    expect(namesMatch({ firstName: 'Sample Person', lastName: 'Testcase' }, member)).toBe(true)
    expect(namesMatch({ firstName: 'Sample', lastName: 'Person Testcase' }, member)).toBe(false)
  })

  it('compares the whole name for a record with no saved parts', () => {
    const member = record('Sample Person Testcase')
    expect(namesMatch({ firstName: 'Sample Person', lastName: 'Testcase' }, member)).toBe(true)
    expect(namesMatch({ firstName: 'Sample', lastName: 'Person Testcase' }, member)).toBe(true)
  })

  it('refuses a surname alone', () => {
    const member = record('Sample Person Testcase')
    expect(namesMatch({ firstName: 'Testcase', lastName: 'Testcase' }, member)).toBe(false)
    expect(namesMatch({ firstName: 'Other', lastName: 'Testcase' }, member)).toBe(false)
  })

  it('refuses added names', () => {
    const member = record('Sample Person Testcase')
    expect(namesMatch({ firstName: 'Sample Other Person', lastName: 'Testcase' }, member)).toBe(false)
  })

  it('refuses a one-word record', () => {
    expect(namesMatch({ firstName: 'Sample', lastName: 'Sample' }, record('Sample'))).toBe(false)
  })
})
